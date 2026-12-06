import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import {
  MEASUREMENT_POINTS,
  MEASURED_PLATFORMS,
  SHORT_MAX_SECONDS,
  ShortMeasurementsSchema,
  ValidationError,
  hoursAfterPost,
  measureId,
  parseShortNote,
  parseShortNumbers,
  readJsonFile,
  writeJsonAtomic,
  type MeasuredPlatform,
  type MeasurementPoint,
  type ShortMeasurement,
  type ShortMeasurements,
  type WrongField,
  SHORT_NAME_PATTERN,
} from '@coreslopper/core';
import { loadCalendar } from './release-calendar.js';
import { readShortRecord } from './release-files.js';
import { loadStatus, withReleaseRecords } from './release-records.js';

// CMD-RecordShortMeasurement: the user's numbers of a posted Short, entered on its post card (ADR 0066). One owner of
// `review/short-measurements.json`; every write takes the project's release lock.

export const shortMeasurementsPath = (projectRoot: string) => join(projectRoot, 'review', 'short-measurements.json');

export async function loadShortMeasurements(projectRoot: string): Promise<ShortMeasurements> {
  const path = shortMeasurementsPath(projectRoot);
  return existsSync(path) ? readJsonFile(path, ShortMeasurementsSchema) : { version: 1, measurements: {}, notes: {} };
}

/**
 * The length the steepest drop is checked against: the Short's recorded duration, else the fixed 60 s limit of a
 * Short (a Short cut before records existed has none). An unreadable record counts as none.
 */
export async function shortLength(projectRoot: string, name: string): Promise<number> {
  const record = await readShortRecord(join(projectRoot, 'renders'), name).catch(() => undefined);
  return record && 'duration' in record ? record.duration : SHORT_MAX_SECONDS;
}

export interface RecordShortMeasurementInput {
  /** The calendar event id of the Short's post: `short:<name>:<platform>`. */
  post: string;
  point: MeasurementPoint;
  /** The fields as typed: strings (numbers are taken as their text). */
  numbers: Record<string, unknown>;
  /** The Short's note as typed: absent leaves it, empty removes it. */
  note?: unknown;
}

/** Why a save wrote nothing (EVT-ShortMeasurementRefused). */
export interface ShortMeasurementRefusal {
  reason: 'not-posted' | 'no-measurements' | 'fields';
  /** The text that names the reason, in English. */
  message: string;
  /** Every wrong field with its text; only for `fields`. */
  fields: WrongField[];
  /** The length of the Short the steepest drop is checked against. */
  length: number;
}

export type SavedShortMeasurement = {
  saved: true;
  id: string;
  point: MeasurementPoint;
  measurement: ShortMeasurement;
  length: number;
  /** The Short's note after the save; absent when it has none. */
  note?: string;
  /** The Short's measure event of this point, when this save gave it its done mark (by the user). */
  measureDone?: { id: string; at: string };
};

/** EVT-ShortMeasured: the point is written, with the hours since the post; or EVT-ShortMeasurementRefused: nothing is written. */
export type RecordShortMeasurementResult = SavedShortMeasurement | { saved: false; refusal: ShortMeasurementRefusal };

/** The post of a Short: a Short's name is what `short` accepts, so it is never a key an object has of its own. */
const POST_ID = new RegExp(`^short:(${SHORT_NAME_PATTERN.source.slice(1, -1)}):(youtube|tiktok|instagram|x)$`);

/** The Short's note, read only from the file's own entries. */
export const shortNote = (measurements: ShortMeasurements, name: string): string | undefined => (Object.hasOwn(measurements.notes, name) ? measurements.notes[name] : undefined);

/** Whether a measurement counts for the measure event: a YouTube measurement without its viewed percentage (an incomplete API pull) does not. */
function isComplete(platform: MeasuredPlatform, measurement: ShortMeasurement | undefined): boolean {
  if (!measurement) return false;
  return platform !== 'youtube' || ('viewed' in measurement.numbers && typeof measurement.numbers.viewed === 'number');
}

