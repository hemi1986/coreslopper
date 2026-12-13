// Dismissing a board question (CMD-DismissBoardQuestion, ST-164): the board's route
// POST /api/agent/(projects|series)/<slug>/questions/<key>/dismiss marks the question dismissed in its file, moves a
// file the board cannot read to review/questions/unreadable/, or refuses with nothing written (EVT-BoardAnswerRefused).
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { BoardQuestionSchema, dismissBoardQuestion } from '@coreslopper/core';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');
const ASKED = '2026-12-13T09:58:00.000Z';
const ANSWERED = '2026-12-13T09:59:00.000Z';

/** The surface of "s012-still": a candidate picker over a, b and c, and the action "use". */
function stillSurface(): unknown[] {
  return [
    {
      version: '1.0',
      createSurface: {
        surfaceId: 's012-still',
        catalogId: SURFACE_CATALOG_ID,
        components: [
          { id: 'root', component: 'Column', children: ['picker', 'use'] },
          {
            id: 'picker',
            component: 'CandidatePicker',
            candidates: ['a', 'b', 'c'].map((still) => ({ id: still, label: `Still ${still}`, file: `assets/shots/s012/${still}.png` })),
            value: { '@path': '/candidate' },
          },
          { id: 'use', component: 'Button', child: 'use-label', action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } } },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '' },
      },
    },
  ];
}

/** A workspace with "demo-song", the stills of shot 12, and the question "s012-still" open, answered with "use", or dismissed. */
function demoSong(status: 'open' | 'answered' | 'dismissed' = 'open'): { root: string; dir: string; file: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-dismiss-'));
  temporary.push(root);
  const dir = join(root, 'projects', 'demo-song');
  mkdirSync(join(dir, 'assets', 'shots', 's012'), { recursive: true });
  mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
  writeFileSync(join(dir, 'project.yaml'), 'slug: demo-song\n');
  for (const still of ['a', 'b', 'c']) writeFileSync(join(dir, 'assets', 'shots', 's012', `${still}.png`), still);
  const file = join(dir, 'review', 'questions', 's012-still.json');
  writeFileSync(
    file,
    JSON.stringify({
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: stillSurface(),
      asked_at: ASKED,
      asked_by: 'terminal',
      status,
      ...(status === 'answered' ? { answer: { action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } }, answered_at: ANSWERED } : {}),
      ...(status === 'dismissed' ? { dismissed_at: ANSWERED } : {}),
    }),
  );
  return { root, dir, file };
}

/**
 * POST from the board's own page: a loopback host, its origin and a JSON body (raw text when a string) – by default
 * the askedAt of the question the card shows.
 */
async function post(root: string, url: string, payload: unknown = { askedAt: ASKED }, headers: Record<string, string> = {}) {
  const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined });
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const req = Object.assign(Readable.from([Buffer.from(text)]), {
    method: 'POST',
    url,
    headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', 'content-type': 'application/json', ...headers },
  });
  return new Promise<{ status: number; body: any }>((done) => {
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      setHeader() {},
      writeHead(status: number) { this.statusCode = status; return this; },
      write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.from(chunk));
        const text = Buffer.concat(chunks).toString('utf8');
        // The board's 404 for an address no route takes is plain text.
        let body: unknown = text;
        try { body = JSON.parse(text); } catch { /* plain text */ }
        done({ status: this.statusCode, body });
      },
    };
    void handler(req as never, res as never);
  });
}

const DISMISS = '/api/agent/projects/demo-song/questions/s012-still/dismiss';
const stored = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

