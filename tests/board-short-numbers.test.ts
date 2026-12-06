import { afterEach, describe, expect, it, vi } from 'vitest';

// The release must not read the channel of the repo it runs in.
vi.mock('@coreslopper/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@coreslopper/core')>()),
  loadChannel: async () => undefined,
}));
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { boardProject } from '../packages/cli/src/release-board-data.ts';
import { updateStatus } from '../packages/cli/src/release-records.ts';
import { buildRelease } from '../packages/cli/src/release.ts';
import { shortMeasurementsPath } from '../packages/cli/src/short-measurements.ts';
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
  it('belongs to every YouTube Short card, with its length and no points before the first save', async () => {
    const { dir, root } = await released();
    const board = await boardProject(dir, root);
    const cards = board.platforms.find((platform) => platform.id === 'shorts')!.posts.filter((post) => post.id.startsWith('short:'));
    expect(cards.length).toBe(3);
    for (const card of cards) expect(card.numbers).toEqual({ length: 60, points: {} });
    expect(board.platforms.find((platform) => platform.id === 'tiktok')!.posts.every((post) => post.numbers === undefined)).toBe(true);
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
});