/**
 * Save one point of a posted Short's numbers (and its note), replacing the point's earlier entry. Refused, with
 * nothing written, when the post has no done mark ("Mark the post as posted first."), when its platform has no
 * numbers (X), or when a field or the note is missing or out of its range (each named). A late entry is taken: it
 * keeps its real hours. When every platform the Short has a done mark on then has this point, the Short's measure
 * event of the point gets its done mark, by the user – in the same locked write.
 */
export async function recordShortMeasurement(projectRoot: string, input: RecordShortMeasurementInput, now: Date): Promise<RecordShortMeasurementResult> {
  const match = POST_ID.exec(input.post);
  if (!match) throw new ValidationError(`${input.post} is not the post of a Short`);
  if (!MEASUREMENT_POINTS.includes(input.point)) throw new ValidationError('point must be 48h or 7d');
  const [, name = '', platform = ''] = match;
  const refuse = (reason: ShortMeasurementRefusal['reason'], message: string, length: number, fields: WrongField[] = []): RecordShortMeasurementResult => ({
    saved: false,
    refusal: { reason, message, fields, length },
  });
  return withReleaseRecords(projectRoot, async (held) => {
    const calendar = await loadCalendar(projectRoot);
    const event = calendar?.events.find((candidate) => candidate.id === input.post);
    if (!event) throw new ValidationError(`${input.post} is not in the release calendar`);
    const length = await shortLength(projectRoot, name);
    if (!isMeasured(platform)) return refuse('no-measurements', 'X has no Short numbers.', length);
    const status = await loadStatus(projectRoot);
    if (!status.items[input.post]?.done) return refuse('not-posted', 'Mark the post as posted first.', length);
    const parsed = parseShortNumbers(platform, input.numbers, length);
    const note = parseShortNote(input.note);
    const wrong = [...(parsed.ok ? [] : parsed.wrong), ...(note.ok ? [] : [note.wrong])];
    if (wrong.length > 0 || !parsed.ok || !note.ok) return refuse('fields', wrong.map((item) => item.message).join(' '), length, wrong);
    const measurements = await loadShortMeasurements(projectRoot);
    const earlier = measurements.measurements[input.post]?.[input.point];
    // The same numbers again (the note changed through Change) keep the point's own stamp: when the numbers were read does not move.
    // Completing a pulled point (only the viewed percentage is new) keeps the pull's hours: the numbers are still those of day 7, only the entry is the user's now.
    const completesPull = earlier?.by === 'api' && isDeepStrictEqual({ ...parsed.numbers, viewed: undefined }, { ...earlier.numbers, viewed: undefined });
    const measurement: ShortMeasurement =
      earlier && isDeepStrictEqual(earlier.numbers, parsed.numbers)
        ? earlier
        : { numbers: parsed.numbers, entered_at: now.toISOString(), by: 'user', hours_after_post: completesPull ? earlier!.hours_after_post : hoursAfterPost(event.at, now) };
    measurements.measurements[input.post] = {
      ...measurements.measurements[input.post],
      [input.point]: measurement,
    };
    const notes = new Map(Object.entries(measurements.notes));
    if (note.note === null) notes.delete(name);
    else if (note.note !== undefined) notes.set(name, note.note);
    measurements.notes = Object.fromEntries(notes);
    await writeJsonAtomic(shortMeasurementsPath(projectRoot), ShortMeasurementsSchema.parse(measurements));
    const kept = notes.get(name);
    const saved: SavedShortMeasurement = {
      saved: true,
      id: input.post,
      point: input.point,
      measurement,
      length,
      ...(kept ? { note: kept } : {}),
    };
    // The measure event is done once every platform the Short went to has this point.
    const measure = calendar?.events.find((candidate) => candidate.id === measureId(name, input.point));
    const posted = MEASURED_PLATFORMS.filter((each) => status.items[`short:${name}:${each}`]?.done);
    if (
      measure &&
      !status.items[measure.id]?.done &&
      posted.every((each) => isComplete(each, measurements.measurements[`short:${name}:${each}`]?.[input.point]))
    ) {
      await held.updateStatus(measure.id, { done: true, by: 'user' }, now);
      saved.measureDone = { id: measure.id, at: now.toISOString() };
    }
    return saved;
  });
}

const isMeasured = (platform: string): platform is MeasuredPlatform => (MEASURED_PLATFORMS as readonly string[]).includes(platform);
