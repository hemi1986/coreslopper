// The board's contact sheet (ST-058, RM-ContactSheet): the read model over a project in a temp workspace, its route,
// and the tab's module with a small fake document, as in board-projects.test.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { productionDetail } from '../packages/cli/src/board-production.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A workspace with a copy of projects/demo – its tracked files only, never a local render or asset – whose storyboard has 3 shots. */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-sheet-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  const demo = join(root, 'projects', 'demo');
  const dir = join(ws, 'projects', 'demo');
  await cp(demo, dir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(demo, source).split(sep);
      return !['renders', 'assets', 'audio', '.cache'].includes(rel[0]!) && rel[0] !== 'timing.effective.json';
    },
  });
  for (const folder of ['renders', 'assets', 'audio']) await mkdir(join(dir, folder), { recursive: true });
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  const shots = storyboard.shots.slice(0, 3);
  shots[2]!.end = { type: 'section', id: 'outro', edge: 'end' };
  await writeFile(join(dir, 'storyboard.yaml'), stringify({ ...storyboard, shots }));
  return { ws, dir };
}

async function fileKeyframe(dir: string, shot: string): Promise<void> {
  await mkdir(join(dir, 'assets', 'keyframes'), { recursive: true });
  await writeFile(join(dir, 'assets', 'keyframes', `${shot}.png`), 'png');
}

const prompts = { keyframe: 'a rain-lit street', video: 'the camera drifts' };
const aiClip = { source: 'ai-clip', prompts };
const mixed = { source: 'mixed', prompts, layers: [{ type: 'ai-clip' }, { type: 'motion', component: 'TitleCard' }] };

async function editShots(dir: string, edit: (shots: Array<Record<string, unknown>>) => void): Promise<void> {
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  edit(storyboard.shots);
  await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
}

async function chooseModels(dir: string, choice: Record<string, { provider: string; model: string }>): Promise<void> {
  const config = parse(await readFile(join(dir, 'project.yaml'), 'utf8')) as Record<string, unknown>;
  await writeFile(join(dir, 'project.yaml'), stringify({ ...config, model_choice: choice }));
}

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

const ok = (sheet: ContactSheet) => {
  if (sheet.status !== 'ok') throw new Error(`expected a grid, got ${JSON.stringify(sheet)}`);
  return sheet;
};

