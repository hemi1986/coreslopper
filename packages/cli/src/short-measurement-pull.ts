import { basename, join } from 'node:path';
import {
  ProjectConfigSchema,
  ShortMeasurementsSchema,
  ValidationError,
  pullYouTubeNumbers,
  youtubePointFull,
  readYamlFile,
  releasedPublicly,
  writeJsonAtomic,
  youtubeVideoIdOf,
  type ReleaseStatus,
  type ShortNumberField,
} from '@coreslopper/core';
import { MockYouTubeAnalytics, YouTubeAnalytics, type FetchLike, type ShortNumbersReader } from '@coreslopper/providers';
import { loadCalendar } from './release-calendar.js';
import { releaseProjectDirs } from './release-facts.js';
import { loadAutopilotLog, loadStatus, readPublishLog, withReleaseLock } from './release-records.js';
import { loadShortMeasurements, shortMeasurementsPath } from './short-measurements.js';
import { writeShortLearnings } from './short-learnings.js';

// CMD-PullShortMeasurements (ADR 0066, feature short-hooks): `short-numbers pull` fills the empty 7-day fields of the
// posted YouTube Shorts from the YouTube Analytics API. A user command, never a stage; one owner of the pull, and
// every write of a project's numbers takes its release lock like the board's save does.

/** The days a post waits: the 7 days of the point plus the API's 72 hours of delay (F6 in docs/research/shorts-retention-analytics.md). */
export const PULL_AFTER_DAYS = 10;
const DAY_MS = 86_400_000;

export interface PullShortMeasurementsOptions {
  /** The workspace root. */
  root: string;
  /** Only this project (slug); else every publicly released project with a calendar. */
  project?: string;
  /** The mock reader: no token, no network, and nothing is written - the lines show what a real pull would fill from made-up numbers. */
  mock?: boolean;
  now?: Date;
  log?: (line: string) => void;
  deps?: {
    /** The HTTP seam of the real reader (tests inject a fake Google). */
    fetchImpl?: FetchLike;
  };
}

/** One Short whose 7-day point the pull filled (EVT-ShortMeasurementsPulled). */
export interface PulledShort {
  project: string;
  name: string;
  /** The calendar event id of the post: `short:<name>:youtube`. */
  id: string;
  point: '7d';
  fields: ShortNumberField[];
}

export interface PullShortMeasurementsResult {
  pulled: PulledShort[];
  /** Each Short left out, with the line that names why. */
  skipped: string[];
}

interface Candidate {
  slug: string;
  dir: string;
  name: string;
  id: string;
  videoId: string;
  startDate: string;
  endDate: string;
}

const dayText = (date: Date) => date.toISOString().slice(0, 10);

/** The publish day as the calendar writes it (its own zone) and the day seven days after it. */
function sevenDayWindow(at: string): { startDate: string; endDate: string } | undefined {
  const written = /^(\d{4}-\d{2}-\d{2})/.exec(at)?.[1];
  const start = written ?? (Number.isNaN(Date.parse(at)) ? undefined : dayText(new Date(at)));
  if (!start) return undefined;
  return { startDate: start, endDate: dayText(new Date(Date.parse(`${start}T00:00:00Z`) + 7 * DAY_MS)) };
}

/** The video of a post: its live URL, else its autopilot log entry, else its publish log entry (the latest real one). */
async function videoOf(dir: string, id: string, name: string, status: ReleaseStatus): Promise<string | undefined> {
  const fromUrl = youtubeVideoIdOf(status.items[id]?.url);
  if (fromUrl) return fromUrl;
  const autopilot = await loadAutopilotLog(dir).catch(() => undefined);
  const fromAutopilot = [...(autopilot?.entries ?? [])].reverse().find((entry) => entry.event === id && entry.remote_id && !entry.mock);
  if (fromAutopilot?.remote_id) return fromAutopilot.remote_id;
  const published = await readPublishLog(dir).catch(() => undefined);
  return [...(published?.entries ?? [])].reverse().find((entry) => entry.platform === 'youtube' && entry.item === name && entry.remote_id && !entry.mock)?.remote_id;
}

