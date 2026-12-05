// The contact sheet's stills (ST-082): renderStills with injected renderers on a temp copy of projects/demo, the
// cards that show them, the board's streaming route, and the tab's button and chip with a fake document.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { STILLS_RUNNING, middleFrame, renderStills, type StillEvent, type StillsDeps } from '../packages/cli/src/contact-sheet-stills.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/**
 * A workspace with a copy of projects/demo (tracked files only) whose storyboard has 3 shots: shot-001 motion,
 * shot-002 footage of assets/footage/street.mp4, shot-003 an AI clip with a filed keyframe.
 */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-stills-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  const demo = join(root, 'projects', 'demo');
  const dir = join(ws, 'projects', 'demo');
  await cp(demo, dir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(demo, source).split(sep);
      return !['renders', 'assets', 'audio', '.cache'].includes(rel[0]!) && !rel[0]!.startsWith('timing.effective.json') && rel.join('/') !== 'review/stills';
    },
  });
  for (const folder of ['renders', 'assets/footage', 'assets/keyframes', 'audio']) await mkdir(join(dir, folder), { recursive: true });
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  const shots = storyboard.shots.slice(0, 3);
  shots[2]!.end = { type: 'section', id: 'outro', edge: 'end' };
  Object.assign(shots[1]!, { source: 'footage', asset: 'assets/footage/street.mp4' });
  delete shots[1]!.motion;
  Object.assign(shots[2]!, { source: 'ai-clip', prompts: { keyframe: 'a rain-lit street', video: 'the camera drifts' } });
  delete shots[2]!.motion;
  await writeFile(join(dir, 'storyboard.yaml'), stringify({ ...storyboard, shots }));
  await writeFile(join(dir, 'assets', 'footage', 'street.mp4'), 'mp4');
  await writeFile(join(dir, 'assets', 'keyframes', 'shot-003.png'), 'keyframe');
  // The storyboard and the footage were written before any still.
  const past = new Date(Date.now() - 60_000);
  await utimes(join(dir, 'storyboard.yaml'), past, past);
  await utimes(join(dir, 'assets', 'footage', 'street.mp4'), past, past);
  return { ws, dir };
}

/** Fake renderers that write a small file and remember what they were asked; `fail` names frames that throw. */
function fakeDeps(fail: Record<number, string> = {}) {
  const calls: string[] = [];
  let bundles = 0;
  const deps: StillsDeps = {
    async composition() {
      bundles += 1;
      return {
        async still(frame, output) {
          calls.push(`frame ${frame}`);
          if (fail[frame]) throw new Error(fail[frame]);
          await writeFile(output, `frame ${frame}`);
        },
        async close() {},
      };
    },
    async clipMiddle(clip, output) {
      calls.push(`clip ${relative(root, clip).includes('street.mp4') ? 'street.mp4' : clip}`);
      await writeFile(output, 'clip middle');
    },
  };
  return { deps, calls, bundles: () => bundles };
}

/** The workspace a project of `workspace()` lives in: the root its assets must stay inside. */
const wsOf = (dir: string) => join(dir, '..', '..');

const ok = (sheet: ContactSheet) => {
  if (sheet.status !== 'ok') throw new Error(`expected a grid, got ${JSON.stringify(sheet)}`);
  return sheet;
};

async function age(path: string, ms: number): Promise<void> {
  const at = new Date(Date.now() - ms);
  await utimes(path, at, at);
}