describe('the contact sheet read model', () => {
  it('lists every shot in playing order and shows the keyframe only where one is filed', async () => {
    const { dir } = await workspace();
    await fileKeyframe(dir, 'shot-002');
    const sheet = ok(await contactSheet(dir));
    expect(sheet.cards.map((card) => card.id)).toEqual(['shot-001', 'shot-002', 'shot-003']);
    expect(sheet.cards.map((card) => card.keyframe?.path)).toEqual([undefined, 'assets/keyframes/shot-002.png', undefined]);
    expect(sheet.cards[0]).toMatchObject({ source: 'motion', section: 'intro', startSeconds: 0, description: expect.any(String), text: 'NEON RAIN' });
    expect(sheet.cards[0]!.endSeconds).toBe(sheet.cards[1]!.startSeconds);
  });

  it('shows a keyframe filed later on the next read, without a contact-sheet run', async () => {
    const { dir } = await workspace();
    expect(ok(await contactSheet(dir)).cards.some((card) => card.keyframe)).toBe(false);
    await fileKeyframe(dir, 'shot-003');
    expect(ok(await contactSheet(dir)).cards.map((card) => Boolean(card.keyframe))).toEqual([false, false, true]);
  });

  it('has no grid and no error for a project without storyboard.yaml', async () => {
    const { dir } = await workspace();
    await rm(join(dir, 'storyboard.yaml'));
    expect(await contactSheet(dir)).toEqual({ status: 'none' });
  });

  it('shows the validation error of an invalid storyboard instead of a grid', async () => {
    const { dir } = await workspace();
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[1]!.section = 'bridge_9';
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    const sheet = await contactSheet(dir);
    expect(sheet).toMatchObject({ status: 'invalid', scope: 'storyboard' });
    expect(JSON.stringify(sheet)).toContain('bridge_9');
  });

  it('names the project, not the storyboard, when the project around it is invalid', async () => {
    const { dir } = await workspace();
    const config = await readFile(join(dir, 'project.yaml'), 'utf8');
    await writeFile(join(dir, 'project.yaml'), config.replace(/^budget_usd: .*$/m, 'budget_usd: 999'));
    const sheet = await contactSheet(dir);
    expect(sheet).toMatchObject({ status: 'invalid', scope: 'project' });
    expect(JSON.stringify(sheet)).toContain('budget');
  });

  it('an ai-clip card of a project with a clip choice shows that model and provider', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { Object.assign(shots[1]!, aiClip); });
    await chooseModels(dir, { clip: { provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video' } });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.models).toEqual({
      // No keyframe choice: the role's model at the project's provider (mock runs the base model).
      keyframe: { provider: 'mock', model: 'fal-ai/flux-2-pro', override: false },
      clip: { provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video', override: false },
    });
  });

  it('a shot with model_choice.clip shows its own model as an override', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, mixed);
      shots[1]!.model_choice = { clip: { provider: 'mock', model: 'kling/v4/flash/image-to-video' } };
    });
    await chooseModels(dir, { clip: { provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video' } });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.models?.clip).toEqual({ provider: 'mock', model: 'kling/v4/flash/image-to-video', override: true });
    expect(card.models?.keyframe?.override).toBe(false);
  });

  it('a lip-sync shot names its keyframe and lip-sync model, without a project choice; a project without one resolves its tier quality clip', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, aiClip);
      Object.assign(shots[2]!, aiClip);
      shots[2]!.lipSync = { character: 'lead' };
    });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[1]!.models).toEqual({
      keyframe: { provider: 'mock', model: 'fal-ai/flux-2-pro', override: false },
      clip: { provider: 'mock', model: 'kling/v4/image-to-video', override: false },
    });
    expect(Object.keys(cards[2]!.models ?? {})).toEqual(['keyframe', 'lipsync']);
    expect(cards[2]!.models?.lipsync).toEqual({ provider: 'mock', model: 'fal-ai/bytedance/omnihuman/v1.5', override: false });
  });

  it('a motion card and a footage card show no model', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { shots[1]!.source = 'footage'; shots[1]!.asset = 'assets/footage/street.mp4'; });
    await chooseModels(dir, { clip: { provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video' } });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[0]!.source).toBe('motion');
    expect(cards[0]).not.toHaveProperty('models');
    expect(cards[1]).not.toHaveProperty('models');
  });

  it('is served at the project route, and the production view no longer embeds the SVG', async () => {
    const { ws, dir } = await workspace();
    await fileKeyframe(dir, 'shot-002');
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    const answer = await request(handler, '/api/production/projects/demo/contact-sheet');
    expect(answer.status).toBe(200);
    const sheet = ok(JSON.parse(answer.body) as ContactSheet);
    expect(sheet.cards).toHaveLength(3);
    expect((await request(handler, `/files/demo/${sheet.cards[1]!.keyframe!.path}`)).status).toBe(200);
    expect((await request(handler, '/api/production/projects/nope/contact-sheet')).status).toBe(400);
    // The demo still has the storyboard stage's SVG; the production view used to embed it from this field.
    expect(existsSync(join(dir, 'review', 'contact-sheet.svg'))).toBe(true);
    expect(await productionDetail(dir)).not.toHaveProperty('contactSheet');
  });

  it('answers a malformed address with a 400, not a server error', async () => {
    const { ws } = await workspace();
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    const answer = await request(handler, '/api/production/projects/%E0/contact-sheet');
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body)).toEqual({ error: 'malformed address' });
  });

  it('answers an address that is no URL with a 400, not a server error', async () => {
    const { ws } = await workspace();
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    const answer = await request(handler, '//[');
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body)).toEqual({ error: 'malformed address' });
  });
});

// ---- the tab's module ----

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  textContent = '';
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  addEventListener() {}
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.textContent + this.children.map((c) => c.text()).join(''); }
}

interface SheetModule {
  sheetBody(slug: string, sheet: unknown): FakeElement[];
  showContactSheet(slug: string): Promise<void>;
}
let view: SheetModule;
let main: FakeElement;
let responses: Record<string, unknown> = {};

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: (id: string) => (id === 'main' ? main : null),
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async (path: string) => ({ ok: true, statusText: 'OK', json: async () => responses[path] }));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  view = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
});

const card = (id: string, keyframe?: string) => ({
  id, source: 'ai-clip', section: 'verse_1', startSeconds: 4, endSeconds: 8.5, description: `the ${id}`,
  ...(keyframe ? { keyframe: { path: keyframe, modified: '2026-11-28T10:00:00.000Z' } } : {}),
});
const nodes = (body: FakeElement[]) => body.flatMap((node) => [node, ...node.all()]);

