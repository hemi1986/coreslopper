import { statSync } from 'node:fs';
import { lstat, mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  BOARD_QUESTION_KEY,
  BoardAnswerRefused,
  BoardQuestionSchema,
  ValidationError,
  announceBoardAnswer,
  answerBoardQuestion,
  dismissBoardQuestion,
  writeJsonAtomic,
  type BoardAnswerDelivery,
  type BoardFileOwner,
  type BoardQuestion,
  type SentBoardAnswer,
} from '@coreslopper/core';
import { SURFACE_FAULT_LIMIT, SURFACE_LIMITS, surfaceTooLarge, validateSurface, type SurfaceFault } from '@coreslopper/core/surface';
import { questionLockPath, questionPath } from './ask.js';
import { withFileLock } from './file-lock.js';
import { projectDirs, seriesDirs } from './workspace-dirs.js';

// What waits for the user (RM-WaitingForUser, ADR 0069, ST-162): the top of a project's or series' agent panel – every
// open board question as its surface, oldest first – and the count of them over every project and series for the
// Agent chip in the top bar. Both only read `review/questions/*.json`; the board's routes `/api/agent` and
// `/api/agent/(projects|series)/<slug>` serve them. Answering (CMD-AnswerBoardQuestion, ST-163) writes the question's
// file under the project's question lock, through `/api/agent/(projects|series)/<slug>/questions/<key>/answer`;
// dismissing (CMD-DismissBoardQuestion, ST-164) through `…/questions/<key>/dismiss`.

/** A question file larger than this is not read: a surface holds at most 256 KB, the rest of the file is small. */
const QUESTION_FILE_MAX = 2 * SURFACE_LIMITS.bytes;

/** An open board question the panel shows as its surface. */
export interface ShownQuestion {
  key: string;
  title: string;
  askedAt: string;
  askedBy: BoardQuestion['asked_by'];
  /** The surface document as the agent wrote it, checked by `validateSurface`. */
  surface: unknown[];
}

/** A question file the board cannot read, or whose surface is no longer valid: a card with Dismiss only. */
export interface UnreadableQuestion {
  key: string;
  /** Why it cannot be shown, one sentence naming the file. */
  unreadable: string;
}

export type WaitingQuestion = ShownQuestion | UnreadableQuestion;

/** The agent panel's part "Waiting for you" of one project or series. */
export interface WaitingPanel {
  scope: BoardFileOwner;
  slug: string;
  questions: WaitingQuestion[];
}

/** What waits in every project and series, for the Agent chip: only those where anything waits. */
export interface WaitingSummary {
  total: number;
  owners: { scope: BoardFileOwner; slug: string; count: number }[];
}

/** One question file as read: the stored question, or why it cannot be read. */
export interface ReadQuestion {
  key: string;
  file: string;
  /** When the file was last written; orders a file that cannot be read among the others. */
  modified: number;
  question?: BoardQuestion;
  unreadable?: string;
}

/** The question files of a project or series folder, read; `<key>.json` only (an atomic write's temp file is not one). */
export async function readQuestions(dir: string): Promise<ReadQuestion[]> {
  const folder = join(dir, 'review', 'questions');
  const names = await readdir(folder).catch(() => [] as string[]);
  const keys = names.filter((name) => name.endsWith('.json') && BOARD_QUESTION_KEY.test(name.slice(0, -'.json'.length))).sort();
  return Promise.all(keys.map((name) => readQuestion(join(folder, name), name.slice(0, -'.json'.length))));
}

/** Read one question file; whatever goes wrong with it makes that question one that cannot be shown, never the read. */
async function readQuestion(path: string, key: string): Promise<ReadQuestion> {
  try {
    return await readQuestionFile(path, key);
  } catch (error) {
    return { key, file: `review/questions/${key}.json`, modified: 0, unreadable: `review/questions/${key}.json cannot be read: ${(error as Error).message}.` };
  }
}

async function readQuestionFile(path: string, key: string): Promise<ReadQuestion> {
  const file = `review/questions/${key}.json`;
  const unreadable = (modified: number, reason: string): ReadQuestion => ({ key, file, modified, unreadable: `${file} ${reason}` });
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    return unreadable(0, `cannot be read: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}.`);
  }
  const modified = info.mtimeMs;
  if (!info.isFile()) return unreadable(modified, 'is not a file.');
  if (info.size > QUESTION_FILE_MAX) return unreadable(modified, `has ${info.size} bytes; a question file holds at most ${QUESTION_FILE_MAX / 1024} KB.`);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    return unreadable(modified, `cannot be read: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}.`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return unreadable(modified, `is not valid JSON: ${(error as Error).message}.`);
  }
  const question = BoardQuestionSchema.safeParse(parsed);
  if (!question.success) {
    const issue = question.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` (${issue.path.join('.')})` : '';
    return unreadable(modified, `is not a board question: ${issue?.message ?? 'invalid'}${where}.`);
  }
  if (question.data.key !== key) return unreadable(modified, `holds the key "${question.data.key}", not "${key}".`);
  return { key, file, modified, question: question.data };
}

