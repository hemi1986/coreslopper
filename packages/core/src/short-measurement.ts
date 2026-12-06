import { SHORT_NOTE_MAX_CHARACTERS, YouTubeShortNumbersSchema, type MeasuredPlatform, type ShortMeasurement, type ShortNumbers, type YouTubeShortNumbers } from './schema.js';

// The rules of a Short measurement the user types (CMD-RecordShortMeasurement, ADR 0066): what each field of each
// platform accepts and the text that names a wrong one. Pure; the CLI reads the files and writes the record.

/** The longest Short, in seconds (ADR 0066): the `short` command cuts no more, and the steepest drop of a Short whose length is not recorded is checked against it. */
export const SHORT_MAX_SECONDS = 60;

/** The longest average watch time a platform's analytics are typed with, in seconds. */
const MAX_WATCH_SECONDS = 600;

export type ShortNumberField = 'views' | 'viewed' | 'average_viewed' | 'engaged_views' | 'steepest_drop' | 'average_watch_time' | 'watched_full' | 'skip_rate';
/** A field of the Numbers block the user can get wrong: a number, or the Short's note. */
export type ShortWrongField = ShortNumberField | 'note';

interface FieldSpec {
  field: ShortNumberField;
  /** `whole`: digits only; `percent`: a decimal with an optional trailing percent sign; `seconds`: a decimal. */
  kind: 'whole' | 'percent' | 'seconds';
  required: boolean;
  /** The largest value: a number, the Short's length, or the views. */
  max: number | 'length' | 'views';
}

/** The fields of each platform, in the order the page shows them and a refusal names them. */
const PLATFORM_FIELDS: Record<MeasuredPlatform, readonly FieldSpec[]> = {
  youtube: [
    { field: 'views', kind: 'whole', required: true, max: 999_999_999_999 },
    { field: 'viewed', kind: 'percent', required: true, max: 100 },
    { field: 'average_viewed', kind: 'percent', required: true, max: 1000 },
    { field: 'engaged_views', kind: 'whole', required: false, max: 'views' },
    { field: 'steepest_drop', kind: 'seconds', required: false, max: 'length' },
  ],
  tiktok: [
    { field: 'views', kind: 'whole', required: true, max: 999_999_999_999 },
    {
      field: 'average_watch_time',
      kind: 'seconds',
      required: false,
      max: MAX_WATCH_SECONDS,
    },
    { field: 'watched_full', kind: 'percent', required: false, max: 100 },
    { field: 'steepest_drop', kind: 'seconds', required: false, max: 'length' },
  ],
  instagram: [
    { field: 'views', kind: 'whole', required: true, max: 999_999_999_999 },
    {
      field: 'average_watch_time',
      kind: 'seconds',
      required: false,
      max: MAX_WATCH_SECONDS,
    },
    { field: 'skip_rate', kind: 'percent', required: false, max: 100 },
  ],
};

/** The fields of one platform's Numbers block, in order, with whether each is required: the one list the page's form is built from. */
export const platformNumberFields = (platform: MeasuredPlatform): { field: ShortNumberField; required: boolean }[] =>
  PLATFORM_FIELDS[platform].map((spec) => ({ field: spec.field, required: spec.required }));

/** One wrong field of a save, a number or the note, with the text that names it. */
export interface WrongField {
  field: ShortWrongField;
  message: string;
}

/** The text that names a wrong note. */
export const WRONG_NOTE_TEXT = `Note: at most ${SHORT_NOTE_MAX_CHARACTERS} characters.`;

/** A length in seconds as the message names it: whole when whole, else one decimal. */
const lengthText = (seconds: number) => String(Math.round(seconds * 10) / 10);

