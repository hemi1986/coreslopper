import { lstat, readdir, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { BOARD_QUESTION_KEY, NoAgentReport, ValidationError, checkKey, checkKeyAndTitle, removeAgentReport, repoRoot, showAgentReport, writeJsonAtomic, type BoardFileOwner, type RemovedReport } from '@coreslopper/core';
import { validateSurface } from '@coreslopper/core/surface';
import { withFileLock } from './file-lock.js';
import { BOARD_URL, isFile, projectOrSeries, readSurface } from './surface-file.js';
import { printError } from './utils.js';

// agent-report (CMD-ShowAgentReport, ADR 0069): an agent session puts a surface without a question on the project's
// Agent tab. The report is `review/reports/<key>.json` of a project or series, written under the project's report
// lock; agent-report needs no running board and does not wait: the board shows the file when it reads it. With
// `--remove` (CMD-RemoveAgentReport, ST-177) it deletes the report of that key, as the board's Remove does.

export interface AgentReportOptions {
  /** The project or series folder, or the slug of one in `projects/`. */
  dir: string;
  key: string;
  /** Required to show a report, refused with `remove`. */
  title?: string;
  /** The surface file, a JSON array of A2UI messages: required to show a report, refused with `remove`. */
  surface?: string;
  /** Remove the report of `key` instead of showing one. */
  remove?: boolean;
}

export interface AgentReportDeps {
  now: () => Date;
  /** The workspace root, whose `projects/` the board lists; `repoRoot()` when left out. */
  root?: string;
  /** One line to stdout. */
  out: (line: string) => void;
  /** One line to stderr. */
  err: (line: string) => void;
}

/** The report lock of a project or series: every change of a report takes it. */
export const reportLockPath = (dir: string) => join(dir, 'review', '.reports.lock');
/** The folder of the reports. */
export const reportsDir = (dir: string) => join(dir, 'review', 'reports');
/** The file of a report. */
export const reportPath = (dir: string, key: string) => join(reportsDir(dir), `${key}.json`);

/** The keys of the report files of a project or series; `<key>.json` only (an atomic write's temporary file is not one). */
export async function reportKeys(dir: string): Promise<string[]> {
  const names = await readdir(reportsDir(dir)).catch(() => [] as string[]);
  return names.filter((name) => name.endsWith('.json') && BOARD_QUESTION_KEY.test(name.slice(0, -'.json'.length))).map((name) => name.slice(0, -'.json'.length)).sort();
}

/**
 * Remove the report of a key from a project or series (CMD-RemoveAgentReport): under the report lock, delete its file.
 * Refused with NoAgentReport when there is none; a name that is no file (a folder) is refused and left as it is.
 */
export async function removeReport(dir: string, scope: BoardFileOwner, key: string, now: Date): Promise<RemovedReport> {
  // A key that cannot name a report is no report, whatever the caller sent.
  if (!BOARD_QUESTION_KEY.test(key)) throw new NoAgentReport(key, scope);
  // No report: refused before the lock, so a refusal leaves no lock file or folder behind.
  removeAgentReport(await reportKeys(dir), key, scope, now);
  return withFileLock(reportLockPath(dir), async () => {
    const removed = removeAgentReport(await reportKeys(dir), key, scope, now);
    const path = reportPath(dir, key);
    try {
      // A file or a link under the report's name goes; a folder is left for the user to move away.
      if ((await lstat(path)).isDirectory()) throw new ValidationError(`review/reports/${key}.json is a folder, not a report file; move it away.`);
      await unlink(path);
    } catch (error) {
      // Deleted by hand since the keys were read: there is no report of that key any more.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new NoAgentReport(key, scope);
      throw error;
    }
    return removed;
  });
}

/**
 * Run agent-report: check the input and the surface as a report, store it, print the result as one line of JSON.
 * Returns the exit code: 0 with a result, 1 when the report is refused (every reason on stderr, nothing written).
 */
export async function agentReport(options: AgentReportOptions, deps: Partial<AgentReportDeps> = {}): Promise<number> {
  const io: AgentReportDeps = { now: () => new Date(), out: (line) => console.log(line), err: (line) => console.error(line), ...deps };
  try {
    if (options.remove) {
      if (options.title !== undefined || options.surface !== undefined) throw new ValidationError('--remove takes no --title or --surface.');
      const key = checkKey(options.key);
      const { dir, owner } = await projectOrSeries(options.dir, io.root ?? repoRoot());
      await removeReport(dir, owner, key, io.now());
      io.out(JSON.stringify({ status: 'removed', key }));
      return 0;
    }
    if (options.title === undefined || options.surface === undefined) throw new ValidationError('agent-report needs --title and --surface, or --remove.');
    const input = checkKeyAndTitle({ key: options.key, title: options.title });
    const { dir, owner } = await projectOrSeries(options.dir, io.root ?? repoRoot());
    const read = await readSurface(options.surface);
    const faults = 'faults' in read ? read.faults : validateSurface(read.text, 'report', { owner, exists: (path) => isFile(join(dir, path)) });
    if (faults.length > 0) {
      // A fault that names its pointer in its sentence (an action that goes to the agent) is printed as that sentence.
      for (const fault of faults) io.err(fault.pointer === '' || fault.message.includes(fault.pointer) ? fault.message : `${fault.pointer}: ${fault.message}`);
      return 1;
    }
    // A valid surface is a JSON array of messages.
    const surface = (read as { value: unknown[] }).value;
    const report = await withFileLock(reportLockPath(dir), async () => {
      const shown = showAgentReport(await reportKeys(dir), { ...input, surface }, io.now());
      await writeJsonAtomic(reportPath(dir, input.key), shown);
      return shown;
    });
    io.out(JSON.stringify({ status: 'shown', key: report.key, address: `${BOARD_URL}#/${owner === 'series' ? 's' : 'p'}/${basename(dir)}/agent` }));
    return 0;
  } catch (error) {
    if (error instanceof ValidationError) {
      io.err(error.message);
      for (const detail of error.details) io.err(`  - ${detail}`);
    } else printError(error);
    return 1;
  }
}
