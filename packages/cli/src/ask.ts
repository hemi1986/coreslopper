import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  BoardQuestionSchema,
  ValidationError,
  askBoardQuestion,
  boardQuestionAge,
  checkAskInput,
  deliverBoardAnswer,
  repoRoot,
  writeJsonAtomic,
  type BoardFileOwner,
  type BoardQuestion,
} from '@coreslopper/core';
import { SURFACE_LIMITS, validateSurface, type SurfaceFault } from '@coreslopper/core/surface';
import { withFileLock } from './file-lock.js';
import { projectDirs, seriesDirs } from './workspace-dirs.js';
import { printError } from './utils.js';

// ask (CMD-AskBoardQuestion, ADR 0069): an agent session puts a question with a surface on the board. The question
// is `review/questions/<key>.json` of a project or series, written under the project's question lock; ask needs no
// running board. It then waits for the answer – at most --wait seconds, looking at the file once a second – and
// prints answered, dismissed, open, or left-open once 30 minutes have passed since the question was asked (HS-282).

/** Where the board listens by default (`board --port`). */
export const BOARD_URL = 'http://127.0.0.1:4848/';
/** What the result says when no board answers. */
export const BOARD_NOT_RUNNING = 'not running – start it with npm run cli -- board';
/** How often a waiting ask looks at the question, in milliseconds. */
export const ASK_POLL_MS = 1000;
/** Set to 1 by the board in the environment of a session it hosts (ST-168): the question is asked by `board`. */
export const HOSTED_SESSION_ENV = 'CORESLOPPER_HOSTED_SESSION';
/** The session id Claude Code gives the commands it runs. */
export const SESSION_ENV = 'CLAUDE_CODE_SESSION_ID';

export interface AskOptions {
  /** The project or series folder, or the slug of one in `projects/`. */
  dir: string;
  key: string;
  title: string;
  /** The surface file: a JSON array of A2UI messages. */
  surface: string;
  /** Whole seconds, as typed; 540 when left out. */
  wait?: string;
}

export interface AskDeps {
  now: () => Date;
  /** Wait that many milliseconds. */
  sleep: (ms: number) => Promise<void>;
  env: NodeJS.ProcessEnv;
  /** The workspace root, whose `projects/` the board lists; `repoRoot()` when left out. */
  root?: string;
  /** Whether a board answers at `BOARD_URL`. */
  boardRunning: () => Promise<boolean>;
  /** One line to stdout. */
  out: (line: string) => void;
  /** One line to stderr. */
  err: (line: string) => void;
}

/** The result ask prints (RM-BoardAnswer). */
export interface AskResult {
  status: BoardQuestion['status'] | 'left-open';
  key: string;
  action?: string;
  context?: Record<string, unknown>;
  data?: unknown;
  /** Whole seconds since the question was asked; with `open`. */
  waited_seconds?: number;
  address: string;
  board: string;
}

/** The question lock of a project or series: every change of a question takes it. */
export const questionLockPath = (dir: string) => join(dir, 'review', '.questions.lock');
/** The file of a question. */
export const questionPath = (dir: string, key: string) => join(dir, 'review', 'questions', `${key}.json`);

/**
 * Run ask: check the input and the surface, store the question, print the result as one line of JSON. Returns the
 * exit code: 0 with a result, 1 when the question is refused (every reason on stderr, nothing written).
 */
export async function ask(options: AskOptions, deps: Partial<AskDeps> = {}): Promise<number> {
  const io: AskDeps = { ...defaultDeps(), ...deps };
  try {
    const input = checkAskInput(options);
    const { dir, owner } = await questionOwner(options.dir, io.root ?? repoRoot());
    const read = await readSurface(options.surface);
    const faults = 'faults' in read ? read.faults : validateSurface(read.text, 'question', { owner, exists: (path) => isFile(join(dir, path)) });
    if (faults.length > 0) {
      for (const fault of faults) io.err(`${fault.pointer}: ${fault.message}`);
      return 1;
    }
    // A valid surface is a JSON array of messages.
    const surface = (read as { value: unknown[] }).value;
    const hosted = io.env[HOSTED_SESSION_ENV] === '1';
    const session = io.env[SESSION_ENV] || undefined;
    const file = questionPath(dir, input.key);
    const asked = await withFileLock(questionLockPath(dir), async () => {
      const existing = await readQuestion(file, input.key);
      const outcome = askBoardQuestion(
        existing,
        { key: input.key, title: input.title, surface, askedBy: hosted ? 'board' : 'terminal', ...(session ? { session } : {}) },
        io.now(),
      );
      if (outcome.write) await writeJsonAtomic(file, outcome.question);
      return outcome.question;
    });
    const outcome = await waitForAnswer(file, asked, input.wait, io);
    // The board is probed (up to a second) before the delivery is recorded, so the print follows the write directly
    // and a call cut in between leaves the answer undelivered for the announcement (ST-175).
    const board = (await io.boardRunning()) ? 'running' : BOARD_NOT_RUNNING;
    const question = outcome.question.status === 'open' ? outcome.question : await deliver(dir, file, outcome.question.key, io.now);
    const result: AskResult = {
      status: outcome.status,
      key: question.key,
      ...(question.status === 'answered' && question.answer
        ? { action: question.answer.action, context: question.answer.context, data: question.answer.data }
        : {}),
      ...(outcome.waitedSeconds !== undefined ? { waited_seconds: outcome.waitedSeconds } : {}),
      address: `${BOARD_URL}#/${owner === 'series' ? 's' : 'p'}/${basename(dir)}`,
      board,
    };
    io.out(JSON.stringify(result));
    return 0;
  } catch (error) {
    if (error instanceof ValidationError) {
      io.err(error.message);
      for (const detail of error.details) io.err(`  - ${detail}`);
    } else printError(error);
    return 1;
  }
}

