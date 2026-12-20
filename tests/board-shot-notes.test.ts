// Shot notes in the shot modal (ST-084): the modal's notes panel – marks drawn on the keyframe, a comment per mark,
// edited prompts and models – driven through the contact sheet's module with a small fake document, its requests
// answered by the board's real handler over a project in a temp workspace.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A workspace with a copy of projects/demo – tracked files only – whose shot-004 is an AI clip with a keyframe on disk. */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-shot-notes-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  const demo = join(root, 'projects', 'demo');
  const dir = join(ws, 'projects', 'demo');
  await cp(demo, dir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(demo, source).split(sep);
      return !['renders', 'assets', 'audio', '.cache', 'review'].includes(rel[0]!) && !rel[0]!.startsWith('timing.effective.json');
    },
  });
  for (const folder of ['renders', 'assets', 'audio']) await mkdir(join(dir, folder), { recursive: true });
  const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
  const shot = storyboard.shots.find((candidate) => candidate.id === 'shot-004')!;
  Object.assign(shot, { source: 'ai-clip', prompts: { keyframe: 'rain streaks in neon light', video: 'slow push in' } });
  await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
  await mkdir(join(dir, 'assets', 'keyframes'), { recursive: true });
  await writeFile(join(dir, 'assets', 'keyframes', 'shot-004.png'), 'png');
  return { ws, dir };
}

type Handler = ReturnType<typeof boardHandler>;
const BOARD = { host: '127.0.0.1:4000', origin: 'http://127.0.0.1:4000', 'content-type': 'application/json' };

async function call(handler: Handler, method: string, url: string, payload?: string): Promise<{ status: number; body: string }> {
  const req = Object.assign(Readable.from(payload === undefined ? [] : [Buffer.from(payload)]), { method, url, headers: method === 'GET' ? { host: BOARD.host } : BOARD });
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

// ---- a small fake document ----

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  attributes = new Map<string, string>();
  listeners = new Map<string, Array<(event: unknown) => unknown>>();
  className = '';
  textContent = '';
  value = '';
  src = '';
  disabled = false;
  classList = {
    toggle: (name: string, on?: boolean) => {
      const names = new Set(this.className.split(' ').filter(Boolean));
      if (on ?? !names.has(name)) names.add(name); else names.delete(name);
      this.className = [...names].join(' ');
    },
    contains: (name: string) => this.className.split(' ').includes(name),
    add: (name: string) => this.classList.toggle(name, true),
    remove: (name: string) => this.classList.toggle(name, false),
  };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { for (const child of this.children) child.parent = null; this.children = []; this.textContent = ''; }
  get id() { return this.attributes.get('id') ?? ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); if (name === 'src') this.src = String(value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(name: string, listener: (event: unknown) => unknown) { this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]); }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) { child.parent = this; this.children.push(child); }
    else this.textContent += child.data;
    return child;
  }
  replaceChildren(...children: FakeElement[]) { this.innerHTML = ''; for (const child of children) this.appendChild(child); }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; } }
  querySelector(selector: string) { return this.all().find((node) => node.tagName === selector.toUpperCase()) ?? null; }
  getBoundingClientRect() { return { left: 100, top: 50, width: 400, height: 200 }; }
  setPointerCapture() {}
  focus() {}
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.textContent + this.children.map((c) => c.text()).join(''); }
  /** Fire an event: every listener of it, awaited. */
  async fire(name: string, event: Record<string, unknown> = {}) {
    for (const listener of this.listeners.get(name) ?? []) await listener({ currentTarget: this, target: this, preventDefault() {}, ...event });
  }
}

interface SheetModule { showContactSheet(slug: string, shot?: string): Promise<void> }
let sheet: SheetModule;
let main: FakeElement;
let handler: Handler;
const location = { hash: '' };

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: (id: string) => (id === 'main' ? main : main.all().find((node) => node.id === id) ?? null),
    documentElement: new FakeElement('html'),
    body: { contains: () => true },
    addEventListener() {}, removeEventListener() {},
  });
  vi.stubGlobal('location', location);
  vi.stubGlobal('fetch', async (path: string, options?: { method?: string; body?: string }) => {
    const answer = await call(handler, options?.method ?? 'GET', path, options?.body);
    return { ok: answer.status < 400, status: answer.status, statusText: String(answer.status), json: async () => JSON.parse(answer.body) as unknown };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  sheet = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
});

const byClass = (name: string, within: FakeElement = main) => within.all().filter((node) => node.className.split(' ').includes(name));
const one = (name: string, within: FakeElement = main) => {
  const [node] = byClass(name, within);
  if (!node) throw new Error(`no .${name} in the page`);
  return node;
};