/** Whether a question waits for the user: an open one, or a file that cannot be read (the user dismisses it). */
const waits = (read: ReadQuestion) => read.unreadable !== undefined || read.question?.status === 'open';

/** The time a question is ordered by: when it was asked, or when a file that cannot be read was last written. */
const orderTime = (read: ReadQuestion) => (read.question ? Date.parse(read.question.asked_at) : read.modified);

/**
 * The part "Waiting for you" of a project's or series' agent panel: every open board question with its surface, oldest
 * first; a file that cannot be read, or whose surface is no longer valid, as the reason it cannot be shown.
 */
export async function waitingPanel(dir: string, scope: BoardFileOwner): Promise<WaitingPanel> {
  const reads = (await readQuestions(dir)).filter(waits);
  reads.sort((a, b) => orderTime(a) - orderTime(b) || a.key.localeCompare(b.key));
  const questions = reads.map((read): WaitingQuestion => {
    if (read.unreadable !== undefined || read.question === undefined) return { key: read.key, unreadable: read.unreadable ?? read.file };
    try {
      return shownQuestion(read.question, read.file, dir, scope);
    } catch (error) {
      // One question that fails to check is that question's card; the others still show.
      return { key: read.key, unreadable: `${read.file} cannot be shown: ${(error as Error).message}.` };
    }
  });
  return { scope, slug: basename(dir), questions };
}

/** A board question the agent asked, as the conversation of the agent panel lists it at its place. */
export interface AskedQuestion {
  key: string;
  title: string;
  askedAt: string;
}

/**
 * Every question of a project or series that was asked and not dismissed – open or answered – oldest first, for the
 * agent panel's conversation (RM-AgentConversation: board questions at their place). A file that cannot be read is no line.
 */
export async function askedQuestions(dir: string): Promise<AskedQuestion[]> {
  const asked: AskedQuestion[] = [];
  for (const read of await readQuestions(dir)) {
    if (read.question && read.question.status !== 'dismissed') asked.push({ key: read.key, title: read.question.title, askedAt: read.question.asked_at });
  }
  return asked.sort((a, b) => Date.parse(a.askedAt) - Date.parse(b.askedAt) || a.key.localeCompare(b.key));
}

/** A stored open question as the panel shows it, or the reason its surface is no longer valid. */
function shownQuestion(question: BoardQuestion, file: string, dir: string, scope: BoardFileOwner): WaitingQuestion {
  // The first fault as ask prints it (`<pointer>: <message>`), then how many more there are.
  const invalid = (first: SurfaceFault, more = 0): UnreadableQuestion => ({
    key: question.key,
    unreadable:
      `${file}: its surface is no longer valid: ${first.pointer ? `${first.pointer}: ` : ''}${first.message}` +
      (more > 0 ? ` And ${more} more ${more === 1 ? 'fault' : 'faults'}.` : ''),
  });
  // The parsed surface is checked for its depth and lengths without recursion before it is serialised again.
  const large = surfaceTooLarge(question.surface);
  if (large !== undefined) return invalid(large);
  const faults = validateSurface(JSON.stringify(question.surface), 'question', { owner: scope, exists: (path) => isFile(join(dir, path)) });
  if (faults.length > 0) return invalid(faults[0]!, faultCount(faults) - 1);
  return { key: question.key, title: question.title, askedAt: question.asked_at, askedBy: question.asked_by, surface: question.surface };
}

/** How many questions wait in each project and series of the workspace, for the Agent chip. */
export async function waitingSummary(root: string): Promise<WaitingSummary> {
  const [projects, series] = await Promise.all([projectDirs(root), seriesDirs(root)]);
  const owners = await Promise.all(
    [...projects.map((dir) => ({ dir, scope: 'project' as const })), ...series.map((dir) => ({ dir, scope: 'series' as const }))].map(async ({ dir, scope }) => ({
      scope,
      slug: basename(dir),
      count: (await readQuestions(dir)).filter(waits).length,
    })),
  );
  const waiting = owners.filter((owner) => owner.count > 0).sort((a, b) => a.slug.localeCompare(b.slug));
  return { total: waiting.reduce((sum, owner) => sum + owner.count, 0), owners: waiting };
}

