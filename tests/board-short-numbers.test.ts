import { afterEach, describe, expect, it, vi } from 'vitest';

// The release must not read the channel of the repo it runs in.
vi.mock('@coreslopper/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@coreslopper/core')>()),
  loadChannel: async () => undefined,
}));
import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { parse, stringify } from 'yaml';
import { join } from 'node:path';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { boardProject } from '../packages/cli/src/release-board-data.ts';
import { updateStatus } from '../packages/cli/src/release-records.ts';
import { buildRelease } from '../packages/cli/src/release.ts';
import { loadShortMeasurements, shortMeasurementsPath } from '../packages/cli/src/short-measurements.ts';
import { cleanupFixtures, fakeDeps, fixture } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

const POST = 'short:Z1-intro:youtube';

/** Call the board's request handler without a socket, as the board's own page does. */
async function request(handler: ReturnType<typeof boardHandler>, method: string, url: string, body?: unknown) {
  const { Readable } = await import('node:stream');
  const headers = { host: '127.0.0.1:4848', ...(method === 'GET' ? {} : { 'content-type': 'application/json', origin: 'http://127.0.0.1:4848' }) };
  const chunk = body === undefined ? [] : [Buffer.from(typeof body === 'string' ? body : JSON.stringify(body))];
  const req = Object.assign(Readable.from(chunk), { method, url, headers });
  return new Promise<{ status: number; body: any }>((done) => {
    let text = '';
    let status = 200;
    const res = {
      setHeader() {},
      writeHead(code: number) { status = code; return res; },
      write(part: Buffer | string) { text += part.toString(); return true; },
      end(part?: Buffer | string) { text += part ? part.toString() : ''; done({ status, body: text ? JSON.parse(text) : undefined }); },
      on() { return res; }, once() { return res; }, emit() { return true; }, removeListener() { return res; },
    };
    void handler(req as never, res as never);
  });
}

async function released() {
  const dir = await fixture();
  const root = join(dir, '..', '..');
  await buildRelease({ projectDir: dir, root, deps: fakeDeps() });
  // 49.5 hours after the post, as the clock of the board.
  const board = await boardProject(dir, root);
  const at = Date.parse(board.calendar.find((event) => event.id === POST)!.at);
  const now = new Date(at + 49.5 * 3_600_000);
  const handler = boardHandler({ root, now: () => now, refresh: async () => undefined });
  const post = (body: unknown) => request(handler, 'POST', '/api/projects/neon/measurements', body);
  return { dir, root, now, handler, post };
}

const numbers = { views: '748', viewed: '38,9', average_viewed: '26,5 %' };

