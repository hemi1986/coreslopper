import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { ShortMeasurementsSchema } from '../packages/core/src/schema.ts';
import { loadStatus } from '../packages/cli/src/release-records.ts';
import { loadShortMeasurements, recordShortMeasurement, shortMeasurementsPath, shortNote } from '../packages/cli/src/short-measurements.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const NOW = new Date('2027-01-10T19:10:00+01:00');
const post = (name: string, platform: string) => ({ id: `short:${name}:${platform}`, at: '2027-01-08T18:00:00+01:00', platform: platform === 'youtube' ? 'shorts' : platform, step: 'short', item: name });
const measure = (name: string, point: string, platform = 'shorts') => ({ id: `measure:${name}:${point}`, at: point === '48h' ? '2027-01-10T10:00:00+01:00' : '2027-01-15T10:00:00+01:00', platform, step: 'measure', item: name });
const posted = (id: string) => [id, { done: true, at: '2027-01-08T17:00:00.000Z', by: 'user' }] as const;

/** A project whose calendar holds the Short "Z1-works" on every platform with its two measure events; `done` lists the posts with a done mark. */
async function project(done: string[], options: { measurements?: unknown; withoutMeasureEvents?: boolean } = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-measure-platforms-'));
  temporary.push(dir);
  await mkdir(join(dir, 'review'), { recursive: true });
  const events = [
    ...['youtube', 'tiktok', 'instagram', 'x'].map((platform) => post('Z1-works', platform)),
    ...(options.withoutMeasureEvents ? [] : [measure('Z1-works', '48h'), measure('Z1-works', '7d')]),
  ];
  await writeFile(join(dir, 'review', 'calendar.yaml'), stringify({ version: 1, project: 'neon', title: 'Neon', release_date: '2027-01-08', proposed: false, timezone: 'Europe/Berlin', events }));
  await writeFile(join(dir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: Object.fromEntries(done.map(posted)) }));
  if (options.measurements) await writeFile(shortMeasurementsPath(dir), JSON.stringify(options.measurements));
  return dir;
}

const file = (dir: string) => readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined);
const entry = (numbers: Record<string, number>) => ({ numbers, entered_at: '2027-01-10T18:10:00.000Z', by: 'user', hours_after_post: 49 });

describe('the numbers of a posted TikTok Short and Instagram Reel', () => {
  it("ST-139: The user saves a TikTok Short's numbers", async () => {
    const dir = await project(['short:Z1-works:tiktok']);
    const result = await recordShortMeasurement(dir, { post: 'short:Z1-works:tiktok', point: '48h', numbers: { views: '2300', average_watch_time: '6,4', watched_full: '18 %' } }, NOW);
    expect(result.saved).toBe(true);
    const held = (await loadShortMeasurements(dir)).measurements['short:Z1-works:tiktok']!['48h']!;
    expect(held.numbers).toEqual({ views: 2300, average_watch_time: 6.4, watched_full: 18 });
    expect(held).toMatchObject({ by: 'user', hours_after_post: 49 });
  });

  it('ST-139: A skip rate over 100 is refused', async () => {
    const dir = await project(['short:Z1-works:instagram']);
    const result = await recordShortMeasurement(dir, { post: 'short:Z1-works:instagram', point: '7d', numbers: { views: '640', skip_rate: '120' } }, NOW);
    expect(result).toMatchObject({ saved: false, refusal: { reason: 'fields', message: 'Skip rate: a percentage from 0 to 100.', fields: [{ field: 'skip_rate' }] } });
    expect(await file(dir)).toBeUndefined();
  });

  it('ST-139: The measure event is done once every posted platform has the point', async () => {
    const youtube = 'short:Z1-works:youtube';
    const earlier = { version: 1, measurements: { [youtube]: { '48h': entry({ views: 748, viewed: 38.9, average_viewed: 26.5 }) } } };
    const dir = await project([youtube, 'short:Z1-works:tiktok'], { measurements: earlier });
    expect((await loadStatus(dir)).items['measure:Z1-works:48h']).toBeUndefined();
    const result = await recordShortMeasurement(dir, { post: 'short:Z1-works:tiktok', point: '48h', numbers: { views: '2300' } }, NOW);
    expect(result).toMatchObject({ saved: true, measureDone: { id: 'measure:Z1-works:48h' } });
    expect((await loadStatus(dir)).items['measure:Z1-works:48h']).toEqual({ done: true, at: NOW.toISOString(), by: 'user' });
    // the other point is still open
    expect((await loadStatus(dir)).items['measure:Z1-works:7d']).toBeUndefined();
  });
});

