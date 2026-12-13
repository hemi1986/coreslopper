import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  BoardQuestionSchema,
  ValidationError,
  askBoardQuestion,
  checkAskInput,
  writeJsonAtomic,
  type BoardFileOwner,
  type BoardQuestion,
} from '@coreslopper/core';
import { validateSurface } from '@coreslopper/core/surface';
import { withFileLock } from './file-lock.js';
import { printError } from './utils.js';

// ask (CMD-AskBoardQuestion, ADR 0069): an agent session puts a question with a surface on the board. The question
// is `review/questions/<key>.json` of a project or series, written under the project's question lock; ask needs no
// running board. Waiting for the answer is ST-161.

/** Where the board listens by default (`board --port`). */
export const BOARD_URL = 'http://127.0.0.1:4848/';
/** What the result says when no board answers. */
export const BOARD_NOT_RUNNING = 'not running – start it with npm run cli -- board';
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
  env: NodeJS.ProcessEnv;
  /** Whether a board answers at `BOARD_URL`. */
  boardRunning: () => Promise<boolean>;
  /** One line to stdout. */
  out: (line: string) => void;
  /** One line to stderr. */
  err: (line: string) => void;
}

/** The result ask prints (RM-BoardAnswer). */
export interface AskResult {
  status: BoardQuestion['status'];
  key: string;
  action?: string;
  context?: Record<string, unknown>;
  data?: unknown;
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
    const { dir, owner } = questionOwner(options.dir);
    const document = await readSurface(options.surface);
    const faults = validateSurface(document, 'question', { owner, exists: (path) => isFile(join(dir, path)) });
    if (faults.length > 0) {
      for (const fault of faults) io.err(`${fault.pointer}: ${fault.message}`);
      return 1;
    }
    const surface = JSON.parse(document) as unknown[];
    const hosted = io.env[HOSTED_SESSION_ENV] === '1';
    const session = io.env[SESSION_ENV] || undefined;
    const question = await withFileLock(questionLockPath(dir), async () => {
      const file = questionPath(dir, input.key);
      const existing = await readQuestion(file);
      const outcome = askBoardQuestion(
        existing,
        { key: input.key, title: input.title, surface, askedBy: hosted ? 'board' : 'terminal', ...(session ? { session } : {}) },
        io.now(),
      );
      if (outcome.write) await writeJsonAtomic(file, outcome.question);
      return outcome.question;
    });
    const result: AskResult = {
      status: question.status,
      key: question.key,
      ...(question.status === 'answered' && question.answer
        ? { action: question.answer.action, context: question.answer.context, data: question.answer.data }
        : {}),
      address: `${BOARD_URL}#/${owner === 'series' ? 's' : 'p'}/${basename(dir)}`,
      board: (await io.boardRunning()) ? 'running' : BOARD_NOT_RUNNING,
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

function defaultDeps(): AskDeps {
  return {
    now: () => new Date(),
    env: process.env,
    boardRunning: () => boardAnswers(BOARD_URL),
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  };
}

/** The project or series folder of ask's argument: a folder with a project.yaml or series.yaml, or a slug in `projects/`. */
function questionOwner(arg: string): { dir: string; owner: BoardFileOwner } {
  for (const dir of [resolve(arg), resolve('projects', arg)]) {
    if (existsSync(join(dir, 'project.yaml'))) return { dir, owner: 'project' };
    if (existsSync(join(dir, 'series.yaml'))) return { dir, owner: 'series' };
  }
  throw new ValidationError(`No project at ${arg}.`);
}

async function readSurface(path: string): Promise<string> {
  if (!isFile(resolve(path))) throw new ValidationError(`Surface file not found: ${path}.`);
  const document = await readFile(resolve(path), 'utf8');
  try {
    JSON.parse(document);
  } catch (error) {
    throw new ValidationError(`Surface is not JSON: ${(error as Error).message}.`);
  }
  return document;
}

/** The stored question of a key; a file that does not read is refused rather than replaced. */
async function readQuestion(file: string): Promise<BoardQuestion | undefined> {
  if (!existsSync(file)) return undefined;
  const text = await readFile(file, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ValidationError(`${file} cannot be read: ${(error as Error).message}. Dismiss it on the board or remove it, then ask again.`);
  }
  const question = BoardQuestionSchema.safeParse(parsed);
  if (!question.success) {
    throw new ValidationError(`${file} is not a board question. Dismiss it on the board or remove it, then ask again.`);
  }
  return question.data;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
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