/**
 * How many faults a surface has: `validateSurface` returns at most SURFACE_FAULT_LIMIT and then one closing entry that
 * counts the rest, which is no fault itself.
 */
function faultCount(faults: SurfaceFault[]): number {
  const last = faults.at(-1);
  const rest = faults.length > SURFACE_FAULT_LIMIT && last?.pointer === '' ? /^And (\d+) more faults?\.$/.exec(last.message) : null;
  return rest ? faults.length - 1 + Number(rest[1]) : faults.length;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * A refused answer or dismissal as the board answers it: 404 for no question, 409 for a question asked again since,
 * 400 for the others; the body names the reason and the names in its text, so the page can say it in its own language.
 */
export function refusalResponse(refused: BoardAnswerRefused): { status: number; body: { error: string; reason: string; names: string[] } } {
  const status = refused.reason === 'no-question' ? 404 : refused.reason === 'changed' ? 409 : 400;
  return { status, body: { error: refused.message, reason: refused.reason, names: refused.names } };
}

/** What the board answers after an answer was written. */
export interface AnsweredQuestion {
  key: string;
  status: 'answered';
  action: string;
  context: Record<string, unknown>;
  answeredAt: string;
}

/**
 * Check what the page sent as an answer: a JSON object with the action's name, the surface's data – an object, within
 * a surface's limits – and the askedAt of the question the page drew. `read` reads the request body; anything that is not JSON is refused, never a server error.
 */
export async function readSentAnswer(read: () => Promise<unknown>): Promise<SentBoardAnswer> {
  let sent: unknown;
  try {
    sent = await read();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('The answer is not JSON.');
  }
  const answer = typeof sent === 'object' && sent !== null && !Array.isArray(sent) ? (sent as Record<string, unknown>) : {};
  const data = answer.data;
  if (typeof answer.action !== 'string' || typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new ValidationError('An answer names its action and holds the surface\'s data as an object.');
  }
  if (typeof answer.askedAt !== 'string') throw new ValidationError('An answer names the askedAt of the question it answers.');
  const large = surfaceTooLarge(data);
  if (large !== undefined) throw new ValidationError(`The answer's data is too large: ${large.message}`);
  return { action: answer.action, data: data as Record<string, unknown>, askedAt: answer.askedAt };
}

/**
 * Answer the question `key` of a project or series (CMD-AnswerBoardQuestion): under the question lock, read it, check
 * the answer and write it. Refused with nothing written – BoardAnswerRefused with its reason, a ValidationError for a
 * file or surface the board cannot show – when the question is not open, its surface is no longer valid, the action is not one of the surface's,
 * or a required input has no value.
 */
export async function answerQuestion(
  dir: string,
  scope: BoardFileOwner,
  key: string,
  sent: SentBoardAnswer,
  now: Date,
): Promise<AnsweredQuestion> {
  const none = () => new BoardAnswerRefused(`No question "${key}" in this ${scope}.`, 'no-question', [key]);
  if (!BOARD_QUESTION_KEY.test(key)) throw none();
  return withFileLock(questionLockPath(dir), async () => {
    const path = questionPath(dir, key);
    if (!isFile(path)) throw none();
    const read = await readQuestion(path, key);
    if (read.question === undefined) throw new ValidationError(read.unreadable ?? `${read.file} cannot be read.`);
    if (read.question.status === 'open') {
      // A surface the board can no longer show offers no action: its card has Dismiss only.
      const shown = shownQuestion(read.question, read.file, dir, scope);
      if ('unreadable' in shown) throw new ValidationError(shown.unreadable);
    }
    const { question, answer, answeredAt } = answerBoardQuestion(read.question, sent, now);
    await writeJsonAtomic(path, question);
    return { key, status: 'answered', action: answer.action, context: answer.context, answeredAt };
  });
}

/** What the board answers after a dismissal: the question dismissed in its file, or a file it cannot read moved aside. */
export type DismissedQuestion =
  | { key: string; status: 'dismissed'; dismissedAt: string }
  | { key: string; status: 'moved'; movedTo: string };

/** What the page sent with Dismiss: the askedAt of the question its card shows; none for a card that cannot be shown. */
export interface SentDismissal {
  askedAt?: string;
}

/** The folder dismissed question files the board cannot read are moved to, relative to the project or series folder. */
const UNREADABLE_FOLDER = 'review/questions/unreadable';

/** Where a question file the board cannot read goes when it is dismissed, relative to the project or series folder. */
export const unreadableQuestionPath = (key: string) => `${UNREADABLE_FOLDER}/${key}.json`;

/**
 * Check what the page sent with Dismiss: a JSON object, with the askedAt of the question its card shows as a string or
 * not at all. Anything else is refused, never a server error.
 */
export async function readSentDismissal(read: () => Promise<unknown>): Promise<SentDismissal> {
  let sent: unknown;
  try {
    sent = await read();
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError('The dismissal is not JSON.');
  }
  if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) throw new ValidationError('A dismissal is a JSON object.');
  const { askedAt } = sent as Record<string, unknown>;
  if (askedAt !== undefined && typeof askedAt !== 'string') throw new ValidationError('A dismissal names the askedAt of the question it dismisses as text.');
  return askedAt === undefined ? {} : { askedAt };
}

