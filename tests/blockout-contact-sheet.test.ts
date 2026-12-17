// The contact sheet's blockout (ST-228): the three card states from the render record of ST-224, and the card's
// preview with its control-video toggle in a small fake document.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A workspace with a copy of projects/demo whose shot-002 is an AI clip that plans a blockout for "mara" and "teo". */
async function workspace(options: { characters?: string[]; blockout?: boolean } = {}): Promise<{ ws: string; dir: string }> {
  const { characters = ['mara', 'teo'], blockout = true } = options;
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-blockout-sheet-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  const demo = join(root, 'projects', 'demo');
  const dir = join(ws, 'projects', 'demo');
  await cp(demo, dir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(demo, source).split(sep);
      return !['renders', 'assets', 'audio', '.cache'].includes(rel[0]!) && !rel[0]!.startsWith('timing.effective.json');
    },
  });
  for (const folder of ['renders', 'assets', 'audio']) await mkdir(join(dir, folder), { recursive: true });
  await writeFile(join(dir, 'characters.yaml'), stringify({
    version: 1,
    characters: [
      { id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' },
      { id: 'teo', name: 'Teo', description: 'A man with a lantern.' },
    ],
  }));
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  const shots = storyboard.shots.slice(0, 3);
  shots[2]!.end = { type: 'section', id: 'outro', edge: 'end' };
  Object.assign(shots[1]!, {
    source: 'ai-clip',
    prompts: { keyframe: 'a rain-lit street', video: 'the camera drifts' },
    ...(blockout ? { blockout: true } : {}),
    refs: { style: [], characters },
  });
  await writeFile(join(dir, 'storyboard.yaml'), stringify({ ...storyboard, shots }));
  return { ws, dir };
}

const BLOCKOUT = {
  seconds: 3,
  mannequins: [
    { character: 'mara', moves: [{ move: 'idle', at: 0 }], path: [{ at: 0, x: 0, z: 0 }] },
    { character: 'teo', moves: [{ move: 'idle', at: 0 }], path: [{ at: 1, x: 1, z: 0 }] },
  ],
  props: [],
  camera: [{ at: 0, position: [0, 1.5, 5], target: [0, 1, 0], focalLength: 35 }],
  control: { type: 'depth', strength: 1 },
};

async function writeBlockout(dir: string, blockout: Record<string, unknown> = BLOCKOUT): Promise<string> {
  const raw = `${JSON.stringify(blockout, null, 2)}\n`;
  await mkdir(join(dir, 'assets', 'blockouts'), { recursive: true });
  await writeFile(join(dir, 'assets', 'blockouts', 'shot-002.json'), raw);
  return raw;
}

async function writeRender(
  dir: string,
  raw: string,
  options: { characters?: string[]; preview?: string; depth?: string; frames?: number } = {},
): Promise<void> {
  const { characters = ['mara', 'teo'], preview = 'assets/blockouts/shot-002.preview.mp4', depth = 'assets/blockouts/shot-002.depth.mp4', frames = 73 } = options;
  await mkdir(join(dir, 'assets', 'blockouts'), { recursive: true });
  await writeFile(join(dir, preview), 'preview video');
  await writeFile(join(dir, depth), 'depth video');
  await writeFile(join(dir, 'assets', 'blockouts', 'shot-002.render.json'), JSON.stringify({
    version: 1,
    shot: 'shot-002',
    blockoutHash: createHash('sha256').update(raw).digest('hex'),
    characters,
    preview,
    depth,
    frames,
    width: 640,
    height: 360,
  }));
}

const ok = (sheet: ContactSheet) => {
  if (sheet.status !== 'ok') throw new Error(`expected a grid, got ${JSON.stringify(sheet)}`);
  return sheet;
};

type Handler = ReturnType<typeof boardHandler>;
async function request(handler: Handler, url: string): Promise<{ status: number; body: string }> {
  const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host: '127.0.0.1:4000' } });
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