describe('the contact sheet tab', () => {
  it('draws one card per shot, the keyframe opening the shot\'s modal (ST-083), a placeholder with the source otherwise', () => {
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [card('shot-001'), card('shot-002', 'assets/keyframes/shot-002.png'), card('shot-003')] });
    const cards = nodes(body).filter((node) => node.className === 'sheet-card');
    expect(cards.map((node) => node.getAttribute('data-shot'))).toEqual(['shot-001', 'shot-002', 'shot-003']);
    const images = nodes(body).filter((node) => node.tagName === 'IMG');
    expect(images).toHaveLength(1);
    expect(images[0]!.getAttribute('src')).toMatch(/^\/files\/demo\/assets\/keyframes\/shot-002\.png\?v=/);
    const link = nodes(body).find((node) => node.tagName === 'A')!;
    expect(link.getAttribute('href')).toBe('#/p/demo/contact-sheet/shot-001');
    const picture = nodes(body).find((node) => node.tagName === 'A' && node.className === 'sheet-frame')!;
    expect(picture.getAttribute('href')).toBe('#/p/demo/contact-sheet/shot-002');
    expect(picture.getAttribute('target')).toBeNull();
    expect(cards[0]!.text()).toContain('AI clip');
    expect(cards[0]!.text()).toContain('0:04.0–0:08.5');
  });

  it('names each purpose\'s model and provider, marks a shot override, and names none on a motion card', () => {
    const clipCard = { ...card('shot-001'), models: {
      keyframe: { provider: 'fal', model: 'fal-ai/flux-2-pro', override: false },
      clip: { provider: 'higgsfield', model: 'bytedance/seedance-2.5/image-to-video', override: true },
    } };
    const motion = { ...card('shot-002'), source: 'motion' };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [clipCard, motion] });
    const cards = nodes(body).filter((node) => node.className === 'sheet-card');
    const lines = cards[0]!.all().filter((node) => node.className === 'sheet-model');
    expect(lines.map((node) => node.getAttribute('data-purpose'))).toEqual(['keyframe', 'clip']);
    expect(lines[0]!.text()).toBe('Keyframe: fal-ai/flux-2-pro · fal');
    expect(lines[1]!.text()).toBe('Clip: bytedance/seedance-2.5/image-to-video · higgsfieldShot override');
    expect(lines[0]!.all().some((node) => node.className === 'chip override')).toBe(false);
    expect(lines[1]!.all().filter((node) => node.className === 'chip override')).toHaveLength(1);
    expect(cards[1]!.all().some((node) => node.className === 'sheet-models')).toBe(false);
  });

  it('says it in German too', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const lib = (await import('../packages/cli/src/board/lib.js')) as { setLang(lang: string | null): void };
    lib.setLang('de');
    try {
      const lipsync = { ...card('shot-001'), models: { lipsync: { provider: 'comfyui', override: true } } };
      const line = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [lipsync] })).find((node) => node.className === 'sheet-model')!;
      expect(line.text()).toBe('Lip-Sync: kein Modell konfiguriert · comfyuiShot-Override');
    } finally {
      lib.setLang('en');
    }
  });

  it('says there is no storyboard yet, or shows the validation error', () => {
    expect(nodes(view.sheetBody('demo', { status: 'none' })).map((node) => node.text()).join('')).toContain('No storyboard yet');
    const invalid = nodes(view.sheetBody('demo', { status: 'invalid', scope: 'storyboard', error: 'storyboard is invalid', details: ['Unknown section "bridge_9"'] }));
    expect(invalid.some((node) => node.className === 'sheet')).toBe(false);
    expect(invalid[0]!.text()).toContain('The storyboard is not valid');
    expect(invalid[0]!.text()).toContain('Unknown section "bridge_9"');
    const project = view.sheetBody('demo', { status: 'invalid', scope: 'project', error: 'state.json budget (20) does not match project.yaml budget_usd (999).', details: [] })[0]!;
    expect(project.text()).not.toContain('The storyboard is not valid');
    expect(project.text()).toContain('because the project is not valid: state.json budget');
  });

  it('opens as a tab of the project page', async () => {
    main = new FakeElement('main');
    responses = {
      '/api/production/projects/demo': { slug: 'demo', title: 'Neon Rain', hasRelease: false },
      '/api/production/projects/demo/contact-sheet': { status: 'ok', durationSeconds: 12, cards: [card('shot-001')] },
    };
    await view.showContactSheet('demo');
    const active = main.all().find((node) => node.className === 'tab active')!;
    expect(active.text()).toBe('Contact sheet');
    expect(main.all().filter((node) => node.className === 'sheet-card')).toHaveLength(1);
  });
});