describe('renderStills', () => {
  it('gives a motion card and a footage card a still, and leaves the AI shot and assets/keyframes/ alone', async () => {
    const { dir } = await workspace();
    const keyframesBefore = await readdir(join(dir, 'assets', 'keyframes'));
    const keyframeBytes = await readFile(join(dir, 'assets', 'keyframes', 'shot-003.png'), 'utf8');
    const fake = fakeDeps();
    const events: StillEvent[] = [];
    const sheetBefore = ok(await contactSheet(dir));
    const done = await renderStills(dir, { root: wsOf(dir), deps: fake.deps, progress: (event) => events.push(event) });

    expect(events).toEqual([{ shot: 'shot-001', status: 'rendered' }, { shot: 'shot-002', status: 'rendered' }]);
    expect(done).toEqual({ rendered: 2, current: 0, failed: 0 });
    // The motion shot's middle frame from the composition, the footage shot's from its clip.
    const motion = sheetBefore.cards[0]!;
    expect(fake.calls).toEqual([`frame ${middleFrame({ startFrame: Math.round(motion.startSeconds * 30), durationInFrames: Math.round((motion.endSeconds - motion.startSeconds) * 30) })}`, 'clip street.mp4']);
    expect(existsSync(join(dir, 'review', 'stills', 'shot-001.png'))).toBe(true);
    expect(existsSync(join(dir, 'review', 'stills', 'shot-002.png'))).toBe(true);
    expect(existsSync(join(dir, 'review', 'stills', 'shot-003.png'))).toBe(false);
    expect(await readdir(join(dir, 'assets', 'keyframes'))).toEqual(keyframesBefore);
    expect(await readFile(join(dir, 'assets', 'keyframes', 'shot-003.png'), 'utf8')).toBe(keyframeBytes);

    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[0]!.still?.path).toBe('review/stills/shot-001.png');
    expect(cards[1]!.still?.path).toBe('review/stills/shot-002.png');
    expect(cards[2]).not.toHaveProperty('still');
    expect(cards[2]!.keyframe?.path).toBe('assets/keyframes/shot-003.png');
  });

  it('a second run renders only stills older than the storyboard or the shot\'s asset', async () => {
    const { dir } = await workspace();
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps });

    const again = fakeDeps();
    const events: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: again.deps, progress: (event) => events.push(event) });
    expect(events.map((event) => event.status)).toEqual(['current', 'current']);
    expect(again.calls).toEqual([]);
    // Nothing to render from the composition: it is not bundled.
    expect(again.bundles()).toBe(0);

    // The footage is newer than its still: only the footage shot is rendered again.
    await age(join(dir, 'review', 'stills', 'shot-002.png'), 30_000);
    await age(join(dir, 'assets', 'footage', 'street.mp4'), 0);
    const footage = fakeDeps();
    expect(await renderStills(dir, { root: wsOf(dir), deps: footage.deps })).toEqual({ rendered: 1, current: 1, failed: 0 });
    expect(footage.calls).toEqual(['clip street.mp4']);

    // A mixed shot keeps its clip in a layer: a newer layer clip marks its still outdated.
    await editShot(dir, 0, (shot) => {
      Object.assign(shot, { source: 'mixed', prompts: { keyframe: 'a rain-lit street', video: 'the camera drifts' }, layers: [{ type: 'ai-clip', asset: 'assets/clips/shot-001.mp4' }, { type: 'motion', component: 'TitleCard' }] });
    });
    await mkdir(join(dir, 'assets', 'clips'), { recursive: true });
    await writeFile(join(dir, 'assets', 'clips', 'shot-001.mp4'), 'clip');
    await age(join(dir, 'assets', 'clips', 'shot-001.mp4'), 90_000);
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps });
    const layerBefore = fakeDeps();
    expect(await renderStills(dir, { root: wsOf(dir), deps: layerBefore.deps })).toEqual({ rendered: 0, current: 2, failed: 0 });
    await age(join(dir, 'assets', 'clips', 'shot-001.mp4'), 0);
    const layer = fakeDeps();
    const layerEvents: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: layer.deps, progress: (event) => layerEvents.push(event) });
    expect(layerEvents).toEqual([{ shot: 'shot-001', status: 'rendered' }, { shot: 'shot-002', status: 'current' }]);

    // The storyboard is newer than both stills: both are rendered again.
    for (const shot of ['shot-001', 'shot-002']) await age(join(dir, 'review', 'stills', `${shot}.png`), 120_000);
    const storyboard = fakeDeps();
    expect(await renderStills(dir, { root: wsOf(dir), deps: storyboard.deps })).toEqual({ rendered: 2, current: 0, failed: 0 });
  });

  it('a failing still shows its error on the card, and the run goes on with the next shot', async () => {
    // An unknown component is refused by the storyboard's checks already; here the renderer fails on the shot's frame.
    const { dir } = await workspace();
    const first = ok(await contactSheet(dir)).cards;
    const frame = (index: number) => middleFrame({ startFrame: Math.round(first[index]!.startSeconds * 30), durationInFrames: Math.round((first[index]!.endSeconds - first[index]!.startSeconds) * 30) });
    const failing = fakeDeps({ [frame(0)]: 'Unknown motion component "NoSuchCard"' });
    const events: StillEvent[] = [];
    // shot-001 fails, shot-002 is still rendered after it.
    await renderStills(dir, { root: wsOf(dir), deps: failing.deps, progress: (event) => events.push(event) });
    expect(events).toEqual([
      { shot: 'shot-001', status: 'failed', error: 'Unknown motion component "NoSuchCard"' },
      { shot: 'shot-002', status: 'rendered' },
    ]);
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[0]!.stillError).toBe('Unknown motion component "NoSuchCard"');
    expect(cards[0]).not.toHaveProperty('still');
    expect(cards[1]!.still).toBeDefined();

    // A later run that renders it clears the error.
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps });
    const fixed = ok(await contactSheet(dir)).cards[0]!;
    expect(fixed.still).toBeDefined();
    expect(fixed).not.toHaveProperty('stillError');
  });

  it('a leftover error of a current still is ignored by the card and removed by the next run, which skips the still', async () => {
    const { dir } = await workspace();
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps });
    const errorFile = join(dir, 'review', 'stills', 'shot-001.error.txt');
    await writeFile(errorFile, 'Unknown motion component "NoSuchCard"\n');
    const card = ok(await contactSheet(dir)).cards[0]!;
    expect(card.still).toBeDefined();
    expect(card).not.toHaveProperty('stillError');

    const events: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps, progress: (event) => events.push(event) });
    expect(events[0]).toEqual({ shot: 'shot-001', status: 'current' });
    expect(existsSync(errorFile)).toBe(false);
  });

  it('a footage shot whose clip is missing fails with its path, without stopping the run', async () => {
    const { dir } = await workspace();
    await rm(join(dir, 'assets', 'footage', 'street.mp4'));
    const events: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps().deps, progress: (event) => events.push(event) });
    expect(events).toEqual([
      { shot: 'shot-001', status: 'rendered' },
      { shot: 'shot-002', status: 'failed', error: 'Missing footage assets/footage/street.mp4.' },
    ]);
  });
});