describe('the contact sheet blockout read model', () => {
  it('a shot with a current blockout render names its preview, control video and middle frame', async () => {
    const { dir } = await workspace();
    const raw = await writeBlockout(dir);
    await writeRender(dir, raw);
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.blockout).toEqual({
      status: 'current',
      preview: { path: 'assets/blockouts/shot-002.preview.mp4', modified: expect.any(String) },
      control: { path: 'assets/blockouts/shot-002.depth.mp4', modified: expect.any(String) },
      controlType: 'depth',
      middleSeconds: 1.5,
    });
  });

  it('uses the preview as the control video when the blockout asks for pose control', async () => {
    const { dir } = await workspace();
    const raw = await writeBlockout(dir, { ...BLOCKOUT, control: { type: 'pose', strength: 1 } });
    await writeRender(dir, raw);
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.blockout).toMatchObject({
      status: 'current',
      controlType: 'pose',
      preview: { path: 'assets/blockouts/shot-002.preview.mp4' },
      control: { path: 'assets/blockouts/shot-002.preview.mp4' },
    });
  });

  it('a shot that plans a blockout without a render is not rendered', async () => {
    const { dir } = await workspace();
    await writeBlockout(dir);
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.blockout).toEqual({ status: 'not-rendered' });
  });

  it('a render whose blockout file changed is stale', async () => {
    const { dir } = await workspace();
    const raw = await writeBlockout(dir);
    await writeRender(dir, raw);
    await writeBlockout(dir, { ...BLOCKOUT, camera: [...BLOCKOUT.camera, { at: 2, position: [0, 1, 4], target: [0, 1, 0], focalLength: 50 }] });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.blockout).toEqual({ status: 'changed' });
  });

  it('a render whose shot characters on screen changed is stale', async () => {
    const { dir } = await workspace();
    const raw = await writeBlockout(dir);
    await writeRender(dir, raw, { characters: ['mara'] });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.blockout).toEqual({ status: 'changed' });
  });

  it('a shot without a blockout has no blockout field, even with a blockout file on disk', async () => {
    const { dir } = await workspace({ blockout: false });
    await writeBlockout(dir);
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards.every((card) => !('blockout' in card))).toBe(true);
  });

  it('the board serves the blockout videos and refuses the blockout and render files', async () => {
    const { ws, dir } = await workspace();
    const raw = await writeBlockout(dir);
    await writeRender(dir, raw);
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    expect((await request(handler, '/files/demo/assets/blockouts/shot-002.preview.mp4')).status).toBe(200);
    expect((await request(handler, '/files/demo/assets/blockouts/shot-002.depth.mp4')).status).toBe(200);
    expect((await request(handler, '/files/demo/assets/blockouts/shot-002.json')).status).toBe(403);
    expect((await request(handler, '/files/demo/assets/blockouts/shot-002.render.json')).status).toBe(403);
  });
});

// ---- the tab's module ----

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event?: unknown) => void>();
  className = '';
  textContent = '';
  currentTime = 0;
  duration = 3;
  played = 0;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  addEventListener(name: string, listener: (event?: unknown) => void) { this.listeners.set(name, listener); }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  all(): FakeElement[] { return this.children.flatMap((child) => [child, ...child.all()]); }
  text(): string { return this.textContent + this.children.map((child) => child.text()).join(''); }
  play() { this.played += 1; return Promise.resolve(); }
  get src() { return this.attributes.get('src') ?? ''; }
  set src(value: string) { this.setAttribute('src', value); }
}

interface SheetModule { sheetBody(slug: string, sheet: unknown): FakeElement[] }
let view: SheetModule;

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async () => ({ ok: true, statusText: 'OK', json: async () => ({}) }));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  view = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
});

const card = (id: string, extra: Record<string, unknown> = {}) => ({
  id, source: 'ai-clip', section: 'verse_1', startSeconds: 4, endSeconds: 8.5, description: `the ${id}`, ...extra,
});
const nodes = (body: FakeElement[]) => body.flatMap((node) => [node, ...node.all()]);
const sheets = (cardValue: Record<string, unknown>) => view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [cardValue] });