/** The posted YouTube Shorts of one project that the pull asks about; the others are named in `skipped`. */
async function candidatesOf(dir: string, now: Date, skipped: string[]): Promise<Candidate[]> {
  const slug = basename(dir);
  const config = await readYamlFile(join(dir, 'project.yaml'), ProjectConfigSchema).catch(() => undefined);
  if (!config || !releasedPublicly(config)) return [];
  const calendar = await loadCalendar(dir).catch(() => undefined);
  if (!calendar) return [];
  const status = await loadStatus(dir).catch(() => undefined);
  if (!status) {
    skipped.push(`${slug}: review/release-status.json does not read; left out`);
    return [];
  }
  const found: Candidate[] = [];
  for (const event of calendar.events) {
    const match = /^short:(.+):youtube$/.exec(event.id);
    if (!match || !status.items[event.id]?.done) continue;
    const name = match[1]!;
    const age = now.getTime() - Date.parse(event.at);
    if (!(age >= PULL_AFTER_DAYS * DAY_MS)) {
      skipped.push(`${slug}/${name}: posted ${Math.max(0, Math.floor(age / DAY_MS))} days ago; the 7-day numbers come after ${PULL_AFTER_DAYS}`);
      continue;
    }
    const videoId = await videoOf(dir, event.id, name, status);
    const days = sevenDayWindow(event.at);
    if (!videoId || !days) {
      skipped.push(`${slug}/${name}: no video id; enter the live URL on the board`);
      continue;
    }
    found.push({ slug, dir, name, id: event.id, videoId, ...days });
  }
  return found;
}

/**
 * Fill the empty 7-day fields of every posted YouTube Short that is at least 10 days old. A younger Short and one
 * without a video are skipped and named. Refused with a `ConfigError` before any report is asked for when the token
 * has no analytics scope. Google's refusal stops the run (what was written stays, as does the learnings file).
 * With `mock` the whole selection runs on made-up numbers and nothing is written: they would look like real ones.
 */
export async function pullShortMeasurements(options: PullShortMeasurementsOptions): Promise<PullShortMeasurementsResult> {
  const now = options.now ?? new Date();
  const log = options.log ?? (() => undefined);
  const result: PullShortMeasurementsResult = { pulled: [], skipped: [] };
  const dirs = await releaseProjectDirs(options.root);
  if (options.project && !dirs.some((dir) => basename(dir) === options.project)) {
    throw new ValidationError(`${options.project} is not a project of this workspace with a release calendar`);
  }
  const candidates: Candidate[] = [];
  for (const dir of dirs) {
    if (options.project && basename(dir) !== options.project) continue;
    candidates.push(...(await candidatesOf(dir, now, result.skipped)));
  }
  const unreadable = new Set<string>();
  let wrote = false;
  try {
    // Nothing to ask about needs no token; with something to ask, the scope is checked before the first report.
    const reader: ShortNumbersReader | undefined =
      candidates.length === 0 ? undefined : options.mock ? new MockYouTubeAnalytics() : new YouTubeAnalytics({ fetchImpl: options.deps?.fetchImpl });
    await reader?.authorize();
    for (const candidate of candidates) {
      const name = `${candidate.slug}/${candidate.name}`;
      if (unreadable.has(candidate.slug)) continue;
      const held = await loadShortMeasurements(candidate.dir).catch(() => undefined);
      if (!held) {
        unreadable.add(candidate.slug);
        result.skipped.push(`${candidate.slug}: review/short-measurements.json does not read; left out`);
        continue;
      }
      // Nothing empty, nothing to ask: the report costs a call.
      if (youtubePointFull(held.measurements[candidate.id]?.['7d'])) {
        result.skipped.push(`${name}: the 7-day numbers are already there`);
        continue;
      }
      const report = await reader!.readShort(candidate.videoId, candidate.startDate, candidate.endDate);
      if (!report) {
        result.skipped.push(`${name}: the API has no numbers for ${candidate.startDate} to ${candidate.endDate} yet`);
        continue;
      }
      const outcome = await withReleaseLock(candidate.dir, async () => {
        // Read again under the lock: a number the user typed meanwhile stays.
        const measurements = await loadShortMeasurements(candidate.dir);
        const pulled = pullYouTubeNumbers(measurements.measurements[candidate.id]?.['7d'], report, now);
        if (pulled.kind !== 'filled' || options.mock) return pulled;
        measurements.measurements[candidate.id] = { ...measurements.measurements[candidate.id], '7d': pulled.measurement };
        await writeJsonAtomic(shortMeasurementsPath(candidate.dir), ShortMeasurementsSchema.parse(measurements));
        return pulled;
      });
      if (outcome.kind === 'filled') {
        wrote = !options.mock;
        result.pulled.push({ project: candidate.slug, name: candidate.name, id: candidate.id, point: '7d', fields: outcome.filled });
        log(options.mock ? `${name}: 7d would be pulled (${outcome.filled.join(', ')}) - mock, nothing written` : `${name}: 7d pulled (${outcome.filled.join(', ')})`);
      } else if (outcome.kind === 'unchanged') result.skipped.push(`${name}: the 7-day numbers are already there`);
      else result.skipped.push(`${name}: ${outcome.reason}; left as it is`);
    }
  } finally {
    // A failing learnings write must not replace the error that stopped the run (Google's message).
    if (wrote) await writeShortLearnings(options.root).catch((error: unknown) => log(`Warning: learnings/shorts.md was not written again: ${(error as Error).message}`));
  }
  return result;
}