describe('dismissing a board question (CMD-DismissBoardQuestion)', () => {
  it('ST-164: An answered question cannot be dismissed', async () => {
    const { root, file } = demoSong('answered');
    const before = readFileSync(file, 'utf8');
    const { status, body } = await post(root, DISMISS);
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This question was already answered.', reason: 'answered', names: [] });
    expect(stored(file)).toMatchObject({ status: 'answered', answer: { action: 'use' } });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('dismissing a board question: what is written, refusals and the guard', () => {
  it('dismisses an open question with dismissed_at and keeps everything else of it', async () => {
    const { root, file } = demoSong();
    const before = stored(file);
    const { status, body } = await post(root, DISMISS);
    expect(status).toBe(200);
    expect(body).toEqual({ key: 's012-still', status: 'dismissed', dismissedAt: NOW.toISOString() });
    expect(stored(file)).toEqual({ ...before, status: 'dismissed', dismissed_at: NOW.toISOString() });
    expect(BoardQuestionSchema.safeParse(stored(file)).success).toBe(true);
  });

  it('refuses a dismissed question, and a question that does not exist with 404, writing nothing', async () => {
    const dismissed = demoSong('dismissed');
    const before = readFileSync(dismissed.file, 'utf8');
    expect(await post(dismissed.root, DISMISS)).toEqual({ status: 400, body: { error: 'This question was dismissed.', reason: 'dismissed', names: [] } });
    expect(readFileSync(dismissed.file, 'utf8')).toBe(before);
    const { root, dir } = demoSong();
    expect(await post(root, '/api/agent/projects/demo-song/questions/s013-still/dismiss')).toEqual({
      status: 404,
      body: { error: 'No question "s013-still" in this project.', reason: 'no-question', names: ['s013-still'] },
    });
    expect((await post(root, '/api/agent/projects/demo-song/questions/Not%20a%20key/dismiss')).status).toBe(404);
    expect((await post(root, '/api/agent/projects/demo-song/questions/..%2F..%2Fproject/dismiss')).status).toBe(404);
    expect(existsSync(join(dir, 'review', 'questions', 'unreadable'))).toBe(false);
  });

  it('refuses a dismissal the board page did not send', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    expect((await post(root, DISMISS, undefined, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(root, DISMISS, undefined, { 'content-type': 'text/plain' })).status).toBe(403);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('dismisses a question whose surface is no longer valid in its file: it can still hold a status', async () => {
    const { root, dir, file } = demoSong();
    rmSync(join(dir, 'assets', 'shots', 's012', 'c.png'));
    expect((await post(root, DISMISS)).body).toEqual({ key: 's012-still', status: 'dismissed', dismissedAt: NOW.toISOString() });
    expect(stored(file).status).toBe('dismissed');
  });

  it('moves aside every file the board cannot read – not a question, another key, a folder – and replaces an earlier one', async () => {
    const { root, dir } = demoSong();
    const questions = join(dir, 'review', 'questions');
    writeFileSync(join(questions, 'broken.json'), JSON.stringify({ key: 'broken', status: 'open' }));
    writeFileSync(join(questions, 'other.json'), JSON.stringify({ ...stored(join(questions, 's012-still.json')), key: 's012-still' }));
    mkdirSync(join(questions, 'folder.json'));
    mkdirSync(join(questions, 'unreadable'));
    writeFileSync(join(questions, 'unreadable', 'broken.json'), 'the earlier one');
    for (const key of ['broken', 'other', 'folder']) {
      // A card that cannot be shown sends no askedAt.
      const { status, body } = await post(root, `/api/agent/projects/demo-song/questions/${key}/dismiss`, {});
      expect(status).toBe(200);
      expect(body).toEqual({ key, status: 'moved', movedTo: `review/questions/unreadable/${key}.json` });
      expect(existsSync(join(questions, `${key}.json`))).toBe(false);
      expect(existsSync(join(questions, 'unreadable', `${key}.json`))).toBe(true);
    }
    expect(JSON.parse(readFileSync(join(questions, 'unreadable', 'broken.json'), 'utf8'))).toEqual({ key: 'broken', status: 'open' });
    // The open question of its own file stays as it was.
    expect(stored(join(questions, 's012-still.json')).status).toBe('open');
  });

  it('dismisses a series question', async () => {
    const { root, file } = demoSong();
    const series = join(root, 'projects', 'night-shift');
    mkdirSync(join(series, 'review', 'questions'), { recursive: true });
    mkdirSync(join(series, 'assets', 'shots', 's012'), { recursive: true });
    for (const still of ['a', 'b', 'c']) writeFileSync(join(series, 'assets', 'shots', 's012', `${still}.png`), still);
    writeFileSync(join(series, 'series.yaml'), 'slug: night-shift\n');
    const seriesFile = join(series, 'review', 'questions', 's012-still.json');
    writeFileSync(seriesFile, readFileSync(file, 'utf8'));
    expect((await post(root, '/api/agent/series/night-shift/questions/s012-still/dismiss')).status).toBe(200);
    expect(stored(seriesFile).status).toBe('dismissed');
    expect(stored(file).status).toBe('open');
    expect((await post(root, '/api/agent/series/night-shift/questions/nope/dismiss')).body).toEqual({ error: 'No question "nope" in this series.', reason: 'no-question', names: ['nope'] });
  });
});

describe('dismissing a board question: the question the card shows', () => {
  it('refuses a dismissal of a question the agent asked again since the card was drawn, with 409', async () => {
    const { root, file } = demoSong();
    // ask replaced the surface: asked now, under the same key.
    writeFileSync(file, JSON.stringify({ ...stored(file), asked_at: '2026-12-13T09:59:30.000Z' }));
    const before = readFileSync(file, 'utf8');
    expect(await post(root, DISMISS)).toEqual({
      status: 409,
      body: { error: 'The question changed since it was shown. Refresh and answer again.', reason: 'changed', names: [] },
    });
    // A card that could not show the question sends no askedAt: a readable question is not dismissed that way.
    expect((await post(root, DISMISS, {})).status).toBe(409);
    expect(readFileSync(file, 'utf8')).toBe(before);
    // The page that drew the new question dismisses it.
    expect((await post(root, DISMISS, { askedAt: '2026-12-13T09:59:30.000Z' })).status).toBe(200);
  });

  it('refuses a body that is not a dismissal with 400, and writes nothing', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    for (const payload of ['{"askedAt": ', 'null', '[]', '"x"', { askedAt: 7 }]) {
      const { status, body } = await post(root, DISMISS, payload);
      expect(status).toBe(400);
      expect(typeof body.error).toBe('string');
    }
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('dismissing a board question: the move aside never goes through a link', () => {
  /** "demo-song" with the broken question file "k.json", and a folder beside the project the board must not touch. */
  function broken(): { root: string; questions: string; outside: string } {
    const { root, dir } = demoSong();
    const questions = join(dir, 'review', 'questions');
    writeFileSync(join(questions, 'k.json'), 'not json');
    const outside = join(root, 'outside');
    mkdirSync(join(outside, 'k.json'), { recursive: true });
    writeFileSync(join(outside, 'k.json', 'data'), 'keep me');
    return { root, questions, outside };
  }
  const K = '/api/agent/projects/demo-song/questions/k/dismiss';

  it('refuses a review/questions/unreadable that is a link, moving and deleting nothing', async () => {
    const { root, questions, outside } = broken();
    symlinkSync(outside, join(questions, 'unreadable'));
    const { status, body } = await post(root, K, {});
    expect(status).toBe(400);
    expect(body.error).toBe('review/questions/unreadable is not a folder but a link; move it away to dismiss this question.');
    expect(readFileSync(join(outside, 'k.json', 'data'), 'utf8')).toBe('keep me');
    expect(readFileSync(join(questions, 'k.json'), 'utf8')).toBe('not json');
  });

  it('refuses a review/questions/unreadable that is a file with 400, naming no absolute path', async () => {
    const { root, questions } = broken();
    writeFileSync(join(questions, 'unreadable'), 'a file');
    const { status, body } = await post(root, K, {});
    expect(status).toBe(400);
    expect(body.error).toBe('review/questions/unreadable is not a folder; move it away to dismiss this question.');
    expect(body.error).not.toContain(root);
    expect(readFileSync(join(questions, 'k.json'), 'utf8')).toBe('not json');
  });

  it('replaces an earlier moved copy that is a folder, and one that is a link only as the link', async () => {
    const { root, questions, outside } = broken();
    // The first dismissal of "k" moved a folder of that name aside.
    rmSync(join(questions, 'k.json'));
    mkdirSync(join(questions, 'k.json'));
    writeFileSync(join(questions, 'k.json', 'old'), 'old');
    expect((await post(root, K, {})).body).toEqual({ key: 'k', status: 'moved', movedTo: 'review/questions/unreadable/k.json' });
    writeFileSync(join(questions, 'k.json'), 'not json again');
    expect((await post(root, K, {})).status).toBe(200);
    expect(readFileSync(join(questions, 'unreadable', 'k.json'), 'utf8')).toBe('not json again');
    // An earlier copy that is a link to a folder outside: the link goes, its folder stays.
    rmSync(join(questions, 'unreadable', 'k.json'));
    symlinkSync(join(outside, 'k.json'), join(questions, 'unreadable', 'k.json'));
    writeFileSync(join(questions, 'k.json'), 'third');
    expect((await post(root, K, {})).status).toBe(200);
    expect(lstatSync(join(questions, 'unreadable', 'k.json')).isFile()).toBe(true);
    expect(readFileSync(join(outside, 'k.json', 'data'), 'utf8')).toBe('keep me');
  });
});

describe('the dismissal rule (dismissBoardQuestion)', () => {
  const question = (status: 'open' | 'answered' | 'dismissed') =>
    BoardQuestionSchema.parse({
      key: 'q',
      title: 'Which voice?',
      surface: stillSurface(),
      asked_at: ASKED,
      asked_by: 'board',
      status,
      ...(status === 'answered' ? { answer: { action: 'use', context: {} }, answered_at: ANSWERED } : {}),
      ...(status === 'dismissed' ? { dismissed_at: ANSWERED } : {}),
    });

  it('dismisses only an open question, with when', () => {
    expect(dismissBoardQuestion(question('open'), ASKED, NOW)).toEqual({
      question: { ...question('open'), status: 'dismissed', dismissed_at: NOW.toISOString() },
      dismissedAt: NOW.toISOString(),
    });
    expect(() => dismissBoardQuestion(question('answered'), ASKED, NOW)).toThrow('This question was already answered.');
    expect(() => dismissBoardQuestion(question('dismissed'), ASKED, NOW)).toThrow('This question was dismissed.');
    expect(() => dismissBoardQuestion(question('open'), '2026-12-13T09:59:30.000Z', NOW)).toThrow('The question changed since it was shown. Refresh and answer again.');
    expect(() => dismissBoardQuestion(question('open'), undefined, NOW)).toThrow('The question changed since it was shown. Refresh and answer again.');
  });
});
