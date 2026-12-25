// The board's index, the folder states behind it, and the picture previews (ADR 0080).
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { workspaceFolders } from '../packages/cli/src/board-folders.ts';
import { workspaceIndex } from '../packages/cli/src/board-index.ts';
import { thumbnails } from '../packages/cli/src/board-thumbs.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const temporary: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((done) => server.close(done));
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function workspace(...slugs: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-index-'));
  temporary.push(root);
  for (const slug of slugs) write(root, slug, 'project.yaml', `slug: ${slug}\n`);
  return root;
}
let tick = 0;
/** Write a file of a project with a change time no earlier write had. */
function write(root: string, slug: string, file: string, text: string): void {
  const path = join(root, 'projects', slug, file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  const at = new Date(Date.UTC(2026, 11, 1) + ++tick * 1000);
  utimesSync(path, at, at);
}
const settled = () => new Promise((done) => setTimeout(done, 60));

/** An index over `slugs` that notes which projects it built. */
function counted(root: string, slugs: string[], folders = workspaceFolders()) {
  const built: string[] = [];
  const index = workspaceIndex({ root, folders });
  const dirs = slugs.map((slug) => join(root, 'projects', slug));
  const list = (scope?: 'series') => index.all('test', dirs, async (dir) => (built.push(dir.split('/').at(-1)!), built.length), scope);
  return { built, list };
}

describe('the board index', () => {
  it('builds a project once and again only when one of its files changed', async () => {
    const root = workspace('one', 'two');
    const { built, list } = counted(root, ['one', 'two']);
    await list();
    await list();
    expect(built.sort()).toEqual(['one', 'two']);
    for (const file of ['state.json', 'storyboard.yaml', 'review/calendar.yaml', 'review/rounds/r1.json', 'assets/queue.json', 'assets/review/verdicts.jsonl', 'renders/16x9.mp4', 'renders/release/manifest.json', 'sets/bar/world-plates.json']) {
      built.length = 0;
      write(root, 'two', file, 'x');
      await list();
      await list();
      expect(built, file).toEqual(['two']);
    }
  });

  it('builds an episode again when its series changes, and a series when an episode changes', async () => {
    const root = workspace('other');
    write(root, 'drift', 'series.yaml', 'slug: drift\n');
    write(root, 'drift-01', 'project.yaml', 'slug: drift-01\nseries: "drift" # the canon\n');
    const episodes = counted(root, ['drift-01', 'other']);
    const series = counted(root, ['drift']);
    await episodes.list();
    await series.list('series');
    episodes.built.length = series.built.length = 0;
    write(root, 'drift', 'series.yaml', 'slug: drift\ntitle: New\n');
    await episodes.list();
    expect(episodes.built).toEqual(['drift-01']);
    await series.list('series');
    series.built.length = 0;
    write(root, 'other', 'state.json', '{}');
    await series.list('series');
    expect(series.built).toEqual([]);
    write(root, 'drift-01', 'state.json', '{}');
    await series.list('series');
    expect(series.built).toEqual(['drift']);
  });

  it('builds every project again after a change of the workspace config', async () => {
    const root = workspace('one', 'two');
    const { built, list } = counted(root, ['one', 'two']);
    await list();
    mkdirSync(join(root, 'config'));
    writeFileSync(join(root, 'config', 'channel.yaml'), 'name: x\n');
    await list();
    expect(built).toHaveLength(4);
  });

  it('does not keep a failed build', async () => {
    const root = workspace('one');
    const index = workspaceIndex({ root, folders: workspaceFolders() });
    const dirs = [join(root, 'projects', 'one')];
    await expect(index.all('test', dirs, async () => { throw new Error('torn'); })).rejects.toThrow('torn');
    expect(await index.all('test', dirs, async () => 'fine')).toEqual(['fine']);
  });
});

describe('the state of a folder on a slow mount', () => {
  const slowRenders = async (path: string) => path.includes('renders');

  it('answers with the last known state and reads the folder again in the background', async () => {
    const root = workspace('one');
    write(root, 'one', 'renders/a.mp4', 'x');
    let time = 1000;
    const folders = workspaceFolders({ isSlow: slowRenders, clock: () => time });
    const dir = join(root, 'projects', 'one');
    const names = async () => (await folders.read(dir, 'renders')).entries!.map((entry) => entry.name);
    expect(await names()).toEqual(['a.mp4']);
    write(root, 'one', 'renders/b.mp4', 'x');
    expect(await names()).toEqual(['a.mp4']);
    time += 80_000;
    expect(await names()).toEqual(['a.mp4']);
    await settled();
    expect(await names()).toEqual(['a.mp4', 'b.mp4']);
    // The change made the project one being worked on: the next is seen after two seconds.
    write(root, 'one', 'renders/c.mp4', 'x');
    time += 2000;
    await names();
    await settled();
    expect(await names()).toEqual(['a.mp4', 'b.mp4', 'c.mp4']);
  });

  it('waits for the folder after expire: the Refresh button and the board\'s own writes', async () => {
    const root = workspace('one', 'two');
    const folders = workspaceFolders({ isSlow: slowRenders });
    const one = join(root, 'projects', 'one');
    write(root, 'one', 'renders/a.mp4', 'x');
    await folders.read(one, 'renders');
    write(root, 'one', 'renders/b.mp4', 'x');
    folders.expire([join(root, 'projects', 'two')]);
    expect((await folders.read(one, 'renders')).entries).toHaveLength(1);
    folders.expire([one]);
    expect((await folders.read(one, 'renders')).entries).toHaveLength(2);
    write(root, 'one', 'renders/c.mp4', 'x');
    folders.expire();
    expect((await folders.read(one, 'renders')).entries).toHaveLength(3);
  });

  it('looks at a slow folder soon once work on a resting project begins', async () => {
    const root = workspace('one');
    let time = 1000;
    const folders = workspaceFolders({ isSlow: slowRenders, clock: () => time });
    const dir = join(root, 'projects', 'one');
    write(root, 'one', 'renders/a.mp4', 'x');
    await folders.read(dir);
    await folders.read(dir, 'renders');
    write(root, 'one', 'renders/b.mp4', 'x');
    write(root, 'one', 'state.json', '{}');
    await folders.read(dir);
    time += 2000;
    await folders.read(dir, 'renders');
    await settled();
    expect((await folders.read(dir, 'renders')).entries).toHaveLength(2);
  });
});

describe('the board over its index', () => {
  async function serve(handler: Parameters<typeof createServer>[1]) {
    const server = createServer(handler);
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return (path: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>((done, fail) => {
        request({ host: '127.0.0.1', port, path, headers }, (res) => {
          let body = '';
          res.setEncoding('latin1').on('data', (chunk) => (body += chunk)).on('end', () => done({ status: res.statusCode!, headers: res.headers, body }));
        }).on('error', fail).end();
      });
  }

  it('shows a render on a slow mount in the overview after Refresh', async () => {
    const root = workspace('one');
    const handler = boardHandler({ root, refresh: async () => undefined, folders: { isSlow: async (path) => path.includes('renders') } });
    const get = await serve((req, res) => void handler(req, res));
    // The project's file is no valid project: its entry is the reason, and the list still answers.
    expect(JSON.parse((await get('/api/production')).body).projects).toMatchObject([{ slug: 'one', error: expect.any(String) }]);
    expect(JSON.parse((await get('/api/projects')).body)).toEqual([]);
    write(root, 'one', 'renders/release/manifest.json', '{}');
    expect(JSON.parse((await get('/api/projects')).body)).toEqual([]);
    expect((await get('/api/refresh')).status).toBe(200);
    expect(JSON.parse((await get('/api/projects')).body)).toHaveLength(1);
  });

  it('serves a preview made once per picture, and made again when the picture changes', async () => {
    const root = workspace('one');
    write(root, 'one', 'a.png', 'picture');
    const made: string[][] = [];
    const file = thumbnails({ root, run: async (args) => { made.push(args); writeFileSync(args.at(-1)!, `preview ${made.length}`); return ''; } });
    const base = join(root, 'projects', 'one');
    const get = await serve((req, res) => { const url = new URL(req.url!, 'http://x'); void file(req, res, base, url.pathname.slice(1), url.searchParams); });
    const both = await Promise.all([get('/a.png?v=1&w=480'), get('/a.png?v=1&w=480')]);
    expect(both.map((answer) => answer.body)).toEqual(['preview 1', 'preview 1']);
    expect(both[0]!.headers['content-type']).toBe('image/webp');
    expect(both[0]!.headers['cache-control']).toContain('immutable');
    expect((await get('/a.png?w=480')).body).toBe('preview 1');
    expect(made).toHaveLength(1);
    write(root, 'one', 'a.png', 'changed');
    expect((await get('/a.png?w=480')).body).toBe('preview 2');
    // One file per picture and width: a stale preview is replaced, and no draft is left.
    expect(readdirSync(join(root, '.cache', 'thumbs'))).toHaveLength(1);
    // No width, a width no preview has, and a path out of the folder.
    expect((await get('/a.png')).body).toBe('changed');
    expect((await get('/a.png?w=481')).body).toBe('changed');
    expect((await get('/..%2f..%2f..%2fx.png?w=480')).status).not.toBe(200);
  });

  it('serves the picture itself when no preview can be made', async () => {
    const root = workspace('one');
    write(root, 'one', 'a.png', 'picture');
    const file = thumbnails({ root, run: async () => { throw new Error('no ffmpeg'); } });
    const get = await serve((req, res) => void file(req, res, join(root, 'projects', 'one'), 'a.png', new URLSearchParams('w=480')));
    expect((await get('/')).body).toBe('picture');
    expect(existsSync(join(root, '.cache', 'thumbs')) ? readdirSync(join(root, '.cache', 'thumbs')) : []).toEqual([]);
  });

  it('answers an unchanged file with 304, and a range of a changed one with the whole file', async () => {
    const root = workspace('one');
    write(root, 'one', 'a.png', 'picture');
    const get = await serve((req, res) => void thumbnails({ root })(req, res, join(root, 'projects', 'one'), 'a.png', new URLSearchParams()));
    const first = await get('/');
    expect(first.headers['cache-control']).toBe('private, no-cache');
    expect(await get('/', { 'if-none-match': first.headers.etag! })).toMatchObject({ status: 304, body: '' });
    expect(await get('/', { range: 'bytes=0-2', 'if-range': first.headers.etag! })).toMatchObject({ status: 206, body: 'pic' });
    write(root, 'one', 'a.png', 'changed');
    expect(statSync(join(root, 'projects', 'one', 'a.png')).size).toBe(7);
    expect(await get('/', { range: 'bytes=0-2', 'if-range': first.headers.etag! })).toMatchObject({ status: 200, body: 'changed' });
    expect((await get('/', { 'if-none-match': first.headers.etag! })).status).toBe(200);
  });
});
