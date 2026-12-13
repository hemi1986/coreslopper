// Answering a board question (CMD-AnswerBoardQuestion, ST-163): the board's route
// POST /api/agent/(projects|series)/<slug>/questions/<key>/answer writes the answer into the question's file, or refuses
// it with nothing written (EVT-BoardAnswerRefused).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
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
    const { status, body } = await post(root, ANSWER, { action: 'use', data: { candidate: 'c' } });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This question was already answered.' });
    expect(stored(file).answer).toEqual({ action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});

describe('answering a board question: the answer is checked against the surface (CMD-AnswerBoardQuestion)', () => {
  it('ST-163: An answer without a required choice is refused', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    for (const data of [{}, { candidate: '' }, { candidate: null }]) {
      const { status, body } = await post(root, ANSWER, { action: 'use', data });
      expect(status).toBe(400);
      expect(body).toEqual({ error: 'Still is required.' });
    }
    expect(stored(file).status).toBe('open');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('ST-163: An action the surface does not offer is refused', async () => {
    const { root, file } = demoSong();
    const before = readFileSync(file, 'utf8');
    const { status, body } = await post(root, ANSWER, { action: 'delete', data: { candidate: 'b' } });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'This question has no action "delete".' });
    expect(stored(file).status).toBe('open');
    expect(readFileSync(file, 'utf8')).toBe(before);
  });
});