describe('a still\'s error', () => {
  it('a footage asset outside the workspace is a still error of that shot, as in a render', async () => {
    const { dir } = await workspace();
    const outside = await mkdtemp(join(tmpdir(), 'coreslopper-outside-'));
    temporary.push(outside);
    await writeFile(join(outside, 'street.mp4'), 'mp4');
    await editShot(dir, 1, (shot) => { shot.asset = join(outside, 'street.mp4'); });
    const fake = fakeDeps();
    const events: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: fake.deps, progress: (event) => events.push(event) });
    expect(events[1]).toEqual({ shot: 'shot-002', status: 'failed', error: expect.stringContaining('is outside the repository') });
    expect(fake.calls.some((call) => call.startsWith('clip'))).toBe(false);
    expect(events[0]!.status).toBe('rendered');
  });

  it('the card shows the first line, with the project\'s paths relative; the error file keeps the whole message', async () => {
    const { dir } = await workspace();
    const first = ok(await contactSheet(dir)).cards[0]!;
    const frame = middleFrame({ startFrame: Math.round(first.startSeconds * 30), durationInFrames: Math.round((first.endSeconds - first.startSeconds) * 30) });
    const message = `Error loading ${join(dir, 'assets', 'clips', 'x.mp4')}\n    at render (/somewhere/renderer.js:1:1)\n    at next`;
    const events: StillEvent[] = [];
    await renderStills(dir, { root: wsOf(dir), deps: fakeDeps({ [frame]: message }).deps, progress: (event) => events.push(event) });
    expect(events[0]!.error).toBe('Error loading assets/clips/x.mp4');
    expect(ok(await contactSheet(dir)).cards[0]!.stillError).toBe('Error loading assets/clips/x.mp4');
    expect(await readFile(join(dir, 'review', 'stills', 'shot-001.error.txt'), 'utf8')).toBe(`${message}\n`);
  });
});

async function editShot(dir: string, index: number, edit: (shot: Record<string, unknown>) => void): Promise<void> {
  const path = join(dir, 'storyboard.yaml');
  const storyboard = parse(await readFile(path, 'utf8')) as { shots: Array<Record<string, unknown>> };
  edit(storyboard.shots[index]!);
  await writeFile(path, stringify(storyboard));
  await age(path, 60_000);
}

// ---- the board's route ----