describe('the fields of a TikTok and an Instagram point', () => {
  const save = async (platform: string, numbers: Record<string, unknown>, note?: unknown) => {
    const dir = await project([`short:Z1-works:${platform}`]);
    const result = await recordShortMeasurement(dir, { post: `short:Z1-works:${platform}`, point: '48h', numbers, note }, NOW);
    return { dir, result };
  };
  const wrong = (result: Awaited<ReturnType<typeof save>>['result']) => (result.saved ? [] : result.refusal.fields.map((field) => `${field.field}: ${field.message}`));

  it('needs only the views and leaves the optional fields out', async () => {
    for (const platform of ['tiktok', 'instagram']) {
      const { dir, result } = await save(platform, { views: '12' });
      expect(result.saved).toBe(true);
      expect((await loadShortMeasurements(dir)).measurements[`short:Z1-works:${platform}`]!['48h']!.numbers).toEqual({ views: 12 });
    }
    expect(wrong((await save('tiktok', {})).result)).toEqual(['views: Views: a whole number from 0, e.g. 748.']);
  });

  it("names each wrong TikTok field with the text of the story", async () => {
    const { result } = await save('tiktok', { views: '5', average_watch_time: '601', watched_full: '101', steepest_drop: '61' });
    expect(wrong(result)).toEqual([
      'average_watch_time: Average watch time: seconds from 0 to 600.',
      'watched_full: Watched full video: a percentage from 0 to 100.',
      'steepest_drop: Steepest drop: a second between 0 and 60.',
    ]);
    expect((await save('tiktok', { views: '5', average_watch_time: '600', watched_full: '100', steepest_drop: '60' })).result.saved).toBe(true);
  });

  it('takes no field of another platform: the skip rate is Instagram’s, the viewed percentage YouTube’s', async () => {
    const tiktok = await save('tiktok', { views: '5', skip_rate: '200', viewed: '500' });
    expect(tiktok.result.saved).toBe(true);
    expect((await loadShortMeasurements(tiktok.dir)).measurements['short:Z1-works:tiktok']!['48h']!.numbers).toEqual({ views: 5 });
    const instagram = await save('instagram', { views: '5', skip_rate: '100,0 %', watched_full: '999', average_watch_time: '12' });
    expect((await loadShortMeasurements(instagram.dir)).measurements['short:Z1-works:instagram']!['48h']!.numbers).toEqual({ views: 5, skip_rate: 100, average_watch_time: 12 });
  });

  it('refuses a post on X with "X has no Short numbers." and writes nothing', async () => {
    const dir = await project(['short:Z1-works:x']);
    const result = await recordShortMeasurement(dir, { post: 'short:Z1-works:x', point: '48h', numbers: { views: '1' } }, NOW);
    expect(result).toMatchObject({ saved: false, refusal: { reason: 'no-measurements', message: 'X has no Short numbers.' } });
    expect(await file(dir)).toBeUndefined();
  });

  it('refuses a TikTok post without a done mark', async () => {
    const dir = await project([]);
    const result = await recordShortMeasurement(dir, { post: 'short:Z1-works:tiktok', point: '48h', numbers: { views: '1' } }, NOW);
    expect(result).toMatchObject({ saved: false, refusal: { reason: 'not-posted', message: 'Mark the post as posted first.' } });
  });
});

