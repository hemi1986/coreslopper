import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ShortMeasurementsSchema } from '../packages/core/src/schema.ts';
import { loadShortMeasurements, recordShortMeasurement, shortMeasurementsPath } from '../packages/cli/src/short-measurements.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const POSTED = 'short:Z1-works:youtube';
const NOT_POSTED = 'short:Z2-deploy:youtube';
const event = (name: string) => ({ id: `short:${name}:youtube`, at: '2027-01-08T18:00:00+01:00', platform: 'shorts', step: 'short', item: name });

/** A project with a calendar of two Shorts, the first marked posted. */
async function project(options: { measurements?: unknown } = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-measure-'));
  temporary.push(dir);
  await mkdir(join(dir, 'review'), { recursive: true });
  await writeFile(
    join(dir, 'review', 'calendar.yaml'),
    stringify({ version: 1, project: 'neon', title: 'Neon', release_date: '2027-01-08', proposed: false, timezone: 'Europe/Berlin', events: [event('Z1-works'), event('Z2-deploy'), { ...event('Z1-works'), id: 'short:Z1-works:tiktok', platform: 'tiktok' }] }),
  );
  await writeFile(join(dir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: { [POSTED]: { done: true, at: '2027-01-08T17:00:00.000Z', by: 'user' } } }));
  if (options.measurements) await writeFile(shortMeasurementsPath(dir), JSON.stringify(options.measurements));
  return dir;
}

const file = (dir: string) => readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined);

describe('the numbers of a posted YouTube Short', () => {
  it("ST-138: The user saves a YouTube Short's 48-hour numbers", async () => {
    const dir = await project();
    const result = await recordShortMeasurement(
      dir,
      { post: POSTED, point: '48h', numbers: { views: '748', viewed: '38,9', average_viewed: '26,5 %', engaged_views: '512', steepest_drop: '4' } },
      new Date('2027-01-10T19:10:00+01:00'),
    );
    expect(result.saved).toBe(true);
    const held = (await loadShortMeasurements(dir)).measurements[POSTED]!['48h']!;
    expect(held.numbers).toEqual({ views: 748, viewed: 38.9, average_viewed: 26.5, engaged_views: 512, steepest_drop: 4 });
    expect(held).toMatchObject({ by: 'user', hours_after_post: 49, entered_at: '2027-01-10T18:10:00.000Z' });
  });

  it('ST-138: A wrong number is named and nothing is saved', async () => {
    const dir = await project();
    const result = await recordShortMeasurement(
      dir,
      { post: POSTED, point: '48h', numbers: { views: '1.2k', viewed: '138', average_viewed: '26.5' } },
      new Date('2027-01-10T19:10:00+01:00'),
    );
    expect(result).toMatchObject({ saved: false, refusal: { reason: 'fields' } });
    if (result.saved) throw new Error('saved');
    expect(result.refusal.fields.map((field) => field.message)).toEqual(['Views: a whole number from 0, e.g. 748.', 'Viewed: a percentage from 0 to 100, e.g. 38.9.']);
    expect(await file(dir)).toBeUndefined();
  });

  it('ST-138: Numbers for a post that is not marked posted are refused', async () => {
    const dir = await project();
    const result = await recordShortMeasurement(dir, { post: NOT_POSTED, point: '48h', numbers: { views: '100', viewed: '50', average_viewed: '40' } }, new Date('2027-01-10T19:10:00+01:00'));
    expect(result).toMatchObject({ saved: false, refusal: { reason: 'not-posted', message: 'Mark the post as posted first.' } });
    expect(await file(dir)).toBeUndefined();
  });

  it('ST-138: Saving a point again replaces it and keeps the real hours', async () => {
    const earlier = { numbers: { views: 900, viewed: 40, average_viewed: 30, engaged_views: 500 }, entered_at: '2027-01-15T10:00:00.000Z', by: 'user', hours_after_post: 150 };
    const dir = await project({ measurements: { version: 1, measurements: { [POSTED]: { '7d': earlier } } } });
    const result = await recordShortMeasurement(dir, { post: POSTED, point: '7d', numbers: { views: '1204', viewed: '41.2', average_viewed: '30' } }, new Date('2027-01-17T02:00:00+01:00'));
    expect(result.saved).toBe(true);
    const held = (await loadShortMeasurements(dir)).measurements[POSTED]!['7d']!;
    expect(held.numbers).toEqual({ views: 1204, viewed: 41.2, average_viewed: 30 });
    expect(held.numbers).not.toHaveProperty('engaged_views');
    expect(held.hours_after_post).toBe(200);
  });
});