describe('the contact sheet blockout card', () => {
  const current = {
    status: 'current',
    preview: { path: 'assets/blockouts/shot-002.preview.mp4', modified: '2026-12-17T10:00:00.000Z' },
    control: { path: 'assets/blockouts/shot-002.depth.mp4', modified: '2026-12-17T10:00:00.000Z' },
    controlType: 'depth',
    middleSeconds: 1.5,
  };

  it('shows the label "Blockout" and the preview middle frame, plays on click and toggles to the control video', () => {
    const body = sheets(card('shot-002', { blockout: current }));
    const panel = nodes(body).find((node) => node.className === 'sheet-blockout')!;
    expect(panel.getAttribute('data-blockout')).toBe('current');
    expect(panel.text()).toContain('Blockout');
    const video = panel.all().find((node) => node.tagName === 'VIDEO')!;
    expect(video.getAttribute('src')).toBe('/files/demo/assets/blockouts/shot-002.preview.mp4?v=2026-12-17T10%3A00%3A00.000Z');
    expect(video.getAttribute('preload')).toBe('metadata');
    video.listeners.get('loadedmetadata')!();
    expect(video.currentTime).toBe(1.5);
    const stop = vi.fn();
    video.listeners.get('click')!({ stopPropagation: stop });
    expect(stop).toHaveBeenCalled();
    expect(video.played).toBe(1);
    const toggle = panel.all().find((node) => node.className === 'sheet-blockout-toggle')!;
    toggle.listeners.get('click')!({ stopPropagation: stop });
    expect(video.getAttribute('src')).toBe('/files/demo/assets/blockouts/shot-002.depth.mp4?v=2026-12-17T10%3A00%3A00.000Z');
    expect(video.getAttribute('data-view')).toBe('control');
    toggle.listeners.get('click')!({ stopPropagation: stop });
    expect(video.getAttribute('src')).toBe('/files/demo/assets/blockouts/shot-002.preview.mp4?v=2026-12-17T10%3A00%3A00.000Z');
    expect(video.getAttribute('data-view')).toBe('preview');
  });

  it('the toggle plays the control video of the blockout\'s type', () => {
    const pose = { ...current, control: current.preview, controlType: 'pose' };
    const body = sheets(card('shot-002', { blockout: pose }));
    const panel = nodes(body).find((node) => node.className === 'sheet-blockout')!;
    const video = panel.all().find((node) => node.tagName === 'VIDEO')!;
    const toggle = panel.all().find((node) => node.className === 'sheet-blockout-toggle')!;
    expect(toggle.text()).toContain('pose');
    toggle.listeners.get('click')!({ stopPropagation: vi.fn() });
    expect(video.getAttribute('src')).toBe('/files/demo/assets/blockouts/shot-002.preview.mp4?v=2026-12-17T10%3A00%3A00.000Z');
    expect(video.played).toBe(1);
  });

  it('a planned blockout without a render says "Blockout not rendered yet" and has no video', () => {
    const body = sheets(card('shot-002', { blockout: { status: 'not-rendered' } }));
    const panel = nodes(body).find((node) => node.className === 'sheet-blockout')!;
    expect(panel.getAttribute('data-blockout')).toBe('not-rendered');
    expect(panel.text()).toContain('Blockout');
    expect(panel.text()).toContain('Blockout not rendered yet');
    expect(panel.all().some((node) => node.tagName === 'VIDEO' || node.className === 'sheet-blockout-toggle')).toBe(false);
  });

  it('a stale blockout render says "Blockout changed since its render" and has no video', () => {
    const body = sheets(card('shot-002', { blockout: { status: 'changed' } }));
    const panel = nodes(body).find((node) => node.className === 'sheet-blockout')!;
    expect(panel.getAttribute('data-blockout')).toBe('changed');
    expect(panel.text()).toContain('Blockout changed since its render');
    expect(panel.all().some((node) => node.tagName === 'VIDEO' || node.className === 'sheet-blockout-toggle')).toBe(false);
  });

  it('a shot without a blockout has no blockout element', () => {
    const body = sheets(card('shot-002'));
    expect(nodes(body).some((node) => node.className.includes('sheet-blockout'))).toBe(false);
    expect(nodes(body).map((node) => node.text()).join('')).not.toContain('Blockout');
  });
});