/** The text that names one wrong number field. */
export function wrongFieldText(field: ShortNumberField, shortSeconds: number): string {
  switch (field) {
    case 'views':
      return 'Views: a whole number from 0, e.g. 748.';
    case 'viewed':
      return 'Viewed: a percentage from 0 to 100, e.g. 38.9.';
    case 'average_viewed':
      return 'Average percentage viewed: a percentage from 0, e.g. 26.5.';
    case 'engaged_views':
      return 'Engaged views: a whole number, at most the views.';
    case 'steepest_drop':
      return `Steepest drop: a second between 0 and ${lengthText(shortSeconds)}.`;
    case 'average_watch_time':
      return `Average watch time: seconds from 0 to ${MAX_WATCH_SECONDS}.`;
    case 'watched_full':
      return 'Watched full video: a percentage from 0 to 100.';
    case 'skip_rate':
      return 'Skip rate: a percentage from 0 to 100.';
  }
}

/** The longest text a field may hold: the biggest number (999,999,999,999) and the most decimals anyone types fit well inside. */
const FIELD_MAX_CHARACTERS = 32;

/**
 * What a field holds once typed: undefined for nothing typed, null for something that is no text or number, or
 * longer than any number needs (the client sends the field unbounded; it is cut before any pattern reads it).
 */
function typed(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return undefined;
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : null) : typeof value === 'string' ? value.trim() : null;
  if (text !== null && text.length > FIELD_MAX_CHARACTERS) return null;
  return text === '' ? undefined : text;
}

const oneDecimal = (value: number) => Math.round(value * 10) / 10;
const WHOLE = /^\d{1,12}$/;
const DECIMAL = /^\d+(?:[.,]\d+)?$/;

/** A whole number: digits only, no sign, no separator. */
function whole(text: string | null | undefined): number | undefined {
  return text && WHOLE.test(text) ? Number(text) : undefined;
}

/** A decimal as Studio shows it: a comma or a point as the mark, a trailing percent sign dropped when `percent`, one decimal kept. */
function decimal(text: string | null | undefined, percent: boolean): number | undefined {
  if (!text) return undefined;
  const bare = percent ? text.replace(/\s*%$/, '') : text;
  if (!DECIMAL.test(bare)) return undefined;
  const value = Number(bare.replace(',', '.'));
  return Number.isFinite(value) ? value : undefined;
}

export type ParsedShortNumbers = { ok: true; numbers: ShortNumbers } | { ok: false; wrong: WrongField[] };

/**
 * The numbers of one platform's point from what the user typed, every wrong field named. A required field (the views,
 * on YouTube also the viewed percentage and the average percentage viewed) must be typed; the optional ones are left
 * out when empty. Engaged views are at most the views, the second of the steepest drop at most the Short's length. A
 * field that is no text or number is wrong, never an error.
 */
export function parseShortNumbers(platform: MeasuredPlatform, input: Record<string, unknown>, shortSeconds: number): ParsedShortNumbers {
  const values: Partial<Record<ShortNumberField, number>> = {};
  const wrong: ShortNumberField[] = [];
  for (const spec of PLATFORM_FIELDS[platform]) {
    const text = typed(input[spec.field]);
    if (text === undefined && !spec.required) continue;
    const value = spec.kind === 'whole' ? whole(text) : decimal(text, spec.kind === 'percent');
    const max = spec.max === 'length' ? shortSeconds : spec.max === 'views' ? values.views : spec.max;
    // Engaged views are checked against the views; with no valid views there is nothing to compare with, so only its own form counts.
    if (value === undefined || (max !== undefined && value > max)) wrong.push(spec.field);
    else values[spec.field] = spec.kind === 'whole' ? value : oneDecimal(value);
  }
  if (wrong.length > 0)
    return {
      ok: false,
      wrong: wrong.map((field) => ({
        field,
        message: wrongFieldText(field, shortSeconds),
      })),
    };
  return { ok: true, numbers: values as ShortNumbers };
}

export type ParsedShortNote = { ok: true; note: string | null | undefined } | { ok: false; wrong: WrongField };

/**
 * The Short's note from what the user typed: trimmed, at most 500 characters; undefined when the request carries none
 * (the note stays), null when it is empty (the note is removed). Something that is no text is wrong.
 */