describe('the Numbers block of a Short on the release board', () => {
  it('belongs to every Short card on YouTube, TikTok and Instagram, with its length and no points before the first save', async () => {
    const { dir, root } = await released();
    const board = await boardProject(dir, root);
    const cards = (platform: string) => board.platforms.find((entry) => entry.id === platform)!.posts.filter((post) => post.id.startsWith('short:'));
    expect(cards('shorts').length).toBe(3);
    for (const card of cards('shorts')) expect(card.numbers).toMatchObject({ platform: 'youtube', length: 60, points: {} });
    expect(cards('tiktok').length).toBeGreaterThan(0);
    for (const card of cards('tiktok')) expect(card.numbers).toMatchObject({ platform: 'tiktok', length: 60, points: {} });
    for (const card of cards('instagram')) expect(card.numbers).toMatchObject({ platform: 'instagram', length: 60, points: {} });
    // each platform's form is built from core's one list of its fields
    const names = (platform: string) => cards(platform)[0]!.numbers!.fields.map((item) => item.field);
    expect(names('shorts')).toEqual(['views', 'viewed', 'average_viewed', 'engaged_views', 'steepest_drop']);
    expect(names('tiktok')).toEqual(['views', 'average_watch_time', 'watched_full', 'steepest_drop']);
    expect(cards('shorts')[0]!.numbers!.fields.filter((item) => item.required).map((item) => item.field)).toEqual(['views', 'viewed', 'average_viewed']);
    // a measure event is a bare task card, with no block of its own
    expect(board.platforms.flatMap((platform) => platform.posts).filter((post) => post.id.startsWith('measure:')).every((post) => post.numbers === undefined)).toBe(true);
    expect(board.platforms.find((platform) => platform.id === 'tiktok')!.posts.filter((post) => !post.id.startsWith('short:') && !post.id.startsWith('measure:')).every((post) => post.numbers === undefined)).toBe(true);
  });

  it('names an unreadable numbers file on the card instead of an empty one, and a save is refused with the same error', async () => {
    const { dir, root, post, now } = await released();
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    await writeFile(shortMeasurementsPath(dir), '{ not json');
    const card = (await boardProject(dir, root)).platforms.find((platform) => platform.id === 'shorts')!.posts.find((entry) => entry.id === POST)!;
    expect(card.numbers).toMatchObject({ length: 60, points: {}, error: expect.stringContaining('short-measurements.json') });
    const answer = await post({ post: POST, point: '48h', numbers });
    expect(answer.status).toBe(400);
    expect(answer.body.error).toContain('short-measurements.json');
  });

  it('answers a save with the saved point and shows it on the next read', async () => {
    const { dir, root, post, now } = await released();
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    const answer = await post({ post: POST, point: '48h', numbers: { ...numbers, steepest_drop: '4' } });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ saved: true, id: POST, point: '48h', measurement: { by: 'user', hours_after_post: 49, numbers: { views: 748, viewed: 38.9, average_viewed: 26.5, steepest_drop: 4 } } });
    const card = (await boardProject(dir, root)).platforms.find((platform) => platform.id === 'shorts')!.posts.find((entry) => entry.id === POST)!;
    expect(card.numbers!.points['48h']).toEqual(answer.body.measurement);
  });

  it('ST-140: Saving a measurement writes learnings/shorts.md with that Short, its hook line, frame-0 sentence, length and numbers', async () => {
    const { dir, root, post, now } = await released();
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    const upload = parse(await readFile(join(dir, 'review', 'upload.yaml'), 'utf8')) as { shorts: Record<string, unknown>[] };
    upload.shorts[0]!.hook = { line: 'l2', frame0: 'A neon sign flickers on', why_stop: 'Rain and a sentence everyone knows' };
    await writeFile(join(dir, 'review', 'upload.yaml'), stringify(upload));
    await writeFile(
      join(dir, 'renders', 'shorts', 'Z1-intro.short.json'),
      JSON.stringify({ version: 1, name: 'Z1-intro', from: 'line:l2', to: 'line:l3', start: 1, end: 15.2, duration: 14.2, fps: 30, source: { file: 'renders/9x16.mp4', sha256: 'b'.repeat(64) }, cut_at: '2026-12-01T10:00:00.000Z', loop: false }),
    );
    expect(existsSync(join(root, 'learnings', 'shorts.md'))).toBe(false);
    const answer = await post({ post: POST, point: '48h', numbers: { ...numbers, engaged_views: '512' } });
    expect(answer.status).toBe(200);
    expect(answer.body.learnings_error).toBeUndefined();
    const text = await readFile(join(root, 'learnings', 'shorts.md'), 'utf8');
    expect(text).toContain('## Neon Rain – Z1-intro');
    expect(text).toContain('- Hook line: City lights are calling');
    expect(text).toContain('- Frame 0: A neon sign flickers on');
    expect(text).toContain('- Length: 14.2 s');
    expect(text).toContain('| YouTube | 48h | 49 | 748 views (512 engaged), swiped away 61.1 %, viewed 38.9 %, average viewed 26.5 % |');
    // a refused save writes nothing new
    await rm(join(root, 'learnings'), { recursive: true });
    expect((await post({ post: POST, point: '48h', numbers: { views: 'x', viewed: '1', average_viewed: '1' } })).status).toBe(400);
    expect(existsSync(join(root, 'learnings', 'shorts.md'))).toBe(false);
  });

  it('answers a refused save with every wrong field and writes nothing', async () => {
    const { dir, post, now } = await released();
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    const answer = await post({ post: POST, point: '48h', numbers: { views: '1.2k', viewed: '138', average_viewed: '26.5' } });
    expect(answer.status).toBe(400);
    expect(answer.body.refusal.fields.map((field: { field: string }) => field.field)).toEqual(['views', 'viewed']);
    expect(await readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined)).toBeUndefined();
  });

  it('refuses a post that is not marked posted', async () => {
    const { post } = await released();
    const answer = await post({ post: POST, point: '48h', numbers });
    expect(answer).toMatchObject({ status: 400, body: { error: 'Mark the post as posted first.' } });
  });

  it('answers bad requests with 400, never a server error', async () => {
    const { post, handler } = await released();
    for (const body of ['null', '[]', '"x"', '{"post":1}', '{"post":"short:Z1-intro:youtube","point":"1d","numbers":{}}', `{"post":"${POST}","point":"48h"}`, `{"post":"${POST}","point":"48h","numbers":[]}`, `{"post":"${POST}","point":"48h","numbers":null}`, '{"post":"nothing","point":"48h","numbers":{}}', '{', `{"post":"short:Nope:youtube","point":"48h","numbers":{}}`]) {
      expect((await post(body)).status, body).toBe(400);
    }
    expect((await request(handler, 'POST', '/api/projects/nope/measurements', { post: POST, point: '48h', numbers })).status).toBe(400);
  });

  it('ST-139: A note belongs to the Short on every platform', async () => {
    const { dir, root, now } = await released();
    const tiktok = 'short:Z1-intro:tiktok';
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    await updateStatus(dir, tiktok, { done: true, by: 'user' }, now);
    const text = 'The fire frame holds, the calm frame does not';
    const answer = await request(boardHandler({ root, now: () => now, refresh: async () => undefined }), 'POST', '/api/projects/neon/measurements', { post: tiktok, point: '7d', numbers: { views: '2500' }, note: text });
    expect(answer).toMatchObject({ status: 200, body: { saved: true, id: tiktok, note: text } });
    expect((await loadShortMeasurements(dir)).notes).toEqual({ 'Z1-intro': text });
    const board = await boardProject(dir, root);
    const card = (platform: string, id: string) => board.platforms.find((entry) => entry.id === platform)!.posts.find((entry) => entry.id === id)!;
    expect(card('shorts', POST).numbers!.note).toBe(text);
    expect(card('tiktok', tiktok).numbers!.note).toBe(text);
    // another Short has no note
    expect(card('shorts', 'short:Z2-chorus:youtube').numbers!.note).toBeUndefined();
  });

  it('answers an over-long note with the refusal and the form keeps what was typed', async () => {
    const { dir, now, handler } = await released();
    await updateStatus(dir, POST, { done: true, by: 'user' }, now);
    const answer = await request(handler, 'POST', '/api/projects/neon/measurements', { post: POST, point: '48h', numbers, note: 'x'.repeat(501) });
    expect(answer).toMatchObject({ status: 400, body: { error: 'Note: at most 500 characters.', refusal: { fields: [{ field: 'note' }] } } });
    expect(await readFile(shortMeasurementsPath(dir), 'utf8').catch(() => undefined)).toBeUndefined();
  });
});