/**
 * Dismiss the question `key` of a project or series (CMD-DismissBoardQuestion): under the question lock, mark an open
 * question dismissed with `dismissed_at`. A file the board cannot read cannot hold a status: it is moved to
 * `review/questions/unreadable/<key>.json`, so it no longer waits and the next ask of its key asks anew. Refused with
 * BoardAnswerRefused and nothing written when the question was already answered or dismissed, was asked again since
 * the card was drawn (`sent.askedAt`; a card that cannot be shown sends none), or does not exist; refused with a
 * ValidationError when `review/questions/unreadable` is there but no real folder.
 */
export async function dismissQuestion(dir: string, scope: BoardFileOwner, key: string, sent: SentDismissal, now: Date): Promise<DismissedQuestion> {
  const none = () => new BoardAnswerRefused(`No question "${key}" in this ${scope}.`, 'no-question', [key]);
  if (!BOARD_QUESTION_KEY.test(key)) throw none();
  return withFileLock(questionLockPath(dir), async () => {
    const path = questionPath(dir, key);
    // Whatever the panel shows as a card is dismissed: a file, and also a folder or link under a question's name.
    const source = await lstat(path).catch(() => undefined);
    if (source === undefined) throw none();
    const read = await readQuestion(path, key);
    if (read.question === undefined) return { key, status: 'moved', movedTo: await moveAside(dir, key, source.isDirectory()) };
    const { question, dismissedAt } = dismissBoardQuestion(read.question, sent.askedAt, now);
    await writeJsonAtomic(path, question);
    return { key, status: 'dismissed', dismissedAt };
  });
}

/**
 * Move the question file `key` the board cannot read to `review/questions/unreadable/`, never through a link: the
 * folder must be a real folder (or is made), and a target from an earlier dismissal is replaced – a file by the
 * rename itself, a real folder removed first. Returns where it went, relative to the project or series folder.
 */
async function moveAside(dir: string, key: string, sourceIsFolder: boolean): Promise<string> {
  const folder = join(dir, UNREADABLE_FOLDER);
  const info = await lstat(folder).catch(() => undefined);
  if (info === undefined) await mkdir(folder);
  else if (!info.isDirectory()) {
    throw new ValidationError(`${UNREADABLE_FOLDER} is not a folder${info.isSymbolicLink() ? ' but a link' : ''}; move it away to dismiss this question.`);
  }
  const movedTo = unreadableQuestionPath(key);
  const target = join(dir, movedTo);
  const earlier = await lstat(target).catch(() => undefined);
  // lstat does not follow a link: only a real folder is removed with its contents, a link only as itself.
  if (earlier?.isDirectory()) await rm(target, { recursive: true });
  else if (earlier !== undefined && sourceIsFolder) await rm(target);
  await rename(questionPath(dir, key), target);
  return movedTo;
}

/**
 * Announce the answer or dismissal of the question `key` of a project or series (CMD-AnnounceBoardAnswer): under the
 * question lock, one that is not delivered yet goes to `tell` as its line and, when `tell` took it, is recorded as
 * delivered to `to` (EVT-BoardAnswerDelivered). An open question, one delivered before, and a file that is gone or cannot
 * be read announce nothing. Returns whether it was announced.
 */
export async function announceAnswer(dir: string, key: string, to: Exclude<BoardAnswerDelivery, 'ask'>, now: () => Date, tell: (line: string) => boolean): Promise<boolean> {
  if (!BOARD_QUESTION_KEY.test(key)) return false;
  return withFileLock(questionLockPath(dir), async () => {
    const path = questionPath(dir, key);
    if (!isFile(path)) return false;
    const read = await readQuestion(path, key);
    if (read.question === undefined) return false;
    const announcement = announceBoardAnswer(read.question, to, now());
    if (announcement === undefined || !tell(announcement.line)) return false;
    await writeJsonAtomic(path, announcement.question);
    return true;
  });
}