describe('the Short’s note', () => {
  const tiktok = 'short:Z1-works:tiktok';
  const save = async (dir: string, note: unknown, numbers: Record<string, unknown> = { views: '1' }) => recordShortMeasurement(dir, { post: tiktok, point: '7d', numbers, note }, NOW);
  const notes = async (dir: string) => (await loadShortMeasurements(dir)).notes;

  it('is trimmed, kept once per Short and returned with the save', async () => {
    const dir = await project([tiktok]);
    const result = await save(dir, '  The fire frame holds, the calm frame does not  ');
    expect(result).toMatchObject({ saved: true, note: 'The fire frame holds, the calm frame does not' });
    expect(await notes(dir)).toEqual({ 'Z1-works': 'The fire frame holds, the calm frame does not' });
  });

  it('stays when the save carries none, and an empty note removes it', async () => {
    const dir = await project([tiktok]);
    await save(dir, 'keep me');
    const unchanged = await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '2' } }, NOW);
    expect(unchanged).toMatchObject({ saved: true, note: 'keep me' });
    expect(await notes(dir)).toEqual({ 'Z1-works': 'keep me' });
    const removed = await save(dir, '   ');
    expect(removed.saved && removed.note).toBeUndefined();
    expect(await notes(dir)).toEqual({});
  });

  it('takes 500 characters, counted as characters, and refuses 501 with "Note: at most 500 characters."', async () => {
    const dir = await project([tiktok]);
    expect((await save(dir, '🔥'.repeat(500))).saved).toBe(true);
    const refused = await save(dir, 'x'.repeat(501), { views: '9' });
    expect(refused).toMatchObject({ saved: false, refusal: { reason: 'fields', message: 'Note: at most 500 characters.', fields: [{ field: 'note' }] } });
    expect((await save(dir, 'x'.repeat(500))).saved).toBe(true);
    expect((await notes(dir))['Z1-works']).toHaveLength(500);
  });

  it('names a note that is no text, with the wrong number fields, and writes nothing', async () => {
    const dir = await project([tiktok]);
    const result = await save(dir, { a: 1 }, { views: 'many' });
    expect(result).toMatchObject({ saved: false, refusal: { fields: [{ field: 'views' }, { field: 'note' }] } });
    expect(await file(dir)).toBeUndefined();
  });
});

describe('a point saved again', () => {
  const tiktok = 'short:Z1-works:tiktok';

  it('keeps the point’s own stamp when only the note changes, and re-stamps when a number does', async () => {
    const dir = await project([tiktok]);
    await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '2300', watched_full: '18' } }, NOW);
    const first = (await loadShortMeasurements(dir)).measurements[tiktok]!['48h']!;
    const later = new Date('2027-01-15T10:00:00+01:00');
    const noteOnly = await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { watched_full: '18,0 %', views: ' 2300 ' }, note: 'only the note' }, later);
    expect(noteOnly).toMatchObject({ saved: true, note: 'only the note', measurement: { entered_at: NOW.toISOString(), hours_after_post: 49 } });
    const held = await loadShortMeasurements(dir);
    expect(held.measurements[tiktok]!['48h']).toEqual(first);
    expect(held.notes).toEqual({ 'Z1-works': 'only the note' });
    await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '2301', watched_full: '18' } }, later);
    expect((await loadShortMeasurements(dir)).measurements[tiktok]!['48h']).toMatchObject({ entered_at: later.toISOString(), hours_after_post: 160 });
  });
});

describe('a Short named like an object’s own key', () => {
  it('keeps and shows its note: the name is only a key of the notes', async () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      const dir = await mkdtemp(join(tmpdir(), 'coreslopper-measure-names-'));
      temporary.push(dir);
      await mkdir(join(dir, 'review'), { recursive: true });
      await writeFile(join(dir, 'review', 'calendar.yaml'), stringify({ version: 1, project: 'neon', title: 'Neon', release_date: '2027-01-08', proposed: false, timezone: 'Europe/Berlin', events: [post(name, 'tiktok')] }));
      await writeFile(join(dir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: Object.fromEntries([posted(`short:${name}:tiktok`)]) }));
      const before = await loadShortMeasurements(dir);
      expect(shortNote(before, name)).toBeUndefined();
      const result = await recordShortMeasurement(dir, { post: `short:${name}:tiktok`, point: '48h', numbers: { views: '1' }, note: `note of ${name}` }, NOW);
      expect(result).toMatchObject({ saved: true, note: `note of ${name}` });
      expect(shortNote(await loadShortMeasurements(dir), name)).toBe(`note of ${name}`);
    }
  });

  it('is no Short name when it could not be one: the post is refused as no post of a Short', async () => {
    const dir = await project([]);
    await expect(recordShortMeasurement(dir, { post: 'short:__proto__:tiktok', point: '48h', numbers: { views: '1' } }, NOW)).rejects.toThrow(/not the post of a Short/);
  });
});

