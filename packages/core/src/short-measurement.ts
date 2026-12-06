import type { YouTubeShortNumbers } from './schema.js';

// The rules of a Short measurement the user types (CMD-RecordShortMeasurement, ADR 0066): what each YouTube field
// accepts and the text that names a wrong one. Pure; the CLI reads the files and writes the record.

/** The longest Short, in seconds (ADR 0066): the `short` command cuts no more, and the steepest drop of a Short whose length is not recorded is checked against it. */
export const SHORT_MAX_SECONDS = 60;

export type YouTubeNumberField = 'views' | 'viewed' | 'average_viewed' | 'engaged_views' | 'steepest_drop';

export const YOUTUBE_NUMBER_FIELDS: readonly YouTubeNumberField[] = ['views', 'viewed', 'average_viewed', 'engaged_views', 'steepest_drop'];

export interface WrongNumber {
  field: YouTubeNumberField;
  message: string;
}

/** A length in seconds as the message names it: whole when whole, else one decimal. */
const lengthText = (seconds: number) => String(Math.round(seconds * 10) / 10);

/** The text that names one wrong field. */
export function wrongNumberText(field: YouTubeNumberField, shortSeconds: number): string {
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

export type ParsedYouTubeNumbers = { ok: true; numbers: YouTubeShortNumbers } | { ok: false; wrong: WrongNumber[] };

/**
 * The YouTube numbers of one point from what the user typed, every wrong field named. Views, viewed and the average
 * percentage viewed are required; engaged views (at most the views) and the second of the steepest drop (0 to the
 * Short's length) are optional and left out when empty. A field that is no text or number is wrong, never an error.
 */
export function parseYouTubeNumbers(input: Record<string, unknown>, shortSeconds: number): ParsedYouTubeNumbers {
  const wrong = new Set<YouTubeNumberField>();
  const views = whole(typed(input.views));
  if (views === undefined) wrong.add('views');
  const viewed = decimal(typed(input.viewed), true);
  if (viewed === undefined || viewed > 100) wrong.add('viewed');
  const average = decimal(typed(input.average_viewed), true);
  if (average === undefined || average > 1000) wrong.add('average_viewed');
  const engagedText = typed(input.engaged_views);
  const engaged = engagedText === undefined ? undefined : whole(engagedText);
  if (engagedText !== undefined && (engaged === undefined || (views !== undefined && engaged > views))) wrong.add('engaged_views');
  const dropText = typed(input.steepest_drop);
  const drop = dropText === undefined ? undefined : decimal(dropText, false);
  if (dropText !== undefined && (drop === undefined || drop > shortSeconds)) wrong.add('steepest_drop');
  if (wrong.size > 0 || views === undefined || viewed === undefined || average === undefined) {
    return { ok: false, wrong: YOUTUBE_NUMBER_FIELDS.filter((field) => wrong.has(field)).map((field) => ({ field, message: wrongNumberText(field, shortSeconds) })) };
  }
  return {
    ok: true,
    numbers: {
      views,
      viewed: oneDecimal(viewed),
      average_viewed: oneDecimal(average),
      ...(engaged !== undefined ? { engaged_views: engaged } : {}),
      ...(drop !== undefined ? { steepest_drop: oneDecimal(drop) } : {}),
    },
  };
}

/** The whole hours from a post's calendar time to the entry; a post entered before its time counts 0. */
export function hoursAfterPost(postAt: string, now: Date): number {
  const hours = Math.floor((now.getTime() - Date.parse(postAt)) / 3_600_000);
  return Number.isFinite(hours) ? Math.max(0, hours) : 0;
}
