import { statSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { BOARD_QUESTION_KEY, BoardQuestionSchema, type BoardFileOwner, type BoardQuestion } from '@coreslopper/core';
import { SURFACE_FAULT_LIMIT, SURFACE_LIMITS, surfaceTooLarge, validateSurface, type SurfaceFault } from '@coreslopper/core/surface';
import { projectDirs, seriesDirs } from './workspace-dirs.js';

// What waits for the user (RM-WaitingForUser, ADR 0069, ST-162): the top of a project's or series' agent panel – every
// open board question as its surface, oldest first – and the count of them over every project and series for the
// Agent chip in the top bar. Both only read `review/questions/*.json`; the board's routes `/api/agent` and
// `/api/agent/(projects|series)/<slug>` serve them, and answering and dismissing are other routes.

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
interface ReadQuestion {
  key: string;
  file: string;
  /** When the file was last written; orders a file that cannot be read among the others. */
  modified: number;
  question?: BoardQuestion;
  unreadable?: string;
}

/** The question files of a project or series folder, read; `<key>.json` only (an atomic write's temp file is not one). */
async function readQuestions(dir: string): Promise<ReadQuestion[]> {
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
