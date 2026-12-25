// The contact sheet's world shots (ST-269): the card data from a workspace whose world shots Meridian's stand-in
// renders, and the tab's module in a small fake document. The fixture's "shot-003" and "shot-007" are world shots of
// the set "hangar" ("Hangar").
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { loadProject } from '../packages/core/src/index.ts';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { shotDetail, type ShotDetail } from '../packages/cli/src/board-shot-detail.ts';
import { renderContactSheetSvg } from '../packages/cli/src/contact-sheet.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { renderWorldShots } from '../packages/cli/src/world-render.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

const workspaces: { root: string }[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

const ok = (sheet: ContactSheet) => {
  if (sheet.status !== 'ok') throw new Error(`expected a grid, got ${JSON.stringify(sheet)}`);
  return sheet;
};

const cardsOf = async (target: WorldRenderWorkspace) => ok(await contactSheet(target.projectDir, target.root)).cards;
const cardOf = async (target: WorldRenderWorkspace, shot: string) => (await cardsOf(target)).find((card) => card.id === shot)!;

async function put(target: WorldRenderWorkspace, path: string, content: string): Promise<void> {
  await mkdir(join(target.file(path), '..'), { recursive: true });
  await writeFile(target.file(path), content);
}

/** `world render` with a stand-in for Meridian. */
const render = (target: WorldRenderWorkspace, options: { draft?: boolean } = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

const WORLD_SHOTS = ['shot-003', 'shot-007'];
/** Every world shot's card data, by shot. */
const worldCards = async (target: WorldRenderWorkspace) =>
  (await cardsOf(target)).filter((entry) => entry.source === 'world').map((entry) => ({ id: entry.id, world: entry.world }));
const clip = (shot: string, orientation: '16x9' | '9x16') => ({ path: `assets/worlds/${shot}.${orientation}.mp4`, modified: expect.any(String) });
const rendered = (state: string, orientation: '16x9' | '9x16' = '16x9') =>
  WORLD_SHOTS.map((id) => ({ id, world: { setName: 'Hangar', state, clip: clip(id, orientation) } }));

describe('the card data of a world shot', () => {
  it('is not rendered and names no clip before a world render', async () => {
    const target = await workspace();

    expect(await worldCards(target)).toEqual(WORLD_SHOTS.map((id) => ({ id, world: { setName: 'Hangar', state: 'not-rendered' } })));
  });

  it('is a draft, with the clip of the master\'s orientation, after a draft', async () => {
    const target = await workspace();
    await render(target, { draft: true });

    expect(await worldCards(target)).toEqual(rendered('draft'));
  });

  it('is current after a final world render', async () => {
    const target = await workspace();
    await render(target);

    expect(await worldCards(target)).toEqual(rendered('current'));
  });

  it('is changed once a world direction changes', async () => {
    const target = await workspace();
    await render(target);
    await target.direction('shot-003', { target: 'deck' });

    expect(await worldCards(target)).toEqual(rendered('changed'));
  });

  it('names the 9:16 clip when the master format is portrait', async () => {
    const target = await workspace({ formats: { master: [1080, 1920], derivatives: [[1920, 1080]] } });
    await render(target);

    expect(await worldCards(target)).toEqual(rendered('current', '9x16'));
  });

  it('is changed, not an error, when what it would be rendered from cannot be read', async () => {
    const target = await workspace();
    await render(target);
    await writeFile(join(target.root, 'config', 'defaults.yaml'), 'meridian: nonsense\n');

    expect(await worldCards(target)).toEqual(rendered('changed'));
  });

  it('is read from the board\'s workspace, so the board\'s route shows a final world render as current', async () => {
    const target = await workspace();
    // Another final quality than the repository's: only the workspace's own makes this render current.
    const defaults = join(target.root, 'config', 'defaults.yaml');
    const config = parse(await readFile(defaults, 'utf8')) as { meridian: { samples: number } };
    config.meridian.samples += 1;
    await writeFile(defaults, stringify(config));
    await render(target);

    const handler = boardHandler({ root: target.root, refresh: async () => undefined });
    const slug = target.projectDir.split(sep).at(-1)!;
    const sheet = JSON.parse((await request(handler, `/api/production/projects/${slug}/contact-sheet`)).body) as ContactSheet;

    expect(ok(sheet).cards.filter((entry) => entry.world).map((entry) => entry.world!.state)).toEqual(['current', 'current']);
  });
});

describe('a world shot\'s details', () => {
  const detailOf = async (target: WorldRenderWorkspace, shot: string) => {
    const detail = await shotDetail(target.projectDir, shot, target.root);
    if (detail.status !== 'ok') throw new Error(`expected a shot, got ${JSON.stringify(detail)}`);
    return detail;
  };
  const both = (shot: string) => (['16x9', '9x16'] as const).map((orientation) => ({ orientation, ...clip(shot, orientation) }));

  it('name both clips and the world direction\'s note', async () => {
    const target = await workspace();
    await render(target);

    const detail = await detailOf(target, 'shot-003');

    expect(detail.world).toEqual({ clips: both('shot-003'), note: 'The door rises.' });
    expect(detail.card.world).toMatchObject({ setName: 'Hangar', state: 'current' });
  });

  it('name only the clips that are there', async () => {
    const target = await workspace({ formats: { master: [1920, 1080] } });
    await render(target);

    expect((await detailOf(target, 'shot-007')).world!.clips).toEqual(both('shot-007').slice(0, 1));
  });

  it.each([
    ['there is no world direction', undefined],
    ['the world direction has no note', 'target: door\n'],
    ['the world direction is no mapping', 'just words\n'],
    ['the world direction is not YAML', 'target: [door\n'],
  ])('have no note when %s', async (_case, content) => {
    const target = await workspace({ directions: {} });
    if (content !== undefined) await target.direction('shot-003', content);

    expect((await detailOf(target, 'shot-003')).world).toEqual({ clips: [] });
  });

  it('come from the board\'s route', async () => {
    const target = await workspace();
    await render(target);
    const handler = boardHandler({ root: target.root, refresh: async () => undefined });
    const slug = target.projectDir.split(sep).at(-1)!;

    const detail = JSON.parse((await request(handler, `/api/production/projects/${slug}/contact-sheet/shot-003`)).body) as ShotDetail;

    expect(detail).toMatchObject({ card: { world: { state: 'current' } }, world: { note: 'The door rises.' } });
    expect((await request(handler, `/files/${slug}/assets/worlds/shot-003.9x16.mp4`)).status).toBe(200);
  });
});

describe('a project without world shots', () => {
  it("has no world data on its cards or in a shot's details, even beside a left-over world render", async () => {
    const target = await workspace({ worldShots: [], directions: {} });
    await put(target, 'assets/worlds/shot-003.16x9.mp4', 'left over');

    const cards = await cardsOf(target);
    const detail = await shotDetail(target.projectDir, 'shot-003', target.root);

    expect(cards.map((entry) => entry.source)).toEqual(['ai-clip', 'ai-clip', 'ai-clip', 'ai-clip', 'ai-clip']);
    expect(JSON.stringify(cards)).not.toContain('world');
    expect(detail.status).toBe('ok');
    expect(detail).not.toHaveProperty('world');
    expect(detail).not.toHaveProperty('card.world');
  });
});

// ---- the tab's module ----

async function request(handler: ReturnType<typeof boardHandler>, address: string): Promise<{ status: number; body: string }> {
  const req = Object.assign(Readable.from([]), { method: 'GET', url: address, headers: { host: '127.0.0.1:4000' } });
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

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event?: unknown) => void>();
  className = '';
  textContent = '';
  played = 0;
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  removeAttribute(name: string) { this.attributes.delete(name); }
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

interface SheetModule {
  sheetBody(slug: string, sheet: unknown): FakeElement[];
  shotModal(slug: string, detail: unknown): FakeElement;
}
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

const MODIFIED = '2026-12-19T10:00:00.000Z';
const file = (path: string) => ({ path, modified: MODIFIED });
const url = (path: string) => `/files/demo/${path}?v=2026-12-19T10%3A00%3A00.000Z`;

const card = (extra: Record<string, unknown> = {}) => ({
  id: 'shot-003', source: 'world', section: 'scene', startSeconds: 6, endSeconds: 10, description: 'The hangar door rises.', ...extra,
});
const nodes = (body: FakeElement[]) => body.flatMap((node) => [node, ...node.all()]);
const sheetNodes = (cardValue: Record<string, unknown>) => nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [cardValue] }));
const byClass = (all: FakeElement[], name: string) => all.filter((node) => node.className.split(' ').includes(name));

