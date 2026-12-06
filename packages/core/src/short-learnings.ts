import { MEASUREMENT_POINTS, type MeasurementPoint } from './calendar.js';
import type { MeasuredPlatform, ShortNumbers } from './schema.js';

// RM-ShortLearnings (ADR 0066): the text of `learnings/shorts.md`, laid out from what the CLI read. Pure: the same
// Shorts give the same bytes, in whatever order they come.

/** One saved point of a Short on one platform. */
export interface LearnedMeasurement {
  platform: MeasuredPlatform;
  point: MeasurementPoint;
  /** The whole hours after the post, as saved. */
  hours: number;
  numbers: ShortNumbers;
}

/** A measured Short with everything the file says about it; a missing value is left out and reads "–". */
export interface LearnedShort {
  projectSlug: string;
  projectTitle: string;
  name: string;
  /** The calendar time of the earliest post that has a measurement, as the calendar writes it (`2027-01-08T18:00:00+01:00`). */
  postedAt?: string;
  /** The Short's length in seconds (Short record). */
  length?: number;
  /** Whether the Short is a loop cut (Short record). */
  loop?: boolean;
  /** The Short it varies: its name, or null when the upload data names none. Absent without upload data. */
  variantOf?: string | null;
  /** The Short opener it starts on: a shot id, or null when it starts on none. Absent without a Short record. */
  opener?: string | null;
  /** The text of the hook line in the timing. */
  hookLine?: string;
  frame0?: string;
  whyStop?: string;
  /** The result the pick applied (upload data). */
  applied?: string;
  /** The opening check's stopper and first line (Short record). */
  stopper?: string;
  firstLine?: string;
  measurements: LearnedMeasurement[];
  note?: string;
}

const MISSING = '–';
const PLATFORM_ORDER: readonly MeasuredPlatform[] = ['youtube', 'tiktok', 'instagram'];
const PLATFORM_NAMES: Record<MeasuredPlatform, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' };

export const SHORT_LEARNINGS_INTRO =
  'This file is generated from the numbers recorded on the release board (`npm run cli -- short-learnings` writes it again); never edit it by hand. ' +
  'A single result is a hint, not a rule. Numbers of a loop cut compare by engaged views, because a loop cut inflates views.';

export const NO_MEASURED_SHORT = 'No measured Short yet.';

/** A value on one line, trimmed; nothing left reads "–". */
const oneLine = (value: string | undefined): string => {
  const text = value?.replace(/\s+/g, ' ').trim();
  return text ? text : MISSING;
};

/** A number as the platform shows it: whole, or with at most one decimal. */
const shown = (value: number): string => String(Math.round(value * 10) / 10);

/** The day of a calendar time, as the calendar writes it (its own zone). */
const dayOf = (at: string | undefined): string => (at && /^\d{4}-\d{2}-\d{2}/.test(at) ? at.slice(0, 10) : MISSING);

/** One row's numbers as text. YouTube shows the swiped-away share (100 − viewed), and the engaged views beside the views. */
export function numbersText(platform: MeasuredPlatform, numbers: ShortNumbers): string {
  const parts: string[] = [];
  const has = <K extends string>(key: K): boolean => key in numbers && typeof (numbers as Record<string, unknown>)[key] === 'number';
  const value = (key: string): number => (numbers as unknown as Record<string, number>)[key]!;
  parts.push(`${value('views')} views${platform === 'youtube' && has('engaged_views') ? ` (${value('engaged_views')} engaged)` : ''}`);
  if (platform === 'youtube' && has('viewed')) {
    parts.push(`swiped away ${shown(100 - value('viewed'))} %`, `viewed ${shown(value('viewed'))} %`);
    if (has('average_viewed')) parts.push(`average viewed ${shown(value('average_viewed'))} %`);
  }
  if (has('average_watch_time')) parts.push(`average watch time ${shown(value('average_watch_time'))} s`);
  if (has('watched_full')) parts.push(`watched full ${shown(value('watched_full'))} %`);
  if (has('skip_rate')) parts.push(`skip rate ${shown(value('skip_rate'))} %`);
  if (has('steepest_drop')) parts.push(`steepest drop at ${shown(value('steepest_drop'))} s`);
  return parts.join(', ');
}

/** Newest post first; a Short with no known post time last; then by project and name, so the order never depends on the input. */
function newestFirst(a: LearnedShort, b: LearnedShort): number {
  const time = (short: LearnedShort) => (short.postedAt ? Date.parse(short.postedAt) : Number.NaN);
  const [ta, tb] = [time(a), time(b)];
  if (!Number.isNaN(ta) || !Number.isNaN(tb)) {
    if (Number.isNaN(ta)) return 1;
    if (Number.isNaN(tb)) return -1;
    if (ta !== tb) return tb - ta;
  }
  return a.projectSlug.localeCompare(b.projectSlug, 'en') || a.name.localeCompare(b.name, 'en');
}

function section(short: LearnedShort): string {
  const yesNo = (value: boolean | undefined) => (value === undefined ? MISSING : value ? 'yes' : 'no');
  const rows = PLATFORM_ORDER.flatMap((platform) =>
    MEASUREMENT_POINTS.flatMap((point) => {
      const found = short.measurements.find((entry) => entry.platform === platform && entry.point === point);
      return found ? [`| ${PLATFORM_NAMES[platform]} | ${point} | ${found.hours} | ${numbersText(platform, found.numbers)} |`] : [];
    }),
  );
  const note = short.note?.trim();
  return [
    `## ${oneLine(short.projectTitle)} – ${short.name}`,
    '',
    `- Project: ${short.projectSlug}`,
    `- Posted: ${dayOf(short.postedAt)}`,
    `- Length: ${short.length === undefined ? MISSING : `${shown(short.length)} s`}`,
    `- Loop cut: ${yesNo(short.loop)}`,
    `- Variant of: ${short.variantOf === undefined ? MISSING : (short.variantOf ?? 'none')}`,
    `- Short opener: ${short.opener === undefined ? MISSING : (short.opener ?? 'none')}`,
    `- Hook line: ${oneLine(short.hookLine)}`,
    `- Frame 0: ${oneLine(short.frame0)}`,
    `- Why a stranger stops: ${oneLine(short.whyStop)}`,
    `- Applied result: ${oneLine(short.applied)}`,
    `- Opening stopper: ${oneLine(short.stopper)}`,
    `- Opening first line: ${oneLine(short.firstLine)}`,
    '',
    '| Platform | Point | Hours after post | Numbers |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
    note ? `Note:\n\n${note.replace(/\r\n?/g, '\n').replace(/^/gm, '> ')}` : `Note: ${MISSING}`,
  ].join('\n');
}

/** The whole file: its paragraph, then one section per measured Short, newest post first. */
export function renderShortLearnings(shorts: LearnedShort[]): string {
  const measured = shorts.filter((short) => short.measurements.length > 0).sort(newestFirst);
  const body = measured.length === 0 ? NO_MEASURED_SHORT : measured.map(section).join('\n\n');
  return `# Short learnings\n\n${SHORT_LEARNINGS_INTRO}\n\n${body}\n`;
}

/** Whether the text of `learnings/shorts.md` lists at least one measured Short: a section per Short starts with `## `. */
export function listsMeasuredShort(text: string): boolean {
  return /^## /m.test(text);
}
