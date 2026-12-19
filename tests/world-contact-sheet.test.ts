// The contact sheet's world shots (ST-269): the card data from a workspace whose world shots Meridian's stand-in
// renders, and the tab's module in a small fake document. The fixture's "shot-003" and "shot-007" are world shots of
// the set "hangar" ("Hangar").
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadProject } from '../packages/core/src/index.ts';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { renderContactSheetSvg } from '../packages/cli/src/contact-sheet.ts';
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

// ---- the tab's module ----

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
    expect(all.find((node) => node.tagName === 'IMG')!.getAttribute('src')).toBe(url('review/stills/shot-003.png'));
    const css = await readFile(join(process.cwd(), 'packages/cli/src/board/board.css'), 'utf8');
    expect(css).toMatch(/\.chip\.source-world \{[^}]*color: var\(--world\)/);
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