describe('the contact sheet world card', () => {
  it('names the set of a world shot by its name and shows its still, not a keyframe left from another source', async () => {
    const target = await workspace();
    await put(target, 'assets/keyframes/shot-003.png', 'keyframe');
    await put(target, 'review/stills/shot-003.png', 'still');

    const world = await cardOf(target, 'shot-003');

    expect(world.source).toBe('world');
    expect(world.world?.setName).toBe('Hangar');
    expect(world.still?.path).toBe('review/stills/shot-003.png');
    expect(world.keyframe).toBeUndefined();
    expect(await cardOf(target, 'shot-001')).not.toHaveProperty('world');
  });

  it('shows the source "World" in a chip of its own colour, the set name and the still', async () => {
    const all = sheetNodes(card({ still: file('review/stills/shot-003.png'), world: { setName: 'Hangar', state: 'not-rendered' } }));

    expect(byClass(all, 'source-world').map((node) => node.text())).toEqual(['World']);
    expect(byClass(all, 'sheet-set').map((node) => node.text())).toEqual(['Hangar']);
    expect(all.find((node) => node.tagName === 'IMG')!.getAttribute('src')).toBe(url('review/stills/shot-003.png') + '&w=480');
    const css = await readFile(join(process.cwd(), 'packages/cli/src/board/board.css'), 'utf8');
    expect(css).toMatch(/\.chip\.source-world \{[^}]*color: var\(--world\)/);
  });

  it.each([
    ['not-rendered', 'not rendered'],
    ['changed', 'changed'],
    ['draft', 'draft'],
  ])('shows the chip of a %s world render: "%s"', (state, words) => {
    const all = sheetNodes(card({ world: { setName: 'Hangar', state } }));

    expect(byClass(all, 'world-state').map((node) => [node.getAttribute('data-state'), node.text()])).toEqual([[state, words]]);
  });

  it('shows no chip for a current final world render', () => {
    const all = sheetNodes(card({ world: { setName: 'Hangar', state: 'current' } }));

    expect(byClass(all, 'world-state')).toEqual([]);
  });

  const world = (extra: Record<string, unknown> = {}) => ({ setName: 'Hangar', state: 'current', ...extra });
  const still = file('review/stills/shot-003.png');
  const played = file('assets/worlds/shot-003.16x9.mp4');

  it('plays the clip on a click on the still, without opening the shot', () => {
    const all = sheetNodes(card({ still, world: world({ clip: played }) }));
    const video = all.find((node) => node.tagName === 'VIDEO')!;

    expect([video.getAttribute('src'), video.getAttribute('poster')]).toEqual([url(played.path), url(still.path) + '&w=480']);
    expect(video.getAttribute('preload')).toBe('none');
    expect(byClass(all, 'still').map((node) => node.text())).toEqual(['Still']);

    const stop = vi.fn();
    video.listeners.get('click')!({ stopPropagation: stop });
    expect(stop).toHaveBeenCalled();
    expect(video.played).toBe(1);
    // The mark "Still" does not stay over the playing clip.
    expect(byClass(all, 'still')[0]!.getAttribute('hidden')).toBe('');
  });

  it('shows the clip itself while there is no still yet', () => {
    const video = sheetNodes(card({ world: world({ clip: played }) })).find((node) => node.tagName === 'VIDEO')!;

    expect([video.getAttribute('src'), video.getAttribute('poster'), video.getAttribute('preload')]).toEqual([url(played.path), null, 'metadata']);
  });

  it('shows the still, the pending card, and no video without a clip', () => {
    const all = sheetNodes(card({ still, world: world({ state: 'not-rendered' }) }));

    expect(all.some((node) => node.tagName === 'VIDEO')).toBe(false);
    expect(all.find((node) => node.tagName === 'IMG')!.getAttribute('src')).toBe(url(still.path) + '&w=480');
  });

  const detail = (worldDetail: Record<string, unknown>) => ({
    status: 'ok',
    card: card({ still, world: world({ state: 'draft', clip: played }) }),
    prompts: {},
    notes: [],
    catalog: {},
    world: worldDetail,
  });
  const modalNodes = (worldDetail: Record<string, unknown>) => nodes([view.shotModal('demo', detail(worldDetail))]);

  it('shows both clips and the world direction\'s note in the shot detail, and no prompts', () => {
    const clips = [
      { orientation: '16x9', ...played },
      { orientation: '9x16', ...file('assets/worlds/shot-003.9x16.mp4') },
    ];
    const all = modalNodes({ clips, note: 'The door rises.' });

    const videos = all.filter((node) => node.tagName === 'VIDEO');
    expect(videos.map((node) => node.getAttribute('src'))).toEqual([url(played.path), url('assets/worlds/shot-003.9x16.mp4')]);
    expect(videos.every((node) => node.getAttribute('controls') === '')).toBe(true);
    expect(byClass(all, 'shot-world-orientation').map((node) => node.text())).toEqual(['16:9', '9:16']);
    expect(byClass(all, 'shot-world-note').map((node) => node.text())).toEqual(['The door rises.']);
    expect(byClass(all, 'world-state').map((node) => node.text())).toEqual(['draft']);
    expect(byClass(all, 'sheet-set').map((node) => node.text())).toEqual(['Hangar']);
    expect(byClass(all, 'shot-prompts')).toEqual([]);
  });

  it('says "no clip filed yet" in the shot detail without a clip, and shows no note without one', () => {
    const all = modalNodes({ clips: [] });

    expect(all.some((node) => node.tagName === 'VIDEO')).toBe(false);
    expect(byClass(all, 'shot-world')[0]!.text()).toContain('no clip filed yet');
    expect(byClass(all, 'shot-world-note')).toEqual([]);
  });

  it('shows nothing of the feature on a card or in a modal of another source', () => {
    const other = card({ source: 'ai-clip', still: undefined });
    const all = [...sheetNodes(other), ...nodes([view.shotModal('demo', { status: 'ok', card: other, prompts: {}, notes: [], catalog: {} })])];

    expect(all.filter((node) => /world/.test(node.className))).toEqual([]);
    expect(all.map((node) => node.textContent).join(' ')).not.toContain('World');
    expect(byClass(all, 'shot-prompts')).toHaveLength(1);
  });

  it('gives a world shot a colour of its own on the SVG contact sheet', async () => {
    const project = await loadProject(join(process.cwd(), 'projects/demo'));
    const colourOf = (source: 'motion' | 'ai-clip' | 'footage' | 'mixed' | 'world') => {
      const shot = { ...project.storyboard!.shots[0]!, source, guideFrames: undefined, startSeconds: 0, endSeconds: 2, startFrame: 0, endFrame: 60, durationInFrames: 60 };
      return /<rect width="\d+" height="5" rx="2.5" fill="(#\w+)"/.exec(renderContactSheetSvg('T', 12, undefined, [shot], project.style!))![1]!.toLowerCase();
    };

    const others = [colourOf('motion'), colourOf('ai-clip'), colourOf('footage'), colourOf('mixed')];
    expect(others).not.toContain(colourOf('world'));
  });
});