/** Open shot-004's modal over the real board. */
async function openModal(): Promise<{ dir: string }> {
  const { ws, dir } = await workspace();
  handler = boardHandler({ root: ws, refresh: async () => undefined });
  main = new FakeElement('main');
  await sheet.showContactSheet('demo', 'shot-004');
  return { dir };
}

/** Drag on the keyframe from one point to another, in client pixels; the keyframe sits at 100,50 with 400×200. */
async function drag(from: [number, number], to: [number, number]) {
  const canvas = one('shot-canvas');
  await canvas.fire('pointerdown', { clientX: from[0], clientY: from[1], pointerId: 1, button: 0 });
  await canvas.fire('pointermove', { clientX: to[0], clientY: to[1], pointerId: 1 });
  await canvas.fire('pointerup', { clientX: to[0], clientY: to[1], pointerId: 1 });
}

async function type(node: FakeElement, value: string) {
  node.value = value;
  await node.fire('input');
}

const contactNotes = async (dir: string) => JSON.parse(await readFile(join(dir, 'review', 'notes', 'contact-sheet.json'), 'utf8')) as {
  video?: string;
  notes: Array<Record<string, unknown>>;
};

describe('shot notes in the shot modal', () => {
  it('ST-084: Marks are numbered in the order they are drawn', async () => {
    const { dir } = await openModal();
    const storyboard = await readFile(join(dir, 'storyboard.yaml'), 'utf8');
    await drag([200, 100], [240, 100]);
    await drag([400, 200], [420, 200]);
    const marks = byClass('shot-mark');
    expect(marks.map((mark) => mark.getAttribute('data-mark'))).toEqual(['1', '2']);
    expect(byClass('shot-mark-circle').map((circle) => circle.text())).toEqual(['1', '2']);
    await type(one('shot-mark-text', marks[0]), 'hand has six fingers');
    await type(one('shot-mark-text', marks[1]), 'logo is cut off');
    await one('shot-note-add').fire('click');

    const file = await contactNotes(dir);
    expect(file.video).toBeUndefined();
    expect(file.notes).toHaveLength(1);
    expect(file.notes[0]).toMatchObject({
      shot: 'shot-004',
      marks: [
        { n: 1, x: 0.25, y: 0.25, r: 0.1, text: 'hand has six fingers' },
        { n: 2, x: 0.75, y: 0.75, r: 0.05, text: 'logo is cut off' },
      ],
    });
    expect(file.notes[0]!.round).toBeUndefined();
    expect(await readFile(join(dir, 'storyboard.yaml'), 'utf8')).toBe(storyboard);
    // The editor is empty again and the draft is listed with its marks; the card counts it.
    expect(byClass('shot-mark')).toHaveLength(0);
    expect(one('shot-notes').text()).toContain('1 hand has six fingers');
    const grid = JSON.parse((await call(handler, 'GET', '/api/production/projects/demo/contact-sheet')).body) as { cards: Array<{ id: string; drafts?: number }> };
    expect(grid.cards.find((card) => card.id === 'shot-004')!.drafts).toBe(1);
  });

  it('ST-084: A prompt edit becomes a change of the note', async () => {
    const { dir } = await openModal();
    const video = one('shot-prompt-edit', byClass('shot-prompt').find((node) => node.getAttribute('data-prompt') === 'video')!);
    expect(video.value).toBe('slow push in');
    await type(video, 'fast whip pan to the left');
    await one('shot-note-add').fire('click');

    const file = await contactNotes(dir);
    expect(file.notes).toHaveLength(1);
    expect(file.notes[0]).toMatchObject({ shot: 'shot-004', change: { prompts: { video: 'fast whip pan to the left' } } });
    expect(file.notes[0]!.change).not.toHaveProperty('prompts.keyframe');
    expect(file.notes[0]!.change).not.toHaveProperty('model_choice');
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<{ id: string; prompts?: { video?: string } }> };
    expect(storyboard.shots.find((shot) => shot.id === 'shot-004')!.prompts!.video).toBe('slow push in');
    // The modal shows the change as a draft diff.
    expect(one('shot-notes').text()).toContain('slow push in');
    expect(one('shot-notes').text()).toContain('fast whip pan to the left');
  });

  it('trims a prompt change, limits it to 4000 characters, and drops one equal to the shot\'s prompt', async () => {
    const { dir } = await openModal();
    const post = (body: unknown) => call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify(body));
    const error = (answer: { body: string }) => (JSON.parse(answer.body) as { error: string }).error;
    const long = await post({ action: 'add', change: { prompts: { video: ` ${'x'.repeat(4001)} ` } } });
    expect(long.status).toBe(400);
    expect(error(long)).toBe('prompts.video takes at most 4000 characters');
    const same = await post({ action: 'add', change: { prompts: { video: '  slow push in \n' } } });
    expect(same.status).toBe(400);
    expect(error(same)).toBe('Write a note, draw a mark, or change the prompt or model.');
    expect((await post({ action: 'add', text: 'tighter', change: { prompts: { video: ' slow push in ' } } })).status).toBe(200);
    expect((await post({ action: 'add', change: { prompts: { video: '  fast whip pan  ' } } })).status).toBe(200);
    const notes = (await contactNotes(dir)).notes;
    expect(notes[0]).not.toHaveProperty('change');
    expect(notes[1]!.change).toEqual({ prompts: { video: 'fast whip pan' } });

    // The modal compares trimmed values: padding the shot's prompt is no change.
    const video = one('shot-prompt-edit', byClass('shot-prompt').find((node) => node.getAttribute('data-prompt') === 'video')!);
    await type(video, '  slow push in  ');
    await type(one('shot-note-text'), 'a bit darker');
    await one('shot-note-add').fire('click');
    expect((await contactNotes(dir)).notes[2]).not.toHaveProperty('change');
  });

  it('ST-084: A model outside the catalog is rejected', async () => {
    const { dir } = await openModal();
    const answer = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({
      action: 'add', change: { model_choice: { video: { provider: 'fal', model: 'unknown/model' } } },
    }));
    expect(answer.status).toBe(400);
    expect((JSON.parse(answer.body) as { error: string }).error).toContain('fal has no video model "unknown/model"');
    expect(existsSync(join(dir, 'review', 'notes', 'contact-sheet.json'))).toBe(false);

    // The same through the modal: the edits stay.
    await drag([200, 100], [240, 100]);
    await type(one('shot-mark-text'), 'too dark');
    const prompt = one('shot-prompt-edit', byClass('shot-prompt').find((node) => node.getAttribute('data-prompt') === 'video')!);
    await type(prompt, 'fast whip pan to the left');
    const row = byClass('shot-model-choice').find((node) => node.getAttribute('data-purpose') === 'video')!;
    const provider = one('shot-model-provider', row);
    provider.value = 'fal';
    await provider.fire('change');
    const model = one('shot-model-model', row);
    model.value = 'unknown/model';
    await model.fire('change');
    await one('shot-note-add').fire('click');

    expect(one('shot-note-error').text()).toContain('fal has no video model "unknown/model"');
    expect(existsSync(join(dir, 'review', 'notes', 'contact-sheet.json'))).toBe(false);
    expect(byClass('shot-mark')).toHaveLength(1);
    expect(one('shot-mark-text').value).toBe('too dark');
    expect(prompt.value).toBe('fast whip pan to the left');
    expect(provider.value).toBe('fal');
    expect(model.value).toBe('unknown/model');
  });

  it('the model rows list the whole catalog of a provider, its default preselected', async () => {
    await openModal();
    const row = (purpose: string) => byClass('shot-model-choice').find((node) => node.getAttribute('data-purpose') === purpose)!;
    const options = (node: FakeElement) => node.children.map((option) => [option.getAttribute('value'), option.textContent]);
    const clip = row('video');
    const clipProvider = one('shot-model-provider', clip);
    clipProvider.value = 'comfyui';
    await clipProvider.fire('change');
    const clipModel = one('shot-model-model', clip);
    expect(options(clipModel)).toEqual([
      ['minimax-h3-pika', 'MiniMax H3 + Pika Flex (minimax-h3-pika)'],
      // One model, one option per preset, its default preset first.
      ['minimax-h3-max\tturbo', 'MiniMax H3 Max · turbo (minimax-h3-max)'],
      ['minimax-h3-max\tfast', 'MiniMax H3 Max · fast (minimax-h3-max)'],
      ['minimax-h3-max\tdraft', 'MiniMax H3 Max · draft (minimax-h3-max)'],
      ['minimax-h3-max\tpika', 'MiniMax H3 Max · Pika Flex, 1 MP (minimax-h3-max)'],
      ['minimax-h3-max\tquality', 'MiniMax H3 Max · quality (minimax-h3-max)'],
      ['minimax-h3-max\tplain', 'MiniMax H3 Max · plain H3, 20 steps (minimax-h3-max)'],
      ['minimax-h3', 'MiniMax H3 (local) (minimax-h3)'],
      ['ltx-2.5', 'LTX 2.5 (draft) (ltx-2.5)'],
      ['ltx-2.5-quality', 'LTX 2.5 (quality) (ltx-2.5-quality)'],
      ['wan-2.2', 'Wan 2.2 (no sound) (wan-2.2)'],
      ['seedvr2', 'SeedVR2 restore (seedvr2)'],
    ]);
    expect(clipModel.value).toBe('minimax-h3-pika');
    const keyframe = row('image');
    const keyframeProvider = one('shot-model-provider', keyframe);
    keyframeProvider.value = 'comfyui';
    await keyframeProvider.fire('change');
    const keyframeModel = one('shot-model-model', keyframe);
    expect(options(keyframeModel).map(([value]) => value)).toEqual(['ideogram-4.6', 'qwen-image', 'qwen-image-quality', 'ideogram-4.6-quality', 'minimax-h3-image']);
    expect(keyframeModel.value).toBe('ideogram-4.6');
  });

  it('ST-084: An empty note is rejected', async () => {
    const { dir } = await openModal();
    await type(one('shot-note-text'), '   ');
    await one('shot-note-add').fire('click');
    expect(one('shot-note-error').text()).toContain('Write a note, draw a mark, or change the prompt or model.');
    expect(existsSync(join(dir, 'review', 'notes', 'contact-sheet.json'))).toBe(false);
    expect(one('shot-note-text').value).toBe('   ');
    // The drawn marks are still in the modal: none were drawn for this note, and none went away.
    expect(byClass('shot-mark')).toHaveLength(0);
    expect(byClass('shot-mark-circle')).toHaveLength(0);
    // Marks drawn without a comment carry nothing either; the refusal keeps them, numbered as drawn.
    await drag([200, 100], [240, 100]);
    await drag([300, 150], [320, 150]);
    await one('shot-note-add').fire('click');
    expect(one('shot-note-error').text()).toContain('Mark 1 needs a comment.');
    expect(existsSync(join(dir, 'review', 'notes', 'contact-sheet.json'))).toBe(false);
    expect(byClass('shot-mark').map((mark) => mark.getAttribute('data-mark'))).toEqual(['1', '2']);
    expect(byClass('shot-mark-circle').map((circle) => circle.text())).toEqual(['1', '2']);

    const answer = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({ action: 'add', text: '  ', marks: [], change: {} }));
    expect(answer.status).toBe(400);
    expect((JSON.parse(answer.body) as { error: string }).error).toBe('Write a note, draw a mark, or change the prompt or model.');
  });

  it('refuses marks without a comment and keeps the drawn marks in the modal', async () => {
    const { dir } = await openModal();
    await drag([200, 100], [240, 100]);
    await drag([300, 150], [310, 150]);
    await type(one('shot-mark-text', byClass('shot-mark')[0]), 'too dark');
    await one('shot-note-add').fire('click');
    expect(one('shot-note-error').text()).toContain('Mark 2 needs a comment.');
    expect(existsSync(join(dir, 'review', 'notes', 'contact-sheet.json'))).toBe(false);
    expect(byClass('shot-mark').map((mark) => mark.getAttribute('data-mark'))).toEqual(['1', '2']);
  });

  it('changes and deletes a draft shot note; a sent one never changes', async () => {
    const { dir } = await openModal();
    const url = '/api/production/projects/demo/contact-sheet/shot-004/notes';
    const added = JSON.parse((await call(handler, 'POST', url, JSON.stringify({ action: 'add', text: ' too dark ' }))).body) as Array<{ id: string; text: string }>;
    expect(added.map((note) => note.text)).toEqual(['too dark']);
    const id = added[0]!.id;
    const changed = JSON.parse((await call(handler, 'POST', url, JSON.stringify({ action: 'update', id, marks: [{ x: 0.5, y: 0.5, r: 0.2, text: 'here' }] }))).body) as Array<Record<string, unknown>>;
    expect(changed[0]).toMatchObject({ id, marks: [{ n: 1, text: 'here' }] });
    expect(changed[0]).not.toHaveProperty('text');
    const file = await contactNotes(dir);
    file.notes[0]!.round = 3;
    await writeFile(join(dir, 'review', 'notes', 'contact-sheet.json'), JSON.stringify(file));
    const refused = await call(handler, 'POST', url, JSON.stringify({ action: 'delete', id }));
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('sent in round 3');
    const second = JSON.parse((await call(handler, 'POST', url, JSON.stringify({ action: 'add', text: 'again' }))).body) as Array<{ id: string }>;
    const left = JSON.parse((await call(handler, 'POST', url, JSON.stringify({ action: 'delete', id: second[1]!.id }))).body) as Array<{ id: string }>;
    expect(left.map((note) => note.id)).toEqual([id]);
  });

  it('refuses a tenth mark, a shot outside the storyboard, and a body that is not a JSON object, with a 400', async () => {
    await openModal();
    const url = '/api/production/projects/demo/contact-sheet/shot-004/notes';
    const marks = Array.from({ length: 10 }, (_, i) => ({ x: 0.1, y: 0.1, r: 0.05, text: `m${i}` }));
    const tooMany = await call(handler, 'POST', url, JSON.stringify({ action: 'add', marks }));
    expect([tooMany.status, tooMany.body]).toEqual([400, JSON.stringify({ error: 'A note takes at most 9 marks.' })]);
    const outside = await call(handler, 'POST', url, JSON.stringify({ action: 'add', marks: [{ x: 1.5, y: 0.1, r: 0.05, text: 'x' }] }));
    expect(outside.status).toBe(400);
    const unknown = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-999/notes', JSON.stringify({ action: 'add', text: 'x' }));
    expect([unknown.status, unknown.body]).toEqual([400, JSON.stringify({ error: 'shot-999 is not in the storyboard' })]);
    for (const payload of ['{"action":', 'null', '[]', '"add"']) expect((await call(handler, 'POST', url, payload)).status).toBe(400);
    expect((await call(handler, 'POST', url, JSON.stringify({ action: 'add', change: { prompts: { video: 7 } } }))).status).toBe(400);
    for (const provider of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const answer = await call(handler, 'POST', url, JSON.stringify({ action: 'add', change: { model_choice: { video: { provider, model: 'x' } } } }));
      expect([provider, answer.status]).toEqual([provider, 400]);
      expect(answer.body).toContain(`${provider} offers no video model`);
    }
  });

  it('removing a mark renumbers the rest, and the card shows the shot\'s draft notes', async () => {
    await openModal();
    await drag([200, 100], [240, 100]);
    await drag([300, 150], [320, 150]);
    await drag([400, 200], [420, 200]);
    await type(one('shot-mark-text', byClass('shot-mark')[2]), 'third');
    await one('shot-mark-remove', byClass('shot-mark')[0]).fire('click');
    expect(byClass('shot-mark').map((mark) => mark.getAttribute('data-mark'))).toEqual(['1', '2']);
    expect(one('shot-mark-text', byClass('shot-mark')[1]).value).toBe('third');
    expect(byClass('shot-mark-circle').map((circle) => circle.text())).toEqual(['1', '2']);
    main = new FakeElement('main');
    await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({ action: 'add', text: 'x' }));
    await sheet.showContactSheet('demo');
    const card = byClass('sheet-card').find((node) => node.getAttribute('data-shot') === 'shot-004')!;
    expect(one('notes', card).text()).toBe('1 note');
  });

  it('keeps a render named like the shot notes out of the review view', async () => {
    const { dir } = await openModal();
    await writeFile(join(dir, 'renders', 'contact-sheet.mp4'), 'mp4');
    const refused = await call(handler, 'POST', '/api/review/demo/notes', JSON.stringify({ video: 'contact-sheet.mp4', action: 'add', seconds: 1, text: 'x' }));
    expect(refused.status).toBe(400);
    await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({ action: 'add', text: 'x' }));
    const review = JSON.parse((await call(handler, 'GET', '/api/review/demo')).body) as { renders: Array<{ name: string }> };
    expect(review.renders.map((render) => render.name)).not.toContain('contact-sheet.mp4');
  });

  it('a broken contact-sheet.json is named relative to the project, never by its absolute path', async () => {
    const { dir } = await openModal();
    await mkdir(join(dir, 'review', 'notes'), { recursive: true });
    await writeFile(join(dir, 'review', 'notes', 'contact-sheet.json'), '{"video":"contact-sheet.mp4","notes":[]}');
    const detail = JSON.parse((await call(handler, 'GET', '/api/production/projects/demo/contact-sheet/shot-004')).body) as { notesError?: string };
    expect(detail.notesError).toContain('review/notes/contact-sheet.json');
    expect(detail.notesError).not.toContain(dir);
    const refused = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({ action: 'add', text: 'x' }));
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('review/notes/contact-sheet.json');
    expect(refused.body).not.toContain(dir);
  });
});
