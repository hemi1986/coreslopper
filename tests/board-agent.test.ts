// What waits for the user (RM-WaitingForUser, ST-162): the agent panel's part "Waiting for you" and the Agent chip's
// count, read by packages/cli/src/board-agent.ts and served by the board's routes /api/agent….
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { SURFACE_CATALOG_ID } from '@coreslopper/core/surface';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { waitingPanel, waitingSummary } from '../packages/cli/src/board-agent.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const NOW = new Date('2026-12-13T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-agent-'));
  temporary.push(root);
  return root;
}

/** A project with the three stills of shot 12; `series` makes it a series canon instead. */
function project(root: string, slug: string, series = false): string {
  const dir = join(root, 'projects', slug);
  mkdirSync(join(dir, 'assets', 'shots', 's012'), { recursive: true });
  writeFileSync(join(dir, series ? 'series.yaml' : 'project.yaml'), `slug: ${slug}\n`);
  for (const still of ['a', 'b', 'c']) writeFileSync(join(dir, 'assets', 'shots', 's012', `${still}.png`), still);
  return dir;
}

/** A surface with a candidate picker over the three stills and the action "Use this still", disabled until one is chosen. */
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

interface Asked {
  key: string;
  title?: string;
  minutes?: number;
  status?: 'open' | 'answered' | 'dismissed';
  by?: 'terminal' | 'board';
  surface?: unknown[];
}

/** Write a board question as ask and the board leave it. */
function question(dir: string, asked: Asked): void {
  const folder = join(dir, 'review', 'questions');
  mkdirSync(folder, { recursive: true });
  const status = asked.status ?? 'open';
  writeFileSync(
    join(folder, `${asked.key}.json`),
    JSON.stringify({
      key: asked.key,
      title: asked.title ?? 'Shot 12: which still?',
      surface: asked.surface ?? stillSurface(),
      asked_at: minutesAgo(asked.minutes ?? 2),
      asked_by: asked.by ?? 'terminal',
      status,
      ...(status === 'answered' ? { answer: { action: 'use', context: { candidate: 'b' } }, answered_at: minutesAgo(1) } : {}),
      ...(status === 'dismissed' ? { dismissed_at: minutesAgo(1) } : {}),
    }),
  );
}

async function request(root: string, url: string) {
  const handler = boardHandler({ root, refresh: async () => undefined, agent: { claudeBin: () => undefined } });
  const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host: '127.0.0.1:4848' } });
  return new Promise<{ status: number; body: any }>((done) => {
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      headers: {} as Record<string, unknown>,
      setHeader(name: string, value: unknown) { this.headers[name.toLowerCase()] = value; },
      writeHead(status: number, head: Record<string, unknown> = {}) { this.statusCode = status; Object.assign(this.headers, head); return this; },
      write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
      end(chunk?: Buffer | string) {
        if (chunk) chunks.push(Buffer.from(chunk));
        done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      },
      on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
    };
    void handler(req as never, res as never);
  });
}

