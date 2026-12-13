// Answering a board question (CMD-AnswerBoardQuestion, ST-163): the board's route
// POST /api/agent/(projects|series)/<slug>/questions/<key>/answer writes the answer into the question's file, or refuses
// it with nothing written (EVT-BoardAnswerRefused).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { BoardQuestionSchema, answerBoardQuestion } from '@coreslopper/core';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');
const ASKED = '2026-12-13T09:58:00.000Z';
const ANSWERED = '2026-12-13T09:59:00.000Z';

/** The surface of "s012-still": a required candidate picker "Still" over a, b and c, and the action "use". */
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
          {
            id: 'use',
            component: 'Button',
            child: 'use-label',
            '@checks': [{ condition: { '@call': 'required', args: { value: { '@path': '/candidate' } } }, message: 'Still' }],
            action: { event: { name: 'use', context: { candidate: { '@path': '/candidate' } } } },
          },
          { id: 'use-label', component: 'Text', text: 'Use this still' },
        ],
        dataModel: { candidate: '' },
      },
    },
  ];
}

/** A workspace with "demo-song", the stills of shot 12, and the question "s012-still" open or answered with "b". */
function demoSong(status: 'open' | 'answered' | 'dismissed' = 'open'): { root: string; file: string } {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-answer-'));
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
  return { root, file };
}

/** POST from the board's own page: a loopback host, its origin and a JSON body (raw text when a string). */
async function post(root: string, url: string, payload: unknown, headers: Record<string, string> = {}) {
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
        done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      },
    };
    void handler(req as never, res as never);
  });
}

const ANSWER = '/api/agent/projects/demo-song/questions/s012-still/answer';
const stored = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