describe('the fields of a YouTube point', () => {
  const save = async (numbers: Record<string, unknown>, post = POSTED) => {
    const dir = await project();
    const result = await recordShortMeasurement(dir, { post, point: '48h', numbers }, new Date('2027-01-10T19:10:00+01:00'));
    return { dir, result };
  };
  const wrong = (result: Awaited<ReturnType<typeof save>>['result']) => (result.saved ? [] : result.refusal.fields.map((field) => field.field));
  const base = { views: '100', viewed: '50', average_viewed: '40' };

  it('takes a comma or a point, drops a percent sign and spaces, and stores one decimal', async () => {
    const { dir, result } = await save({ views: ' 100 ', viewed: ' 38,94 % ', average_viewed: '1000', steepest_drop: '4,25' });
    expect(result.saved).toBe(true);
    expect((await loadShortMeasurements(dir)).measurements[POSTED]!['48h']!.numbers).toMatchObject({ views: 100, viewed: 38.9, average_viewed: 1000, steepest_drop: 4.3 });
  });

  it('refuses a missing or out-of-range field and names each', async () => {
    expect(wrong((await save({})).result)).toEqual(['views', 'viewed', 'average_viewed']);
    expect(wrong((await save({ ...base, views: '1000000000000' })).result)).toEqual(['views']);
    expect(wrong((await save({ ...base, viewed: '100,1' })).result)).toEqual(['viewed']);
    expect(wrong((await save({ ...base, average_viewed: '1000,1' })).result)).toEqual(['average_viewed']);
    expect(wrong((await save({ ...base, views: '-5', viewed: '1e2' })).result)).toEqual(['views', 'viewed']);
    expect(wrong((await save({ ...base, engaged_views: '101' })).result)).toEqual(['engaged_views']);
    expect(wrong((await save({ ...base, engaged_views: '1.5' })).result)).toEqual(['engaged_views']);
    expect((await save({ ...base, engaged_views: '100' })).result.saved).toBe(true);
  });

  it('checks the steepest drop against the Short\'s recorded length, else the 60 s limit', async () => {
    const withRecord = await project();
    await mkdir(join(withRecord, 'renders', 'shorts'), { recursive: true });
    await writeFile(
      join(withRecord, 'renders', 'shorts', 'Z1-works.short.json'),
      JSON.stringify({ version: 1, name: 'Z1-works', from: 'a', to: 'b', start: 0, end: 16, duration: 16, fps: 30, source: { file: 'renders/9x16.mp4', sha256: 'a'.repeat(64) }, cut_at: '2027-01-01T00:00:00.000Z', loop: false }),
    );
    const numbers = { ...base, steepest_drop: '17' };
    const refused = await recordShortMeasurement(withRecord, { post: POSTED, point: '48h', numbers }, new Date('2027-01-10T19:10:00+01:00'));
    expect(refused).toMatchObject({ saved: false, refusal: { length: 16, fields: [{ field: 'steepest_drop', message: 'Steepest drop: a second between 0 and 16.' }] } });
    expect(wrong((await save({ ...base, steepest_drop: '60' })).result)).toEqual([]);
    expect(wrong((await save({ ...base, steepest_drop: '61' })).result)).toEqual(['steepest_drop']);
  });

  it('counts a field longer than any number needs as wrong, without reading it', async () => {
    const started = Date.now();
    const { result } = await save({ ...base, views: `1${' '.repeat(60_000)}1`, viewed: '9'.repeat(33), engaged_views: ' '.repeat(60_000) });
    expect(wrong(result)).toEqual(['views', 'viewed']);
    expect(Date.now() - started).toBeLessThan(500);
    expect((await save({ ...base, views: `   ${'7'.repeat(12)}   `, viewed: `${'0'.repeat(20)}38,9` })).result.saved).toBe(true);
  });

  it('names a field that is no text or number instead of failing', async () => {
    expect(wrong((await save({ views: { a: 1 }, viewed: ['5'], average_viewed: null, engaged_views: true })).result)).toEqual(['views', 'viewed', 'average_viewed', 'engaged_views']);
  });

  it('refuses a TikTok post that is not marked posted and a post that is not in the calendar', async () => {
    const dir = await project();
    const other = await recordShortMeasurement(dir, { post: 'short:Z1-works:tiktok', point: '48h', numbers: base }, new Date());
    expect(other).toMatchObject({ saved: false, refusal: { reason: 'not-posted' } });
    expect(await file(dir)).toBeUndefined();
    await expect(recordShortMeasurement(dir, { post: 'short:Z9-none:youtube', point: '48h', numbers: base }, new Date())).rejects.toThrow(/not in the release calendar/);
    await expect(recordShortMeasurement(dir, { post: 'youtube', point: '48h', numbers: base }, new Date())).rejects.toThrow(/not the post of a Short/);
  });

  it('counts a post entered before its time as 0 hours after the post', async () => {
    const dir = await project();
    await recordShortMeasurement(dir, { post: POSTED, point: '48h', numbers: base }, new Date('2027-01-08T10:00:00+01:00'));
    expect((await loadShortMeasurements(dir)).measurements[POSTED]!['48h']!.hours_after_post).toBe(0);
  });
});

describe('the saved file', () => {
  it('holds no engaged views above the views, whoever wrote it', () => {
    const entry = (numbers: Record<string, number>) => ({ version: 1, measurements: { [POSTED]: { '48h': { numbers, entered_at: '2027-01-10T18:10:00.000Z', by: 'api', hours_after_post: 49 } } } });
    expect(ShortMeasurementsSchema.safeParse(entry({ views: 100, viewed: 50, average_viewed: 40, engaged_views: 100 })).success).toBe(true);
    expect(ShortMeasurementsSchema.safeParse(entry({ views: 100, viewed: 50, average_viewed: 40, engaged_views: 101 })).success).toBe(false);
  });
});