describe('the agent panel: waiting for you (RM-WaitingForUser)', () => {
  it('shows an open question with its title, when and by whom it was asked, and its surface', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 's012-still', minutes: 2 });
    const { status, body } = await request(root, '/api/agent/projects/demo-song');
    expect(status).toBe(200);
    // The panel also carries what a session offers (ST-168); this test is about what waits.
    expect(body).toMatchObject({
      scope: 'project',
      slug: 'demo-song',
      questions: [{ key: 's012-still', title: 'Shot 12: which still?', askedAt: minutesAgo(2), askedBy: 'terminal', surface: stillSurface() }],
    });
  });

  it('shows no answered or dismissed question, and nothing in a project without questions', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    project(root, 'demo-meme');
    question(dir, { key: 's012-still', status: 'answered' });
    question(dir, { key: 's013-still', status: 'dismissed' });
    expect((await request(root, '/api/agent/projects/demo-song')).body.questions).toEqual([]);
    expect((await request(root, '/api/agent/projects/demo-meme')).body.questions).toEqual([]);
    expect((await request(root, '/api/agent')).body).toMatchObject({ total: 0, owners: [] });
  });

  it('orders the open questions oldest first', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 'b-newer', minutes: 1 });
    question(dir, { key: 'a-older', minutes: 9 });
    question(dir, { key: 'c-oldest', minutes: 20, by: 'board' });
    const panel = await waitingPanel(dir, 'project');
    expect(panel.questions.map((entry) => entry.key)).toEqual(['c-oldest', 'a-older', 'b-newer']);
    expect(panel.questions[0]).toMatchObject({ askedBy: 'board' });
  });

  it('names a question file that is not valid JSON, or no board question, as a question that cannot be shown', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
    writeFileSync(join(dir, 'review', 'questions', 's013-still.json'), '{ "key": "s013-still", ');
    writeFileSync(join(dir, 'review', 'questions', 's014-still.json'), JSON.stringify({ key: 's014-still' }));
    question(dir, { key: 'other' });
    renameSync(join(dir, 'review', 'questions', 'other.json'), join(dir, 'review', 'questions', 's015-still.json'));
    // An atomic write's temp file and a file that is no key are not questions.
    writeFileSync(join(dir, 'review', 'questions', 's016.json.tmp-1-2'), '{');
    writeFileSync(join(dir, 'review', 'questions', 'Notes.json'), '{');
    const { body } = await request(root, '/api/agent/projects/demo-song');
    expect(body.questions.map((entry: { key: string }) => entry.key)).toEqual(['s013-still', 's014-still', 's015-still']);
    expect(body.questions[0].unreadable).toMatch(/^review\/questions\/s013-still\.json is not valid JSON: /);
    expect(body.questions[1].unreadable).toMatch(/^review\/questions\/s014-still\.json is not a board question: /);
    expect(body.questions[2].unreadable).toBe('review/questions/s015-still.json holds the key "other", not "s015-still".');
    expect(body.questions[0]).not.toHaveProperty('surface');
    // What cannot be shown still waits for the user to dismiss it.
    expect((await request(root, '/api/agent')).body).toMatchObject({ total: 3, owners: [{ scope: 'project', slug: 'demo-song', count: 3 }] });
  });

  it('names a question whose surface is no longer valid: a still it shows was removed', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 's012-still' });
    unlinkSync(join(dir, 'assets', 'shots', 's012', 'b.png'));
    const panel = await waitingPanel(dir, 'project');
    expect(panel.questions).toEqual([
      {
        key: 's012-still',
        unreadable: 'review/questions/s012-still.json: its surface is no longer valid: /0/createSurface/components/1/candidates/1/file: "assets/shots/s012/b.png" does not exist.',
      },
    ]);
  });

  it('counts every fault of a surface that is no longer valid, also past the hundred validateSurface lists', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const texts = Array.from({ length: 120 }, (_, index) => ({ id: `t${index}`, component: 'Text', text: 'x', extra: 1 }));
    const surface = stillSurface() as { createSurface: { components: Record<string, unknown>[] } }[];
    const components = surface[0]!.createSurface.components;
    (components[0]!.children as string[]).push(...texts.map((text) => text.id));
    components.push(...texts);
    question(dir, { key: 'many', surface });
    const [many] = (await waitingPanel(dir, 'project')).questions;
    expect(many).toEqual({
      key: 'many',
      unreadable:
        'review/questions/many.json: its surface is no longer valid: /0/createSurface/components/4/extra: ' +
        '"extra" is not a property here in A2UI 1.0 or the surface catalog. And 119 more faults.',
    });
    // Two faults: one more.
    components.splice(6);
    (components[0]!.children as string[]).splice(4);
    question(dir, { key: 'many', surface });
    expect((await waitingPanel(dir, 'project')).questions[0]).toMatchObject({ unreadable: expect.stringMatching(/\/0\/createSurface\/components\/4\/extra: .* And 1 more fault\.$/) });
  });

  it('orders a file that cannot be read by when it was written', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 'asked', minutes: 5 });
    writeFileSync(join(dir, 'review', 'questions', 'broken.json'), '{');
    utimesSync(join(dir, 'review', 'questions', 'broken.json'), new Date(minutesAgo(10)), new Date(minutesAgo(10)));
    expect((await waitingPanel(dir, 'project')).questions.map((entry) => entry.key)).toEqual(['broken', 'asked']);
  });

  it('shows the questions of a series with the series files', async () => {
    const root = workspace();
    const dir = project(root, 'night-shift', true);
    question(dir, { key: 's012-still' });
    const { body } = await request(root, '/api/agent/series/night-shift');
    expect(body).toMatchObject({ scope: 'series', slug: 'night-shift', questions: [{ key: 's012-still', title: 'Shot 12: which still?' }] });
    expect((await request(root, '/api/agent/projects/night-shift')).status).toBe(400);
  });

  it('shows a deeply nested question file as a question that cannot be shown, and every other question still', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 's012-still', minutes: 2 });
    // 5000 levels: the file is written as text, since serialising it would overflow the stack here too.
    question(dir, { key: 'deep', minutes: 5, surface: ['NESTED'] });
    const deep = join(dir, 'review', 'questions', 'deep.json');
    writeFileSync(deep, readFileSync(deep, 'utf8').replace('"NESTED"', '['.repeat(5000) + ']'.repeat(5000)));
    const { status, body } = await request(root, '/api/agent/projects/demo-song');
    expect(status).toBe(200);
    expect(body.questions.map((entry: { key: string }) => entry.key)).toEqual(['deep', 's012-still']);
    expect(body.questions[0].unreadable).toMatch(/^review\/questions\/deep\.json: its surface is no longer valid: \/0(\/0){31}: The document nests deeper than 32 levels here\.$/);
    expect(body.questions[1]).toMatchObject({ title: 'Shot 12: which still?', surface: stillSurface() });
    expect((await request(root, '/api/agent')).body.total).toBe(2);
  });

  it('does not read a question file over 512 KB', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    question(dir, { key: 's012-still' });
    mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
    writeFileSync(join(dir, 'review', 'questions', 'huge.json'), `{"padding":"${'x'.repeat(512 * 1024)}"}`);
    const { status, body } = await request(root, '/api/agent/projects/demo-song');
    expect(status).toBe(200);
    const huge = body.questions.find((entry: { key: string }) => entry.key === 'huge');
    expect(huge.unreadable).toBe(`review/questions/huge.json has ${512 * 1024 + 14} bytes; a question file holds at most 512 KB.`);
    expect(body.questions.find((entry: { key: string }) => entry.key === 's012-still')).toHaveProperty('surface');
  });

  it('refuses a project the board does not list', async () => {
    const root = workspace();
    expect(await request(root, '/api/agent/projects/missing')).toEqual({ status: 400, body: { error: 'unknown project missing' } });
    expect((await request(root, '/api/agent/projects/Bad_Slug')).status).toBe(400);
  });
});

describe('the Agent chip: what waits in every project', () => {
  it('counts the open questions of every project and series, per project', async () => {
    const root = workspace();
    const song = project(root, 'demo-song');
    const meme = project(root, 'demo-meme');
    const series = project(root, 'night-shift', true);
    project(root, 'quiet');
    question(song, { key: 'one' });
    question(song, { key: 'two' });
    question(song, { key: 'done', status: 'answered' });
    question(meme, { key: 'three' });
    question(series, { key: 'four', status: 'dismissed' });
    expect(await waitingSummary(root)).toEqual({
      total: 3,
      owners: [
        { scope: 'project', slug: 'demo-meme', count: 1 },
        { scope: 'project', slug: 'demo-song', count: 2 },
      ],
    });
    question(series, { key: 'five' });
    expect((await request(root, '/api/agent')).body.owners).toContainEqual({ scope: 'series', slug: 'night-shift', count: 1 });
  });
});
