// Dismissing a board question (CMD-DismissBoardQuestion, ST-164): the board's route
// POST /api/agent/(projects|series)/<slug>/questions/<key>/dismiss marks the question dismissed in its file, moves a
// file the board cannot read to review/questions/unreadable/, or refuses with nothing written (EVT-BoardAnswerRefused).
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** POST from the board's own page: a loopback host, its origin and a JSON body. */
async function post(root: string, url: string, headers: Record<string, string> = {}) {
  const handler = boardHandler({ root, now: () => NOW, refresh: async () => undefined });
  const req = Object.assign(Readable.from([Buffer.from('{}')]), {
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
    expect((await post(root, DISMISS, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(root, DISMISS, { 'content-type': 'text/plain' })).status).toBe(403);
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
      const { status, body } = await post(root, `/api/agent/projects/demo-song/questions/${key}/dismiss`);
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
    expect(dismissBoardQuestion(question('open'), NOW)).toEqual({
      question: { ...question('open'), status: 'dismissed', dismissed_at: NOW.toISOString() },
      dismissedAt: NOW.toISOString(),
    });
    expect(() => dismissBoardQuestion(question('answered'), NOW)).toThrow('This question was already answered.');
    expect(() => dismissBoardQuestion(question('dismissed'), NOW)).toThrow('This question was dismissed.');
  });
});