type Handler = ReturnType<typeof boardHandler>;
async function post(handler: Handler, url: string, headers: Record<string, string> = { 'content-type': 'application/json' }): Promise<{ status: number; body: string }> {
  const req = Object.assign(Readable.from(['{}']), { method: 'POST', url, headers: { host: '127.0.0.1:4000', ...headers } });
  let status = 200;
  let body = '';
  const res = {
    writeHead(code: number) { status = code; return res; },
    setHeader() { return res; },
    getHeader() { return undefined; },
    write(chunk: string | Buffer) { body += chunk.toString(); return true; },
    end(chunk?: string | Buffer) { if (chunk) body += chunk.toString(); },
    on() { return res; }, once() { return res; }, emit() { return true; },
  };
  await handler(req as never, res as never);
  return { status, body };
}

describe('the Render stills route', () => {
  it('streams one line per shot and the summary, behind the write guard', async () => {
    const { ws, dir } = await workspace();
    const handler = boardHandler({ root: ws, refresh: async () => undefined, stills: fakeDeps().deps });
    const answer = await post(handler, '/api/production/projects/demo/contact-sheet/stills');
    expect(answer.status).toBe(200);
    expect(answer.body.trim().split('\n').map((line) => JSON.parse(line))).toEqual([
      { shot: 'shot-001', status: 'rendered' },
      { shot: 'shot-002', status: 'rendered' },
      { done: { rendered: 2, current: 0, failed: 0 } },
    ]);
    expect(existsSync(join(dir, 'review', 'stills', 'shot-001.png'))).toBe(true);
    expect((await post(handler, '/api/production/projects/demo/contact-sheet/stills', { 'content-type': 'text/plain' })).status).toBe(403);
    expect((await post(handler, '/api/production/projects/nope/contact-sheet/stills')).status).toBe(400);
  });

  it('refuses a second run while one is going, as the stream\'s only line', async () => {
    const { ws, dir } = await workspace();
    // A live holder: this process, on this host.
    await mkdir(join(dir, 'review', 'stills'), { recursive: true });
    await writeFile(join(dir, 'review', 'stills', '.run.lock'), JSON.stringify({ pid: process.pid, host: hostname(), at: new Date().toISOString() }));
    const fake = fakeDeps();
    const handler = boardHandler({ root: ws, refresh: async () => undefined, stills: fake.deps });
    const answer = await post(handler, '/api/production/projects/demo/contact-sheet/stills');
    expect(answer.status).toBe(200);
    expect(answer.body.trim().split('\n').map((line) => JSON.parse(line))).toEqual([{ error: STILLS_RUNNING }]);
    expect(fake.calls).toEqual([]);
    expect(existsSync(join(dir, 'review', 'stills', 'shot-001.png'))).toBe(false);
  });

  it('refuses an invalid storyboard with a 400 before the stream starts', async () => {
    const { ws, dir } = await workspace();
    await editShot(dir, 1, (shot) => { shot.section = 'bridge_9'; });
    const handler = boardHandler({ root: ws, refresh: async () => undefined, stills: fakeDeps().deps });
    const answer = await post(handler, '/api/production/projects/demo/contact-sheet/stills');
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body).error).toContain('bridge_9');
  });
});

// ---- the tab ----

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  textContent = '';
  disabled = false;
  listeners = new Map<string, ((event: unknown) => unknown)[]>();
  parent: FakeElement | null = null;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, fn: (event: unknown) => unknown) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) { this.children.push(child); child.parent = this; }
    else this.textContent += child.data;
    return child;
  }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.textContent + this.children.map((c) => c.text()).join(''); }
  click() { return Promise.all((this.listeners.get('click') ?? []).map((fn) => fn({ currentTarget: this }))); }
}

interface SheetModule { sheetBody(slug: string, sheet: unknown): FakeElement[] }
interface LibModule { setLang(lang: string | null): void }
let view: SheetModule;
let lib: LibModule;
const requests: { url: string; method: string }[] = [];
let answer: () => Response = () => new Response('{}');

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    requests.push({ url, method: init.method ?? 'GET' });
    return answer();
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  view = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  lib = (await import('../packages/cli/src/board/lib.js')) as LibModule;
});

