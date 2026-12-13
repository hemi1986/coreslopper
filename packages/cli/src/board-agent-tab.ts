import { readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { AgentReportSchema, type AgentReport, type BoardFileOwner } from '@coreslopper/core';
import { SURFACE_LIMITS, surfaceTooLarge, validateSurface } from '@coreslopper/core/surface';
import { reportKeys, reportPath } from './agent-report.js';
import { readQuestions } from './board-agent.js';
import { isFile } from './surface-file.js';
import type { SessionSummary } from './session-history.js';

// A project's or series' Agent tab (RM-AgentTab, ADR 0069, ST-176): the agent reports in the full width, newest first, then
// the answered and dismissed board questions, newest first, and the last hosted sessions that ended. It only reads
// `review/reports/*.json`, `review/questions/*.json` and the session history; the board's route
// `/api/agent/(projects|series)/<slug>/tab` serves it.

/** A report file larger than this is not read: a surface holds at most 256 KB, the rest of the file is small. */
const REPORT_FILE_MAX = 2 * SURFACE_LIMITS.bytes;
/** How many past questions the tab shows, and how many more "Show older" adds. */
export const PAST_QUESTIONS_SHOWN = 20;
/** The most past questions one answer holds. */
export const PAST_QUESTIONS_MAX = 1000;

/** An agent report the tab draws as its surface. */
export interface ShownAgentReport {
  key: string;
  title: string;
  shownAt: string;
  surface: unknown[];
}

/** A report file the board cannot read, or whose surface is no longer valid: a line with the reason. */
export interface UnreadableReport {
  key: string;
  unreadable: string;
}

/** An answered or dismissed board question, as the tab lists it. */
export interface PastQuestion {
  key: string;
  title: string;
  status: 'answered' | 'dismissed';
  /** When it was answered or dismissed. */
  at: string;
  /** What the user answered with: the action and its context; none for a dismissed question. */
  answer?: { action: string; context: Record<string, unknown> };
}

export interface AgentTab {
  scope: BoardFileOwner;
  slug: string;
  reports: (ShownAgentReport | UnreadableReport)[];
  questions: PastQuestion[];
  /** How many past questions there are in all; more than `questions` holds when "Show older" has more to show. */
  questionsTotal: number;
  /** The project's last hosted sessions that ended, newest end first. */
  sessions: SessionSummary[];
}

/** One report file as read; neither a report nor a reason when the file is gone (removed while the tab was read). */
interface ReadReport {
  key: string;
  report?: AgentReport;
  unreadable?: string;
}

async function readReport(dir: string, key: string): Promise<ReadReport> {
  const file = `review/reports/${key}.json`;
  const unreadable = (reason: string): ReadReport => ({ key, unreadable: `${file} ${reason}` });
  const path = reportPath(dir, key);
  let info;
  try {
    info = await stat(path);
  } catch (error) {
    // A report removed since the folder was listed is no report any more, not one that cannot be shown.
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { key };
    return unreadable(`cannot be read: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}.`);
  }
  if (!info.isFile()) return unreadable('is not a file.');
  if (info.size > REPORT_FILE_MAX) return unreadable(`has ${info.size} bytes; a report file holds at most ${REPORT_FILE_MAX / 1024} KB.`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { key };
    return unreadable(`cannot be read: ${(error as Error).message}.`);
  }
  const report = AgentReportSchema.safeParse(parsed);
  if (!report.success) {
    const issue = report.error.issues[0];
    return unreadable(`is not an agent report: ${issue?.message ?? 'invalid'}${issue && issue.path.length > 0 ? ` (${issue.path.join('.')})` : ''}.`);
  }
  if (report.data.key !== key) return unreadable(`holds the key "${report.data.key}", not "${key}".`);
  return { key, report: report.data };
}

/** The report a card shows, or why its surface can no longer be shown. */
function shownReport(read: ReadReport, dir: string, scope: BoardFileOwner): ShownAgentReport | UnreadableReport {
  const report = read.report!;
  const file = `review/reports/${read.key}.json`;
  const invalid = (first: { pointer: string; message: string }) => ({
    key: read.key,
    unreadable: `${file}: its surface is no longer valid: ${first.pointer ? `${first.pointer}: ` : ''}${first.message}`,
  });
  // The parsed surface is checked for its depth and lengths without recursion before it is serialised again.
  const large = surfaceTooLarge(report.surface);
  if (large !== undefined) return invalid(large);
  const faults = validateSurface(JSON.stringify(report.surface), 'report', { owner: scope, exists: (path) => isFile(join(dir, path)) });
  if (faults.length > 0) return invalid(faults[0]!);
  return { key: read.key, title: report.title, shownAt: report.shown_at, surface: report.surface };
}

/** The agent reports of a project or series, newest shown first; a file that cannot be shown follows as its reason. */
async function reports(dir: string, scope: BoardFileOwner): Promise<AgentTab['reports']> {
  // A report removed while the tab is read (neither a report nor a reason) is left out.
  const reads = (await Promise.all((await reportKeys(dir)).map((key) => readReport(dir, key)))).filter((read) => read.report !== undefined || read.unreadable !== undefined);
  // The reports that can be read come first, newest shown first; a file that cannot be shown follows, by key.
  return reads
    .sort((a, b) => Number(a.report === undefined) - Number(b.report === undefined) || (a.report && b.report ? Date.parse(b.report.shown_at) - Date.parse(a.report.shown_at) : 0) || a.key.localeCompare(b.key))
    .map((read) => (read.report ? shownReport(read, dir, scope) : { key: read.key, unreadable: read.unreadable! }));
}

/** The answered and dismissed questions of a project or series, newest first. */
async function pastQuestions(dir: string): Promise<PastQuestion[]> {
  const past: PastQuestion[] = [];
  for (const read of await readQuestions(dir)) {
    const question = read.question;
    if (question === undefined || question.status === 'open') continue;
    const at = question.status === 'answered' ? question.answered_at : question.dismissed_at;
    if (at === undefined) continue;
    past.push({
      key: question.key,
      title: question.title,
      status: question.status,
      at,
      ...(question.status === 'answered' && question.answer ? { answer: { action: question.answer.action, context: question.answer.context } } : {}),
    });
  }
  return past.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key));
}

/**
 * The Agent tab of a project or series: every report, the newest `questionCount` past questions (at least the first 20) and the
 * `sessions` the host kept.
 */
export async function agentTab(dir: string, scope: BoardFileOwner, sessions: SessionSummary[], questionCount = PAST_QUESTIONS_SHOWN): Promise<AgentTab> {
  const past = await pastQuestions(dir);
  const shown = Math.min(PAST_QUESTIONS_MAX, Math.max(PAST_QUESTIONS_SHOWN, questionCount));
  return { scope, slug: basename(dir), reports: await reports(dir, scope), questions: past.slice(0, shown), questionsTotal: past.length, sessions };
}