/**
 * Wait for the answer of the question: until it is answered or dismissed, until `wait` seconds have passed (`open`),
 * or until 30 minutes have passed since it was asked (`left-open`, at once when they have already). The wait only
 * reads the file, so a wait that is cut changes nothing.
 */
async function waitForAnswer(
  file: string,
  asked: BoardQuestion,
  wait: number,
  io: AskDeps,
): Promise<{ status: AskResult['status']; question: BoardQuestion; waitedSeconds?: number }> {
  const deadline = io.now().getTime() + wait * 1000;
  let question = asked;
  for (;;) {
    if (question.status !== 'open') return { status: question.status, question };
    const now = io.now();
    const age = boardQuestionAge(question, now);
    if (age.leftOpenInMs === 0) return { status: 'left-open', question };
    const remaining = deadline - now.getTime();
    if (remaining <= 0) return { status: 'open', question, waitedSeconds: age.waitedSeconds };
    await io.sleep(Math.min(ASK_POLL_MS, remaining, age.leftOpenInMs));
    const current = await readQuestion(file, question.key);
    if (current === undefined) throw new ValidationError(`${file} was removed while ask waited for its answer. Ask again.`);
    question = current;
  }
}

/** Record under the question lock that ask delivered the answer or dismissal, once; returns the question as stored. */
async function deliver(dir: string, file: string, key: string, now: () => Date): Promise<BoardQuestion> {
  return withFileLock(questionLockPath(dir), async () => {
    const stored = await readQuestion(file, key);
    if (stored === undefined) throw new ValidationError(`${file} was removed while ask waited for its answer. Ask again.`);
    const delivery = deliverBoardAnswer(stored, 'ask', now());
    if (delivery.write) await writeJsonAtomic(file, delivery.question);
    return delivery.question;
  });
}

function defaultDeps(): AskDeps {
  return {
    now: () => new Date(),
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    env: process.env,
    boardRunning: () => boardAnswers(BOARD_URL),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

/**
 * The project or series of ask's argument, as the board lists them: a folder `projects/<slug>/` of the workspace with
 * a project.yaml or series.yaml, named by its path or its slug. Anything else is no project the board shows.
 */
async function questionOwner(arg: string, root: string): Promise<{ dir: string; owner: BoardFileOwner }> {
  const wanted = [resolve(arg), resolve(root, 'projects', arg)];
  const [projects, series] = await Promise.all([projectDirs(root), seriesDirs(root)]);
  const dir = wanted.find((path) => projects.includes(path) || series.includes(path));
  if (dir === undefined) throw new ValidationError(`No project at ${arg}.`);
  return { dir, owner: projects.includes(dir) ? 'project' : 'series' };
}

/**
 * Read the surface file: its text and parsed value, or the fault of a file over the size limit (which is not read).
 */
async function readSurface(path: string): Promise<{ text: string; value: unknown } | { faults: SurfaceFault[] }> {
  const size = fileSize(resolve(path));
  if (size === undefined) throw new ValidationError(`Surface file not found: ${path}.`);
  if (size > SURFACE_LIMITS.bytes) {
    return { faults: [{ pointer: '', message: `The document has ${size} bytes; a surface holds at most ${SURFACE_LIMITS.bytes / 1024} KB.` }] };
  }
  const text = await readFile(resolve(path), 'utf8');
  try {
    return { text, value: JSON.parse(text) as unknown };
  } catch (error) {
    throw new ValidationError(`Surface is not JSON: ${(error as Error).message}.`);
  }
}

/**
 * The stored question of a key; a file that does not read, is no board question or holds another key is refused
 * rather than replaced.
 */
async function readQuestion(file: string, key: string): Promise<BoardQuestion | undefined> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    // No file, also one removed while ask waited.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ValidationError(`${file} cannot be read: ${(error as Error).message}. Dismiss it on the board or remove it, then ask again.`);
  }
  const question = BoardQuestionSchema.safeParse(parsed);
  if (!question.success || question.data.key !== key) {
    throw new ValidationError(`${file} is not a board question. Dismiss it on the board or remove it, then ask again.`);
  }
  return question.data;
}

function isFile(path: string): boolean {
  return fileSize(path) !== undefined;
}

/** The size of a file in bytes; `undefined` when there is no file. */
function fileSize(path: string): number | undefined {
  try {
    const info = statSync(path);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the board answers at `url`: its channel route, within a second. */
async function boardAnswers(url: string): Promise<boolean> {
  try {
    const response = await fetch(new URL('api/channel', url), { signal: AbortSignal.timeout(1000) });
    return response.ok;
  } catch {
    return false;
  }
}
