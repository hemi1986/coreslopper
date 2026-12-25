// The board's contact sheet (ST-058, RM-ContactSheet): the read model over a project in a temp workspace, its route,
// and the tab's module with a small fake document, as in board-projects.test.ts.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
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
      return !['renders', 'assets', 'audio', '.cache'].includes(rel[0]!) && !rel[0]!.startsWith('timing.effective.json');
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

async function fileAsset(dir: string, path: string, bytes: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), bytes);
}

/** A generation: its output file on disk and its line appended to assets/manifest.jsonl, as GenerationRunner writes them. */
async function generated(
  dir: string,
  line: { provider: string; model: string; file: string; bytes: string; status?: string; operation?: string; references?: string[] },
): Promise<void> {
  await fileAsset(dir, line.file, line.bytes);
  const record = {
    operation: line.operation ?? 'imageToVideo', provider: line.provider, model: line.model, seed: 1,
    references: line.references ?? [], files: line.status === 'failed' ? [] : [line.file], status: line.status ?? 'ok',
  };
  await appendFile(join(dir, 'assets', 'manifest.jsonl'), `${JSON.stringify(record)}\n`);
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

  it('an ai-clip card of a project with a video choice shows that model and provider', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { Object.assign(shots[1]!, aiClip); });
    await chooseModels(dir, { video: { provider: 'fal', model: 'seedance-2.5' } });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.models).toEqual({
      // No image choice: the mock's text-to-image default, which stands in for fal's.
      image: { provider: 'mock', model: 'flux-2-pro', label: 'FLUX.2 [pro]', operation: 'text_to_image', override: false },
      video: { provider: 'fal', model: 'seedance-2.5', label: 'Seedance 2.5 (1080p)', operation: 'image_to_video', override: false },
    });
  });

  it('a shot with model_choice.video shows its own model as an override', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, mixed);
      shots[1]!.model_choice = { video: { provider: 'mock', model: 'kling-4-flash' } };
    });
    await chooseModels(dir, { video: { provider: 'fal', model: 'seedance-2.5' } });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.models?.video).toEqual({ provider: 'mock', model: 'kling-4-flash', label: 'Kling 4 Flash (720p)', operation: 'image_to_video', override: true });
    expect(card.models?.image?.override).toBe(false);
  });

  it('a lip-sync shot names its image and lip-sync model; a project without a choice resolves the defaults', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, aiClip);
      Object.assign(shots[2]!, aiClip);
      shots[2]!.lipSync = { character: 'lead' };
    });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[1]!.models).toEqual({
      image: { provider: 'mock', model: 'flux-2-pro', label: 'FLUX.2 [pro]', operation: 'text_to_image', override: false },
      video: { provider: 'mock', model: 'kling-4', label: 'Kling 4 (1080p)', operation: 'image_to_video', override: false },
    });
    expect(Object.keys(cards[2]!.models ?? {})).toEqual(['image', 'lipsync']);
    expect(cards[2]!.models?.lipsync).toEqual({ provider: 'mock', model: 'omnihuman-1.5', label: 'OmniHuman 1.5', operation: 'lipsync', override: false });
  });

  it('a clip with a manifest line shows the model that made it, whatever the project chose', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { Object.assign(shots[1]!, aiClip); });
    await chooseModels(dir, { video: { provider: 'fal', model: 'seedance-2.5' } });
    await fileAsset(dir, 'assets/clips/shot-002.mp4', 'clip bytes');
    await generated(dir, { provider: 'comfyui', model: 'h3-max', file: 'assets/video/image_to_video/quality/aaaa-0.mp4', bytes: 'clip bytes' });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.used).toEqual({ video: { provider: 'comfyui', model: 'h3-max', label: 'MiniMax H3 Max' } });
    // The plan stays what the project chose: the modal's model rows start from it.
    expect(card.models?.video).toMatchObject({ provider: 'fal', model: 'seedance-2.5', override: false });
  });

  it('without a manifest line for the asset the card shows only the planned model', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { Object.assign(shots[1]!, aiClip); });
    await fileKeyframe(dir, 'shot-002');
    await fileAsset(dir, 'assets/clips/shot-002.mp4', 'clip bytes');
    // A line for another file, and a failed one: neither made the clip.
    await generated(dir, { provider: 'comfyui', model: 'h3-max', file: 'assets/video/other-0.mp4', bytes: 'other bytes' });
    await generated(dir, { provider: 'comfyui', model: 'ltx-i2v', file: 'assets/video/same-0.mp4', bytes: 'clip bytes', status: 'failed' });
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card).not.toHaveProperty('used');
    expect(card.models?.video?.model).toBe('kling-4');
  });

  it('with two lines for the same asset the latest wins, and a restore pass names the clip\'s model', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, aiClip);
      Object.assign(shots[2]!, aiClip);
      shots[2]!.asset = 'assets/clips/shot-003_upscaled.mp4';
    });
    await fileAsset(dir, 'assets/keyframes/shot-002.png', 'keyframe bytes');
    await generated(dir, { provider: 'comfyui', model: 'qwen-t2i', file: 'assets/image/keyframe/a-0.png', bytes: 'keyframe bytes' });
    await generated(dir, { provider: 'fal', model: 'fal-ai/flux-2-pro', file: 'assets/image/keyframe/b-0.png', bytes: 'keyframe bytes' });
    await fileAsset(dir, 'assets/clips/shot-003_upscaled.mp4', 'restored bytes');
    // A clip a graph made that the catalog no longer lists keeps the graph's name.
    await generated(dir, { provider: 'comfyui', model: 'pika-h3-flf2va', file: 'assets/video/c-0.mp4', bytes: 'raw clip' });
    await generated(dir, { provider: 'comfyui', model: 'seedvr2', file: 'assets/video/c-up.mp4', bytes: 'restored bytes', operation: 'upscaleVideo', references: ['assets/video/c-0.mp4'] });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[1]!.used).toEqual({ image: { provider: 'fal', model: 'fal-ai/flux-2-pro', label: 'FLUX.2 [pro]' } });
    expect(cards[2]!.used).toEqual({ video: { provider: 'comfyui', model: 'pika-h3-flf2va' } });
  });

  it("a card names the shot's camera shot by name, and others leave it out", async () => {
    const { dir } = await workspace();
    await writeFile(join(dir, 'characters.yaml'), stringify({
      version: 1,
      characters: [{ id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' }],
    }));
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, { ...aiClip, cameraShot: 'dolly-zoom', refs: { characters: ['mara'] } });
    });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[1]!.cameraShot).toBe('dolly zoom');
    expect(cards[0]).not.toHaveProperty('cameraShot');
  });

  it('a card marks a hard shot with its reason, and others leave it out', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => {
      Object.assign(shots[1]!, { ...aiClip, hard: true, hard_reason: 'three people in a wide shot' });
    });
    const cards = ok(await contactSheet(dir)).cards;
    expect(cards[1]!.hard).toEqual({ reason: 'three people in a wide shot' });
    expect(cards[0]).not.toHaveProperty('hard');
  });

  it('a motion card and a footage card show no model', async () => {
    const { dir } = await workspace();
    await editShots(dir, (shots) => { shots[1]!.source = 'footage'; shots[1]!.asset = 'assets/footage/street.mp4'; });
    await chooseModels(dir, { video: { provider: 'fal', model: 'seedance-2.5' } });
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

  it('names each group\'s model and provider, marks a shot override, and names none on a motion card', () => {
    const clipCard = { ...card('shot-001'), models: {
      image: { provider: 'fal', model: 'flux-2-pro', label: 'FLUX.2 [pro]', operation: 'text_to_image', override: false },
      video: { provider: 'higgsfield', model: 'seedance-2.5', label: 'Seedance 2.5 (1080p)', operation: 'image_to_video', override: true },
    } };
    const motion = { ...card('shot-002'), source: 'motion' };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [clipCard, motion] });
    const cards = nodes(body).filter((node) => node.className === 'sheet-card');
    const lines = cards[0]!.all().filter((node) => node.className === 'sheet-model');
    expect(lines.map((node) => node.getAttribute('data-purpose'))).toEqual(['image', 'video']);
    // Without a manifest line (ST-093) both are planned, and say so.
    expect(lines[0]!.text()).toBe('Keyframe: FLUX.2 [pro] · falplanned');
    expect(lines[1]!.text()).toBe('Clip: Seedance 2.5 (1080p) · higgsfieldplannedShot override');
    expect(lines[0]!.all().some((node) => node.className === 'chip override')).toBe(false);
    expect(lines[1]!.all().filter((node) => node.className === 'chip override')).toHaveLength(1);
    expect(cards[1]!.all().some((node) => node.className === 'sheet-models')).toBe(false);
  });

  it('shows the model that made an asset without the planned chip, the planned one with it', () => {
    const shot = { ...card('shot-001'),
      models: {
        image: { provider: 'comfyui', model: 'qwen-image', label: 'Qwen Image 2.1 Turbo', operation: 'text_to_image', override: false },
        video: { provider: 'comfyui', model: 'ltx-2.5', label: 'LTX 2.5 (draft)', operation: 'image_to_video', override: true },
      },
      used: { video: { provider: 'comfyui', model: 'h3-max', label: 'MiniMax H3 Max' } },
    };
    const lines = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [shot] })).filter((node) => node.className === 'sheet-model');
    expect(lines.map((node) => [node.getAttribute('data-purpose'), node.getAttribute('data-state'), node.text()])).toEqual([
      ['image', 'planned', 'Keyframe: Qwen Image 2.1 Turbo · comfyuiplanned'],
      ['video', 'used', 'Clip: MiniMax H3 Max · comfyui'],
    ]);
    expect(lines[1]!.all().some((node) => node.className.startsWith('chip'))).toBe(false);
  });

  it('says it in German too', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const lib = (await import('../packages/cli/src/board/lib.js')) as { setLang(lang: string | null): void };
    lib.setLang('de');
    try {
      const lipsync = { ...card('shot-001'), models: { lipsync: { provider: 'comfyui', operation: 'lipsync', override: true } } };
      const line = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [lipsync] })).find((node) => node.className === 'sheet-model')!;
      expect(line.text()).toBe('Lip-Sync: kein Modell konfiguriert · comfyuigeplantShot-Override');
      const used = { ...card('shot-001'), models: { video: { provider: 'comfyui', model: 'ltx-2.5', operation: 'image_to_video', override: false } }, used: { video: { provider: 'comfyui', model: 'pika-h3-flf2va' } } };
      const usedLine = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [used] })).find((node) => node.className === 'sheet-model')!;
      expect(usedLine.text()).toBe('Clip: pika-h3-flf2va · comfyui');
    } finally {
      lib.setLang('en');
    }
  });

  it('groups the shots of a post-credits scene under their heading, after the song\'s', () => {
    const scene = { ...card('shot-003'), section: 'after', postCredits: true };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 192, cards: [card('shot-001'), card('shot-002'), scene] });
    const grids = nodes(body).filter((node) => node.className === 'sheet');
    expect(grids.map((grid) => grid.children.map((child) => child.getAttribute('data-shot')))).toEqual([['shot-001', 'shot-002'], ['shot-003']]);
    const heading = nodes(body).find((node) => node.className.includes('sheet-scene'))!;
    expect(heading.text()).toBe('Post-Credits Scene');
    expect(body.indexOf(heading)).toBe(body.indexOf(grids[1]!) - 1);
    // A music video without a scene has one grid and no heading.
    const plain = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [card('shot-001')] }));
    expect(plain.some((node) => node.className.includes('sheet-scene'))).toBe(false);
  });

  it('marks a Short opener\'s tile with "Short opener" and leaves the others alone', () => {
    const opener = { ...card('shot-001'), shortOpener: true };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [opener, card('shot-002')] });
    const marks = nodes(body).filter((node) => node.className.includes('short-opener'));
    expect(marks.map((node) => node.text())).toEqual(['Short opener']);
  });

  it("names a shot's camera shot on its card and leaves the others alone", () => {
    const camera = { ...card('shot-001'), cameraShot: 'dolly zoom' };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [camera, card('shot-002')] });
    const marks = nodes(body).filter((node) => node.className.includes('camera-shot'));
    expect(marks.map((node) => node.text())).toEqual(['Camera shot: dolly zoom']);
  });

  it('names the scene in German, on the sheet and on the project card', async () => {
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const lib = (await import('../packages/cli/src/board/lib.js')) as { setLang(lang: string | null): void };
    // @ts-expect-error the board's page modules are plain JS without type declarations
    const production = (await import('../packages/cli/src/board/production.js')) as { postCreditsLabel(value: unknown): string | null };
    expect(production.postCreditsLabel({ seconds: 12.04 })).toBe('Post-Credits Scene · 12 s');
    expect(production.postCreditsLabel({})).toBe('Post-Credits Scene');
    expect(production.postCreditsLabel(undefined)).toBeNull();
    lib.setLang('de');
    try {
      expect(production.postCreditsLabel({ seconds: 12 })).toBe('Post-Credits-Szene · 12 s');
      const scene = { ...card('shot-001'), postCredits: true };
      const heading = nodes(view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [scene] })).find((node) => node.className.includes('sheet-scene'))!;
      expect(heading.text()).toBe('Post-Credits-Szene');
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

// ---- guide frames (ST-238) ----

/** shot-002 (verse_1, 3 s long) as an AI clip with guide frames 1 s and 2.5 s after its start. */
async function guideFrames(dir: string): Promise<void> {
  const at = (offset: number) => ({ type: 'section', id: 'verse_1', edge: 'start', offset });
  await editShots(dir, (shots) => {
    Object.assign(shots[1]!, aiClip, { guideFrames: [{ at: at(1), prompt: 'a turn' }, { at: at(2.5), prompt: 'a look back' }] });
  });
}

const MODIFIED = '2026-12-18T10:00:00.000Z';
const filedGuide = (n: number, afterStartSeconds: number) => ({
  afterStartSeconds, image: { path: `assets/keyframes/shot-002.guide-${n}.png`, modified: MODIFIED },
});

describe('the contact sheet guide frames', () => {
  it("names two filed guide frames in storyboard order, each with its seconds after the shot's start", async () => {
    const { dir } = await workspace();
    await guideFrames(dir);
    await fileAsset(dir, 'assets/keyframes/shot-002.guide-2.png', 'png');
    await fileAsset(dir, 'assets/keyframes/shot-002.guide-1.png', 'png');
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.guideFrames).toEqual([
      { afterStartSeconds: expect.closeTo(1, 6), image: { path: 'assets/keyframes/shot-002.guide-1.png', modified: expect.any(String) } },
      { afterStartSeconds: expect.closeTo(2.5, 6), image: { path: 'assets/keyframes/shot-002.guide-2.png', modified: expect.any(String) } },
    ]);
  });

  it('shows the label "Guide frames" and both images after the keyframe, each with its seconds to one decimal', () => {
    const shot = { ...card('shot-002', 'assets/keyframes/shot-002.png'), guideFrames: [filedGuide(1, 2), filedGuide(2, 3.96)] };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [shot] });
    const figure = nodes(body).find((node) => node.className === 'sheet-card')!;
    const panel = figure.children[1]!;
    expect(panel.className).toBe('sheet-guides');
    expect(panel.text()).toContain('Guide frames');
    expect(figure.all().filter((node) => node.tagName === 'IMG').map((node) => node.getAttribute('src'))).toEqual(
      ['shot-002.png', 'shot-002.guide-1.png', 'shot-002.guide-2.png']
        .map((name, index) => `/files/demo/assets/keyframes/${name}?v=${encodeURIComponent(index ? MODIFIED : '2026-11-28T10:00:00.000Z')}&w=480`),
    );
    expect(panel.all().filter((node) => node.className === 'sheet-guide').map((node) => node.text())).toEqual(['2.0 s', '4.0 s']);
  });

  it('keeps a guide frame whose image is not filed, without an image', async () => {
    const { dir } = await workspace();
    await guideFrames(dir);
    await fileAsset(dir, 'assets/keyframes/shot-002.guide-2.png', 'png');
    const card = ok(await contactSheet(dir)).cards[1]!;
    expect(card.guideFrames).toEqual([
      { afterStartSeconds: expect.closeTo(1, 6) },
      { afterStartSeconds: expect.closeTo(2.5, 6), image: { path: 'assets/keyframes/shot-002.guide-2.png', modified: expect.any(String) } },
    ]);
  });

  it('says a guide frame is not generated yet, by its number, with its seconds', () => {
    const shot = { ...card('shot-002'), guideFrames: [filedGuide(1, 1), { afterStartSeconds: 2.5 }] };
    const body = view.sheetBody('demo', { status: 'ok', durationSeconds: 12, cards: [shot] });
    const guides = nodes(body).filter((node) => node.className === 'sheet-guide');
    expect(guides[0]!.text()).toBe('1.0 s');
    expect(guides[1]!.text()).toBe('Guide frame 2 not generated yet2.5 s');
    expect(guides[1]!.all().some((node) => node.tagName === 'IMG')).toBe(false);
  });

  it('has no guide frame field and no guide frame element for a shot without guide frames, even with a filed image', async () => {
    const { dir } = await workspace();
    await fileAsset(dir, 'assets/keyframes/shot-002.guide-1.png', 'png');
    const sheet = ok(await contactSheet(dir));
    expect(sheet.cards.every((entry) => !('guideFrames' in entry))).toBe(true);
    const body = view.sheetBody('demo', sheet);
    expect(nodes(body).some((node) => node.className.includes('sheet-guide'))).toBe(false);
    expect(nodes(body).map((node) => node.text()).join('')).not.toContain('Guide frame');
  });

  it('serves a filed guide frame image through the project file route', async () => {
    const { ws, dir } = await workspace();
    await fileAsset(dir, 'assets/keyframes/shot-002.guide-1.png', 'png');
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    expect((await request(handler, '/files/demo/assets/keyframes/shot-002.guide-1.png')).status).toBe(200);
    expect((await request(handler, '/files/demo/assets/keyframes/shot-002.guide-2.png')).status).toBe(404);
  });
});