const nodes = (body: FakeElement[]) => body.flatMap((node) => [node, ...node.all()]);
const picture = (path: string) => ({ path, modified: '2026-11-29T10:00:00.000Z' });
const card = (id: string, source: string, extra: Record<string, unknown> = {}) => ({
  id, source, section: 'verse_1', startSeconds: 4, endSeconds: 8.5, description: `the ${id}`, ...extra,
});
const sheet = {
  status: 'ok', durationSeconds: 12, cards: [
    card('shot-001', 'motion', { still: picture('review/stills/shot-001.png') }),
    card('shot-002', 'footage', { still: picture('review/stills/shot-002.png') }),
    card('shot-003', 'ai-clip', { keyframe: picture('assets/keyframes/shot-003.png') }),
    card('shot-004', 'motion', { stillError: 'Unknown motion component "NoSuchCard"' }),
    card('shot-005', 'motion'),
  ],
};

describe('the contact sheet tab with stills', () => {
  it('shows a still with its chip where a card has no keyframe, the keyframe as before, the error, and the placeholder', () => {
    const cards = nodes(view.sheetBody('demo', sheet)).filter((node) => node.className === 'sheet-card');
    const image = (index: number) => cards[index]!.all().find((node) => node.tagName === 'IMG')?.getAttribute('src');
    const chip = (index: number) => cards[index]!.all().some((node) => node.className === 'chip still');
    expect(image(0)).toMatch(/^\/files\/demo\/review\/stills\/shot-001\.png\?v=/);
    expect(image(1)).toMatch(/^\/files\/demo\/review\/stills\/shot-002\.png\?v=/);
    expect([chip(0), chip(1)]).toEqual([true, true]);
    expect(image(2)).toMatch(/^\/files\/demo\/assets\/keyframes\/shot-003\.png\?v=/);
    expect(chip(2)).toBe(false);
    expect(image(3)).toBeUndefined();
    expect(cards[3]!.all().find((node) => node.className === 'error sheet-still-error')!.text()).toBe('Still failed: Unknown motion component "NoSuchCard"');
    expect(cards[4]!.all().some((node) => node.className === 'sheet-frame placeholder')).toBe(true);
    expect(cards[0]!.all().find((node) => node.className === 'chip still')!.text()).toBe('Still');
  });

  it('"Render stills" streams each shot into the log and asks for a refresh at the end', async () => {
    const lines = [
      { shot: 'shot-001', status: 'rendered' },
      { shot: 'shot-004', status: 'failed', error: 'Unknown motion component "NoSuchCard"' },
      { done: { rendered: 1, current: 0, failed: 1 } },
    ];
    answer = () => new Response(lines.map((line) => JSON.stringify(line) + '\n').join(''));
    requests.length = 0;
    const body = view.sheetBody('demo', sheet);
    const button = nodes(body).find((node) => node.className === 'sheet-stills')!;
    expect(button.text()).toBe('Render stills');
    await button.click();
    expect(requests).toEqual([{ url: '/api/production/projects/demo/contact-sheet/stills', method: 'POST' }]);
    const log = nodes(body).find((node) => node.className === 'sheet-log')!;
    expect(log.children.map((item) => [item.text(), item.className])).toEqual([
      ['shot-001: rendered', ''],
      ['shot-004: failed – Unknown motion component "NoSuchCard"', 'error'],
      ['1 rendered, 0 current, 1 failed. Refresh to see the stills.', ''],
    ]);
  });

  it('shows a refusal before the stream as an error in the log', async () => {
    answer = () => new Response(JSON.stringify({ error: 'unknown project nope' }), { status: 400 });
    const body = view.sheetBody('demo', sheet);
    await nodes(body).find((node) => node.className === 'sheet-stills')!.click();
    const log = nodes(body).find((node) => node.className === 'sheet-log')!;
    expect(log.children.map((item) => [item.text(), item.className])).toEqual([['unknown project nope', 'error']]);
  });

  it('says it in German too', async () => {
    lib.setLang('de');
    try {
      answer = () => new Response(JSON.stringify({ done: { rendered: 2, current: 1, failed: 0 } }) + '\n');
      const body = view.sheetBody('demo', sheet);
      const button = nodes(body).find((node) => node.className === 'sheet-stills')!;
      expect(button.text()).toBe('Stills rendern');
      expect(nodes(body).find((node) => node.className === 'error sheet-still-error')!.text()).toBe('Still fehlgeschlagen: Unknown motion component "NoSuchCard"');
      await button.click();
      expect(nodes(body).find((node) => node.className === 'sheet-log')!.text()).toBe('2 gerendert, 1 aktuell, 0 fehlgeschlagen. Aktualisieren, um die Stills zu sehen.');
    } finally {
      lib.setLang('en');
    }
  });
});