export function parseShortNote(input: unknown): ParsedShortNote {
  if (input === undefined || input === null) return { ok: true, note: undefined };
  const wrong = {
    ok: false,
    wrong: { field: 'note', message: WRONG_NOTE_TEXT },
  } as const;
  if (typeof input !== 'string') return wrong;
  const note = input.trim();
  if (note === '') return { ok: true, note: null };
  // Characters, not UTF-16 units: an emoji is one.
  return note.length <= SHORT_NOTE_MAX_CHARACTERS * 2 && Array.from(note).length <= SHORT_NOTE_MAX_CHARACTERS ? { ok: true, note } : wrong;
}

/** The whole hours from a post's calendar time to the entry; a post entered before its time counts 0. */
export function hoursAfterPost(postAt: string, now: Date): number {
  const hours = Math.floor((now.getTime() - Date.parse(postAt)) / 3_600_000);
  return Number.isFinite(hours) ? Math.max(0, hours) : 0;
}

/** The hours a pulled point has: the post's day 7, the end of the window the API is asked for (CMD-PullShortMeasurements). */
export const PULLED_HOURS_AFTER_POST = 7 * 24;

/** What the YouTube Analytics API reports for a Short over its first seven days. */
export interface PulledYouTubeNumbers {
  views: number;
  engagedViews: number;
  averageViewPercentage: number;
}

/** Whether a YouTube point already holds every number the pull gives (views, engaged views, average percentage viewed): nothing to ask the API for. */
export function youtubePointFull(earlier: ShortMeasurement | undefined): boolean {
  const held = earlier?.numbers as Partial<YouTubeShortNumbers> | undefined;
  return held !== undefined && held.views !== undefined && held.engaged_views !== undefined && held.average_viewed !== undefined;
}

export type PulledMeasurement =
  /** At least one empty field was filled: the point to write, and the fields filled. */
  | { kind: 'filled'; measurement: ShortMeasurement; filled: ShortNumberField[] }
  /** Every field the pull gives is already there. */
  | { kind: 'unchanged' }
  /** The API's numbers do not fit the ones the point holds (e.g. more engaged views than the user's views); nothing is written. */
  | { kind: 'refused'; reason: string };

/**
 * A YouTube point after a pull: only the fields that are empty get the API's number (views, engaged views, average
 * percentage viewed); a number the user entered stays, and the viewed percentage is never pulled. A point the pull
 * creates is by the API with the hours of the post's day 7; a point that exists keeps its own stamp.
 */
export function pullYouTubeNumbers(earlier: ShortMeasurement | undefined, pulled: PulledYouTubeNumbers, now: Date): PulledMeasurement {
  const held: Partial<YouTubeShortNumbers> = earlier ? (earlier.numbers as Partial<YouTubeShortNumbers>) : {};
  const next: Partial<YouTubeShortNumbers> = { ...held };
  const filled: ShortNumberField[] = [];
  if (held.views === undefined) {
    next.views = Math.round(pulled.views);
    filled.push('views');
  }
  if (held.engaged_views === undefined) {
    next.engaged_views = Math.round(pulled.engagedViews);
    filled.push('engaged_views');
  }
  if (held.average_viewed === undefined) {
    next.average_viewed = oneDecimal(pulled.averageViewPercentage);
    filled.push('average_viewed');
  }
  if (filled.length === 0) return { kind: 'unchanged' };
  const parsed = YouTubeShortNumbersSchema.safeParse(next);
  if (!parsed.success) return { kind: 'refused', reason: parsed.error.issues.map((issue) => issue.message).join('; ') };
  const measurement: ShortMeasurement = earlier
    ? { ...earlier, numbers: parsed.data }
    : { numbers: parsed.data, entered_at: now.toISOString(), by: 'api', hours_after_post: PULLED_HOURS_AFTER_POST };
  return { kind: 'filled', measurement, filled };
}
