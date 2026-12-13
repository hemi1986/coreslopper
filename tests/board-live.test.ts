// The board tells its open pages what changed (POL-AnnounceBoardChanges, ST-166, ADR 0069): the server-sent event
// stream `GET /api/events` of packages/cli/src/board-live.ts, behind the board's handler and over a real server.
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { liveChanges, type LiveEvent } from '../packages/cli/src/board-live.ts';
import { boardHandler, startBoard, trustedRead, PAGE_CSP } from '../packages/cli/src/release-board.ts';

const temporary: string[] = [];
const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-live-'));
  temporary.push(root);
  return root;
}

function project(root: string, slug: string, series = false): string {
  const dir = join(root, 'projects', slug);
  mkdirSync(join(dir, 'review', 'questions'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  mkdirSync(join(dir, 'renders'), { recursive: true });
  writeFileSync(join(dir, series ? 'series.yaml' : 'project.yaml'), `slug: ${slug}\n`);
  writeFileSync(join(dir, 'state.json'), '{}');
  return dir;
}

/** A response that collects what the stream writes. */
class Stream extends EventEmitter {
  status = 0;
  headers: Record<string, string | string[] | number> = {};
  chunks: string[] = [];
  ended = false;
  setHeader(name: string, value: string) { this.headers[name.toLowerCase()] = value; }
  writeHead(status: number, headers: Record<string, string | string[] | number> = {}) {
    this.status = status;
    for (const [name, value] of Object.entries(headers)) this.headers[name.toLowerCase()] = value;
  }
  write(chunk: string) { this.chunks.push(chunk); return true; }
  end(chunk?: string) { if (chunk) this.chunks.push(chunk); this.ended = true; this.emit('close'); }
  get text() { return this.chunks.join(''); }
  get events(): LiveEvent[] {
    return [...this.text.matchAll(/^event: change\ndata: (.*)$/gm)].map((match) => JSON.parse(match[1]!) as LiveEvent);
  }
}

function open(handler: ReturnType<typeof boardHandler>, headers: Record<string, string> = { host: '127.0.0.1:4848' }) {
  const req = Object.assign(Readable.from([]), { method: 'GET', url: '/api/events', headers });
  const res = new Stream();
  closers.push(() => res.emit('close'));
  const done = handler(req as never, res as never);
  return { req, res, done };
}

const until = async (check: () => boolean, ms: number) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  return check();
};

/** A file watcher that counts how many handles were opened and closed. */
function fakeWatch() {
  const counts = { opened: 0, closed: 0 };
  return {
    get opened() { return counts.opened; },
    get closed() { return counts.closed; },
    watch: () => {
      counts.opened++;
      let closed = false;
      return { close: () => { if (!closed) counts.closed++; closed = true; } };
    },
  };
}

/** A change time that cannot equal the one a test wrote a moment ago. */
function touch(path: string, text: string) {
  writeFileSync(path, text);
  const later = new Date(Date.now() + 5000 + Math.random() * 1000);
  utimesSync(path, later, later);
}

describe('the live channel of the board', () => {
  it('announces a new board question within 2 seconds, naming the kind and the project only', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(res.text.startsWith(':')).toBe(true);

    const asked = Date.now();
    writeFileSync(join(dir, 'review', 'questions', 's012-still.json'), '{}');
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
    expect(Date.now() - asked).toBeLessThan(2000);
    expect(res.events).toEqual([{ kind: 'review', project: 'demo-song' }]);
  });

  it('announces a hosted agent session that starts, changes and ends: the claim and conversation files of the cache (ST-168)', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 50, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;

    const sessions = join(root, '.cache', 'agent-sessions');
    mkdirSync(sessions, { recursive: true });
    writeFileSync(join(sessions, 'demo-song.json'), '{}');
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
    expect(res.events).toEqual([{ kind: 'session', project: 'demo-song' }]);

    rmSync(join(sessions, 'demo-song.json'));
    expect(await until(() => res.events.length > 1, 2000)).toBe(true);
    expect(res.events.at(-1)).toEqual({ kind: 'session', project: 'demo-song' });
  });

  it('announces the conversation of a hosted session as its own kind, apart from the claim (ST-169)', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 50, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;

    const sessions = join(root, '.cache', 'agent-sessions');
    mkdirSync(sessions, { recursive: true });
    writeFileSync(join(sessions, 'demo-song.conversation.json'), '{}');
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
    expect(res.events).toEqual([{ kind: 'conversation', project: 'demo-song' }]);

    writeFileSync(join(sessions, 'demo-song.conversation.json'), '{"conversation":[]}');
    expect(await until(() => res.events.length > 1, 2000)).toBe(true);
    expect(res.events.slice(1)).toEqual([{ kind: 'conversation', project: 'demo-song' }]);
  });

  it('does not announce the temporary file of an atomic write of the conversation (ST-169)', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 50, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;

    const sessions = join(root, '.cache', 'agent-sessions');
    mkdirSync(sessions, { recursive: true });
    writeFileSync(join(sessions, 'demo-song.conversation.json.tmp-4242-1797200000000'), '{');
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(res.events).toEqual([]);
    writeFileSync(join(sessions, 'demo-song.conversation.json'), '{}');
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
    expect(res.events).toEqual([{ kind: 'conversation', project: 'demo-song' }]);
  });

  it('notices a change by its change time alone when the mount sends no file events', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    const finished = Date.now();
    touch(join(dir, 'state.json'), '{"stages":{"storyboard":"done"}}');
    expect(await until(() => res.events.length > 0, 3000)).toBe(true);
    expect(Date.now() - finished).toBeLessThan(3000);
    expect(res.events).toEqual([{ kind: 'state', project: 'demo-song' }]);
  });

  it('announces a generation queue and a render of a series and a project, one event for each', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const seriesDir = project(root, 'demo-series', true);
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 100, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    touch(join(dir, 'assets', 'queue.json'), '{}');
    touch(join(dir, 'renders', 'preview-16x9.mp4'), 'x');
    touch(join(seriesDir, 'state.json'), '{"changed":true}');
    expect(await until(() => res.events.length >= 3, 2000)).toBe(true);
    expect(res.events).toEqual(expect.arrayContaining([
      { kind: 'queue', project: 'demo-song' },
      { kind: 'renders', project: 'demo-song' },
      { kind: 'state', project: 'demo-series' },
    ]));
    expect(res.events).toHaveLength(3);
  });

  it('makes several changes within 500 ms one event', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { pollMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    const questions = join(dir, 'review', 'questions');
    for (const key of ['one', 'two', 'three']) {
      touch(join(questions, `${key}.json`), '{}');
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(res.events).toEqual([{ kind: 'review', project: 'demo-song' }]);
  });

  it('announces a project that appears and one that goes away', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 50, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    project(root, 'second-song');
    expect(await until(() => res.events.some((event) => event.project === 'second-song' && event.kind === 'state'), 2000)).toBe(true);
    expect(res.events.every((event) => event.project === 'second-song')).toBe(true);
    rmSync(join(root, 'projects', 'second-song'), { recursive: true });
    expect(await until(() => res.events.filter((event) => event.project === 'second-song').length > 4, 2000)).toBe(true);
  });

  it('ignores a lock file and a temporary file, which are not what a view shows', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: false, pollMs: 50, debounceMs: 50 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    touch(join(dir, 'review', '.notes.lock'), 'x');
    touch(join(dir, 'review', 'questions', '.s012.tmp'), 'x');
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(res.events).toEqual([]);
  });

  it('stops watching when the last page leaves and starts again for the next one', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const watching = fakeWatch();
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: watching.watch, pollMs: 50, debounceMs: 20 } });
    closers.push(() => handler.close());
    const first = open(handler);
    await first.done;
    const second = open(handler);
    await second.done;
    expect(watching.opened).toBeGreaterThan(0);
    expect(watching.closed).toBe(0);
    // One page leaves, one stays: the watching goes on.
    first.res.emit('close');
    expect(watching.closed).toBe(0);
    touch(join(dir, 'state.json'), '{"one":"left"}');
    expect(await until(() => second.res.events.length > 0, 2000)).toBe(true);
    // The last page leaves: every watcher is closed, and nothing is announced to the page that left.
    second.res.emit('close');
    expect(watching.closed).toBe(watching.opened);
    const opened = watching.opened;
    touch(join(dir, 'state.json'), '{"while":"nobody listens"}');
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(first.res.events).toEqual([]);
    expect(watching.opened).toBe(opened);
    // The next page starts it again.
    const third = open(handler);
    await third.done;
    expect(watching.opened).toBeGreaterThan(opened);
    touch(join(dir, 'state.json'), '{"later":true}');
    expect(await until(() => third.res.events.length > 0, 2000)).toBe(true);
    third.res.emit('close');
    expect(watching.closed).toBe(watching.opened);
  });

  it('opens nothing for a page that goes away while the first scan runs, and leaves the next page its watching', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const watching = fakeWatch();
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: watching.watch } });
    closers.push(() => handler.close());
    // The page is reloaded (F5) before the board's first scan has answered.
    const gone = open(handler);
    gone.res.emit('close');
    await gone.done;
    expect(gone.res.status).toBe(0);
    expect(gone.res.text).toBe('');
    expect(watching.closed).toBe(watching.opened);
    // Two pages arrive together and the first leaves at once: the second still gets its stream and its watching.
    const first = open(handler);
    const second = open(handler);
    first.res.emit('close');
    await Promise.all([first.done, second.done]);
    expect(second.res.status).toBe(200);
    expect(watching.opened).toBeGreaterThan(watching.closed);
    second.res.emit('close');
    expect(watching.closed).toBe(watching.opened);
  });

  it('carries on with the comparison of change times when no file watcher can be opened', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined, live: { watch: () => { throw new Error('no watches left'); }, pollMs: 50, debounceMs: 20 } });
    closers.push(() => handler.close());
    const { res, done } = open(handler);
    await done;
    expect(res.status).toBe(200);
    touch(join(dir, 'state.json'), '{"changed":true}');
    expect(await until(() => res.events.length > 0, 2000)).toBe(true);
  });

  it('refuses a request whose Host is not the loopback, and one from another site, without a stream', async () => {
    const root = workspace();
    project(root, 'demo-song');
    const handler = boardHandler({ root, refresh: async () => undefined });
    closers.push(() => handler.close());
    const rebound = open(handler, { host: 'evil.example:4848' });
    await rebound.done;
    expect(rebound.res.status).toBe(403);
    expect(rebound.res.headers['content-type']).toMatch(/json/);
    const crossSite = open(handler, { host: '127.0.0.1:4848', 'sec-fetch-site': 'cross-site' });
    await crossSite.done;
    expect(crossSite.res.status).toBe(403);
    for (const host of ['127.0.0.1:4848', 'localhost:4848', '[::1]:4848']) expect(trustedRead({ headers: { host } })).toBeUndefined();
    expect(trustedRead({ headers: { host: '192.168.0.4:4848' } })).toMatch(/127\.0\.0\.1/);
  });

  it('serves the page with a content security policy that lets it connect to the board only', async () => {
    const root = workspace();
    const handler = boardHandler({ root, refresh: async () => undefined });
    const req = Object.assign(Readable.from([]), { method: 'GET', url: '/', headers: { host: '127.0.0.1:4848' } });
    const res = new Stream();
    await handler(req as never, res as never);
    expect(res.status).toBe(200);
    expect(res.headers['content-security-policy']).toBe(PAGE_CSP);
    expect(PAGE_CSP).toContain("connect-src 'self'");
    expect(PAGE_CSP).not.toMatch(/\*|https?:/);
  });

  it('streams over a real server and ends the stream when the board stops', async () => {
    const root = workspace();
    const dir = project(root, 'demo-song');
    const { server, url } = await startBoard({ root, port: 0, host: '127.0.0.1', live: { pollMs: 50, debounceMs: 50 } });
    const address = new URL(url);
    const received: string[] = [];
    const ended = new Promise<void>((resolve) => {
      const req = request({ host: address.hostname, port: address.port, path: '/api/events' }, (res) => {
        expect(res.statusCode).toBe(200);
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => received.push(chunk));
        res.on('end', () => resolve());
        res.on('close', () => resolve());
      });
      req.end();
    });
    expect(await until(() => received.join('').startsWith(':'), 2000)).toBe(true);
    touch(join(dir, 'state.json'), '{"stage":"done"}');
    expect(await until(() => received.join('').includes('"kind":"state"'), 2000)).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await ended;
  });
});

describe('what differs between two scans', () => {
  it('lists the kinds whose files changed, appeared or went away', () => {
    const before = new Map([['state\na', '1'], ['queue\na', '1'], ['review\ngone', '1']]);
    const after = new Map([['state\na', '2'], ['queue\na', '1'], ['renders\nnew', '1']]);
    expect(liveChanges(before, after)).toEqual([
      { kind: 'state', project: 'a' },
      { kind: 'renders', project: 'new' },
      { kind: 'review', project: 'gone' },
    ]);
  });
});