describe('the measure event', () => {
  const youtube = 'short:Z1-works:youtube';
  const tiktok = 'short:Z1-works:tiktok';
  const yt = entry({ views: 748, viewed: 38.9, average_viewed: 26.5 });
  const items = async (dir: string) => (await loadStatus(dir)).items;

  it('is done by the single platform the Short was posted to', async () => {
    const dir = await project([tiktok]);
    await recordShortMeasurement(dir, { post: tiktok, point: '7d', numbers: { views: '1' } }, NOW);
    expect((await items(dir))['measure:Z1-works:7d']).toMatchObject({ done: true, by: 'user' });
  });

  it('waits while a posted platform lacks the point, and ignores a platform that is not posted', async () => {
    const dir = await project([youtube, tiktok], { measurements: { version: 1, measurements: { [youtube]: { '7d': yt } } } });
    await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '1' } }, NOW);
    expect((await items(dir))['measure:Z1-works:48h']).toBeUndefined();
    await recordShortMeasurement(dir, { post: tiktok, point: '7d', numbers: { views: '1' } }, NOW);
    expect((await items(dir))['measure:Z1-works:7d']?.done).toBe(true);
  });

  it('does not count a post on X, and leaves a measure event that is not in the calendar', async () => {
    const dir = await project([tiktok, 'short:Z1-works:x']);
    expect(await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '1' } }, NOW)).toMatchObject({ saved: true, measureDone: { id: 'measure:Z1-works:48h' } });
    const without = await project([tiktok], { withoutMeasureEvents: true });
    const result = await recordShortMeasurement(without, { post: tiktok, point: '48h', numbers: { views: '1' } }, NOW);
    expect(result.saved && result.measureDone).toBeUndefined();
    expect(Object.keys(await items(without)).filter((id) => id.startsWith('measure:'))).toEqual([]);
  });

  it('keeps the done mark it already has and the time of it', async () => {
    const dir = await project([tiktok]);
    await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '1' } }, new Date('2027-01-10T12:00:00Z'));
    const again = await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: '2' } }, new Date('2027-01-11T12:00:00Z'));
    expect(again.saved && again.measureDone).toBeUndefined();
    expect((await items(dir))['measure:Z1-works:48h']?.at).toBe('2027-01-10T12:00:00.000Z');
  });

  it('writes nothing to the status when the save is refused', async () => {
    const dir = await project([tiktok]);
    await recordShortMeasurement(dir, { post: tiktok, point: '48h', numbers: { views: 'x' } }, NOW);
    expect((await items(dir))['measure:Z1-works:48h']).toBeUndefined();
  });
});

describe('the saved file', () => {
  const file1 = (id: string, numbers: Record<string, number>) => ({ version: 1, measurements: { [id]: { '48h': entry(numbers) } } });

  it('reads a file of ST-138 without notes', () => {
    expect(ShortMeasurementsSchema.parse(file1('short:Z1-works:youtube', { views: 1, viewed: 5, average_viewed: 5 })).notes).toEqual({});
  });

  it('holds each platform’s own fields and no other', () => {
    const ok = (id: string, numbers: Record<string, number>) => ShortMeasurementsSchema.safeParse(file1(id, numbers)).success;
    expect(ok('short:Z1-works:tiktok', { views: 1, average_watch_time: 600, watched_full: 100, steepest_drop: 3 })).toBe(true);
    expect(ok('short:Z1-works:tiktok', { views: 1, watched_full: 101 })).toBe(false);
    expect(ok('short:Z1-works:tiktok', { views: 1, skip_rate: 5 })).toBe(false);
    expect(ok('short:Z1-works:instagram', { views: 1, average_watch_time: 601 })).toBe(false);
    expect(ok('short:Z1-works:instagram', { views: 1, skip_rate: 100 })).toBe(true);
    expect(ok('short:Z1-works:instagram', { views: 1, steepest_drop: 3 })).toBe(false);
    expect(ok('short:Z1-works:youtube', { views: 1, skip_rate: 5 })).toBe(false);
    expect(ok('short:Z1-works:x', { views: 1 })).toBe(false);
  });

  it('holds only keys of the post of a Short on YouTube, TikTok or Instagram, and only names a Short can have', () => {
    const entryOf = (id: string) => ({ version: 1, measurements: { [id]: { '48h': entry({ views: 1 }) } } });
    expect(ShortMeasurementsSchema.safeParse(entryOf('short:Z1-works:tiktok')).success).toBe(true);
    for (const id of ['short:Z1-works:x', 'short::tiktok', 'short:a b:tiktok', 'measure:Z1-works:48h', 'Z1-works']) expect(ShortMeasurementsSchema.safeParse(entryOf(id)).success, id).toBe(false);
    expect(ShortMeasurementsSchema.safeParse({ version: 1, measurements: {}, notes: { 'a b': 'x' } }).success).toBe(false);
  });

  it('holds no note over 500 characters or an empty one', () => {
    const withNote = (note: string) => ShortMeasurementsSchema.safeParse({ version: 1, measurements: {}, notes: { 'Z1-works': note } }).success;
    expect(withNote('x'.repeat(500))).toBe(true);
    expect(withNote('x'.repeat(501))).toBe(false);
    expect(withNote('')).toBe(false);
  });
});
