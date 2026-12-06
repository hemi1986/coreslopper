import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  MEASUREMENT_POINTS,
  SHORT_MAX_SECONDS,
  ShortMeasurementsSchema,
  ValidationError,
  hoursAfterPost,
  parseYouTubeNumbers,
  readJsonFile,
  writeJsonAtomic,
  type MeasurementPoint,
  type ShortMeasurement,
  type ShortMeasurements,
  type WrongNumber,
} from '@coreslopper/core';
import { loadCalendar } from './release-calendar.js';
import { readShortRecord } from './release-files.js';
import { loadStatus, withReleaseLock } from './release-records.js';

// CMD-RecordShortMeasurement: the user's numbers of a posted Short, entered on its post card (ADR 0066). One owner of
// `review/short-measurements.json`; every write takes the project's release lock.

export const shortMeasurementsPath = (projectRoot: string) => join(projectRoot, 'review', 'short-measurements.json');

export async function loadShortMeasurements(projectRoot: string): Promise<ShortMeasurements> {
  const path = shortMeasurementsPath(projectRoot);
  return existsSync(path) ? readJsonFile(path, ShortMeasurementsSchema) : { version: 1, measurements: {} };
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
}

/** Why a save wrote nothing (EVT-ShortMeasurementRefused). */
export interface ShortMeasurementRefusal {
  reason: 'not-posted' | 'no-measurements' | 'fields';
  /** The text that names the reason, in English. */
  message: string;
  /** Every wrong field with its text; only for `fields`. */
  fields: WrongNumber[];
  /** The length of the Short the steepest drop is checked against. */
  length: number;
}

export type RecordShortMeasurementResult =
  /** EVT-ShortMeasured: the point is written, with the hours since the post. */
  | { saved: true; id: string; point: MeasurementPoint; measurement: ShortMeasurement; length: number }
  | { saved: false; refusal: ShortMeasurementRefusal };

const POST_ID = /^short:(.+):(youtube|tiktok|instagram|x)$/;

/**
 * Save one point of a posted Short's numbers, replacing the point's earlier entry. Refused, with nothing written, when
 * the post has no done mark ("Mark the post as posted first."), when its platform has no measurements, or when a
 * field is missing or out of its range (each named). A late entry is taken: it keeps its real hours.
 */
export async function recordShortMeasurement(projectRoot: string, input: RecordShortMeasurementInput, now: Date): Promise<RecordShortMeasurementResult> {
  const match = POST_ID.exec(input.post);
  if (!match) throw new ValidationError(`${input.post} is not the post of a Short`);
  if (!MEASUREMENT_POINTS.includes(input.point)) throw new ValidationError('point must be 48h or 7d');
  const [, name = '', platform = ''] = match;
  const refuse = (reason: ShortMeasurementRefusal['reason'], message: string, length: number, fields: WrongNumber[] = []): RecordShortMeasurementResult => ({
    saved: false,
    refusal: { reason, message, fields, length },
  });
  return withReleaseLock(projectRoot, async () => {
    const event = (await loadCalendar(projectRoot))?.events.find((candidate) => candidate.id === input.post);
    if (!event) throw new ValidationError(`${input.post} is not in the release calendar`);
    const length = await shortLength(projectRoot, name);
    if (platform !== 'youtube') return refuse('no-measurements', `${platform} has no measurements yet.`, length);
    if (!(await loadStatus(projectRoot)).items[input.post]?.done) return refuse('not-posted', 'Mark the post as posted first.', length);
    const parsed = parseYouTubeNumbers(input.numbers, length);
    if (!parsed.ok) return refuse('fields', parsed.wrong.map((wrong) => wrong.message).join(' '), length, parsed.wrong);
    const measurements = await loadShortMeasurements(projectRoot);
    const measurement: ShortMeasurement = { numbers: parsed.numbers, entered_at: now.toISOString(), by: 'user', hours_after_post: hoursAfterPost(event.at, now) };
    measurements.measurements[input.post] = { ...measurements.measurements[input.post], [input.point]: measurement };
    await writeJsonAtomic(shortMeasurementsPath(projectRoot), ShortMeasurementsSchema.parse(measurements));
    return { saved: true, id: input.post, point: input.point, measurement, length };
  });
}