describe('answering a board question (CMD-AnswerBoardQuestion)', () => {
  it('ST-163: A second answer is refused', async () => {
    const { root, file } = demoSong('answered');
    const before = readFileSync(file, 'utf8');
    const { status, body } = await post(root, ANSWER, { action: 'use', data: { candidate: 'c' }, askedAt: ASKED });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This question was already answered.', reason: 'answered', names: [] });
    expect(stored(file).answer).toEqual({ action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('answering a board question: the answer is checked against the surface (CMD-AnswerBoardQuestion)', () => {
  it('ST-163: An answer without a required choice is refused', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    for (const data of [{}, { candidate: '' }, { candidate: null }]) {
      const { status, body } = await post(root, ANSWER, { action: 'use', data, askedAt: ASKED });
      expect(status).toBe(400);
      expect(body).toEqual({ error: 'Still is required.', reason: 'required', names: ['Still'] });
    }
    expect(stored(file).status).toBe('open');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('ST-163: An action the surface does not offer is refused', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    const { status, body } = await post(root, ANSWER, { action: 'delete', data: { candidate: 'b' }, askedAt: ASKED });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This question has no action "delete".', reason: 'no-action', names: ['delete'] });
    expect(stored(file).status).toBe('open');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('answering a board question: refusals and the guard', () => {
  it('refuses a dismissed question, and a question that does not exist with 404', async () => {
    const dismissed = demoSong('dismissed');
    expect(await post(dismissed.root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED })).toEqual({ status: 400, body: { error: 'This question was dismissed.', reason: 'dismissed', names: [] } });
    expect(stored(dismissed.file).status).toBe('dismissed');
    const { root } = demoSong();
    expect(await post(root, '/api/agent/projects/demo-song/questions/s013-still/answer', { action: 'use', data: { candidate: 'b' }, askedAt: ASKED })).toEqual({
      status: 404,
      body: { error: 'No question "s013-still" in this project.', reason: 'no-question', names: ['s013-still'] },
    });
    expect((await post(root, '/api/agent/projects/demo-song/questions/Not%20a%20key/answer', { action: 'use', data: {}, askedAt: ASKED })).status).toBe(404);
  });

  it('refuses a body that is not JSON or not an answer with 400, and writes nothing', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    const deep = `{"action":"use","askedAt":"${ASKED}","data":{"a":${'['.repeat(20_000)}${']'.repeat(20_000)}}}`;
    for (const payload of ['{"action": "use", ', 'null', '[]', { action: 'use' }, { action: 'use', data: ['b'], askedAt: ASKED }, { action: 7, data: {}, askedAt: ASKED }, { action: 'use', data: { candidate: 'b' } }, deep]) {
      const { status, body } = await post(root, ANSWER, payload);
      expect(status).toBe(400);
      expect(typeof body.error).toBe('string');
    }
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses an answer to a question the agent asked again since the page drew it, with 409', async () => {
    const { root, file } = demoSong();
    // ask replaced the surface: new candidates, asked now.
    const replaced = { ...stored(file), asked_at: '2026-12-13T09:59:30.000Z' };
    writeFileSync(file, JSON.stringify(replaced));
    const before = readFileSync(file, 'utf8');
    const { status, body } = await post(root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    expect(status).toBe(409);
    expect(body).toEqual({ error: 'The question changed since it was shown. Refresh and answer again.', reason: 'changed', names: [] });
    expect(readFileSync(file, 'utf8')).toBe(before);
    // The page that drew the new question answers it.
    expect((await post(root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: replaced.asked_at })).status).toBe(200);
  });

  it('refuses an answer the board page did not send', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    expect((await post(root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED }, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await post(root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED }, { 'content-type': 'text/plain' })).status).toBe(403);
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('refuses an answer to a question whose surface is no longer valid, naming why', async () => {
    const { root, file } = demoSong();
    rmSync(join(root, 'projects', 'demo-song', 'assets', 'shots', 's012', 'c.png'));
    const { status, body } = await post(root, ANSWER, { action: 'use', data: { candidate: 'b' }, askedAt: ASKED });
    expect(status).toBe(400);
    expect(body.error).toMatch(/^review\/questions\/s012-still\.json: its surface is no longer valid: .*"assets\/shots\/s012\/c\.png" does not exist\.$/);
    expect(stored(file).status).toBe('open');
  });

  it('answers a series question, keeps a literal of the context and the data as sent, and answers the page', async () => {
    const { root } = demoSong();
    const series = join(root, 'projects', 'night-shift');
    mkdirSync(join(series, 'review'), { recursive: true });
    writeFileSync(join(series, 'series.yaml'), 'slug: night-shift\n');
    const { file } = demoSong();
    const surface = stillSurface() as { createSurface: { components: Record<string, any>[] } }[];
    surface[0]!.createSurface.components[2]!.action.event.context.shot = 's012';
    const question = { ...stored(file), surface };
    // The series has the stills too: a series canon serves its own assets.
    mkdirSync(join(series, 'assets', 'shots', 's012'), { recursive: true });
    for (const still of ['a', 'b', 'c']) writeFileSync(join(series, 'assets', 'shots', 's012', `${still}.png`), still);
    mkdirSync(join(series, 'review', 'questions'), { recursive: true });
    const seriesFile = join(series, 'review', 'questions', 's012-still.json');
    writeFileSync(seriesFile, JSON.stringify(question));
    const { status, body } = await post(root, '/api/agent/series/night-shift/questions/s012-still/answer', { action: 'use', data: { candidate: 'a', extra: 1 }, askedAt: ASKED });
    expect(status).toBe(200);
    expect(body).toEqual({ key: 's012-still', status: 'answered', action: 'use', context: { candidate: 'a', shot: 's012' }, answeredAt: NOW.toISOString() });
    expect(stored(seriesFile).answer).toEqual({ action: 'use', context: { candidate: 'a', shot: 's012' }, data: { candidate: 'a', extra: 1 } });
    expect((await post(root, '/api/agent/series/night-shift/questions/nope/answer', { action: 'use', data: {}, askedAt: ASKED })).body).toEqual({ error: 'No question "nope" in this series.', reason: 'no-question', names: ['nope'] });
  });
});

describe('the answer rule (answerBoardQuestion)', () => {
  const question = (components: unknown[]) =>
    BoardQuestionSchema.parse({
      key: 'q',
      title: 'Which voice?',
      surface: [{ version: '1.0', createSurface: { surfaceId: 'q', catalogId: SURFACE_CATALOG_ID, components, dataModel: {} } }],
      asked_at: ASKED,
      asked_by: 'board',
      status: 'open',
    });
  const required = (path: string) => ({ condition: { '@call': 'required', args: { value: { '@path': path } } } });
  const go = { id: 'go', component: 'Button', child: 'go-label', '@checks': [required('/voice')], action: { event: { name: 'go', context: { voice: { '@path': '/voice' }, picked: { '@call': 'required', args: { value: { '@path': '/voice' } } } } } } };
  const components = [
    { id: 'root', component: 'Column', children: ['voice', 'note', 'go'] },
    { id: 'voice', component: 'ChoicePicker', label: 'Voice', options: [{ label: 'A', value: 'a' }], value: { '@path': '/voice' } },
    { id: 'note', component: 'TextField', label: 'Note', value: { '@path': '/note' }, '@checks': [required('/note')] },
    go,
    { id: 'go-label', component: 'Text', text: 'Go' },
  ];

  it('names every input whose required check fails, as the page does: by its label, or by the input bound to the checked value', () => {
    expect(() => answerBoardQuestion(question(components), { action: 'go', data: {}, askedAt: ASKED }, NOW)).toThrow('Note is required. Voice is required.');
    expect(() => answerBoardQuestion(question(components), { action: 'go', data: { voice: ['a'] }, askedAt: ASKED }, NOW)).toThrow(/^Note is required\.$/);
  });

  it('resolves the context at the click, a function call too, and offers only the actions of Buttons the surface shows', () => {
    const answered = answerBoardQuestion(question(components), { action: 'go', data: { voice: ['a'], note: 'soft' }, askedAt: ASKED }, NOW);
    const answer = { action: 'go', context: { voice: ['a'], picked: true }, data: { voice: ['a'], note: 'soft' } };
    expect(answered).toEqual({ question: expect.objectContaining({ status: 'answered', answer, answered_at: NOW.toISOString() }), answer, answeredAt: NOW.toISOString() });
    // A Button no component shows is no action of the surface.
    const hidden = [...components, { ...go, id: 'hidden', action: { event: { name: 'hidden' } } }];
    expect(() => answerBoardQuestion(question(hidden), { action: 'hidden', data: { voice: ['a'], note: 'soft' }, askedAt: ASKED }, NOW)).toThrow('This question has no action "hidden".');
  });
});
