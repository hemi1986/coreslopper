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
        done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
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
