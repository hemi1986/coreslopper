// Sending the contact sheet's shot notes as one review round (ST-085): "Send to agent (n notes)" in the contact sheet
// tab, driven through the tab's module with a small fake document, its requests answered by the board's real handler
// over a project in a temp workspace; the round file, the annotated copies, the sent notes, and the round in the tab.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { ReviewRoundSchema } from '../packages/core/src/index.ts';
import { openRoundSummaries } from '../packages/cli/src/board-review.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { decodeImage, encodePng } from '../packages/cli/src/shot-marks-image.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

let ffmpeg = true;
try {
  resolveBinary('ffmpeg');
} catch {
  ffmpeg = false;
}

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const GREY = [90, 90, 90] as const;
/** A 200×100 grey picture as PNG. */
function greyPng(): Buffer {
  const pixels = Buffer.alloc(200 * 100 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([...GREY, 255], i);
  return encodePng(pixels, 200, 100);
}

/**
 * A workspace with a copy of projects/demo – tracked files only – whose shot-004 is an AI clip with a keyframe on disk
 * and whose last shot is called shot-009.
 */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-shot-round-'));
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
  Object.assign(storyboard.shots.find((candidate) => candidate.id === 'shot-004')!, { source: 'ai-clip', prompts: { keyframe: 'rain streaks in neon light', video: 'slow push in' } });
  storyboard.shots.find((candidate) => candidate.id === 'shot-006')!.id = 'shot-009';
  await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
  await mkdir(join(dir, 'assets', 'keyframes'), { recursive: true });
  await writeFile(join(dir, 'assets', 'keyframes', 'shot-004.png'), greyPng());
  return { ws, dir };
}

/** Render rounds 1 and 2 of the project, answered. */
async function renderRounds(dir: string): Promise<void> {
  const rounds = join(dir, 'review', 'rounds');
  await mkdir(rounds, { recursive: true });
  for (const n of [1, 2]) {
    const name = String(n).padStart(3, '0');
    await writeFile(join(rounds, `${name}.json`), JSON.stringify({
      version: 1, round: n, video: '16x9.mp4', fps: 30, submitted_at: '2026-11-20T10:00:00.000Z',
      notes: [{ id: `r${n}`, frame: 30, seconds: 1, time: '00:01.000', shots: ['shot-001'], text: 'earlier' }],
    }));
    await writeFile(join(rounds, `${name}.replies.json`), JSON.stringify({ version: 1, round: n, answered_at: '2026-11-20T11:00:00.000Z', notes: [{ id: `r${n}`, status: 'fixed', reply: 'Done.' }] }));
  }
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
const confirmed: string[] = [];

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('window', { confirm: (text: string) => { confirmed.push(text); return true; } });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: (id: string) => (id === 'main' ? main : main.all().find((node) => node.id === id) ?? null),
    documentElement: new FakeElement('html'),
    body: { contains: () => true },
    addEventListener() {}, removeEventListener() {},
  });
  vi.stubGlobal('location', { hash: '' });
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

/** The contact sheet tab over the real board. */
async function openSheet(): Promise<{ dir: string }> {
  const { ws, dir } = await workspace();
  handler = boardHandler({ root: ws, refresh: async () => undefined });
  main = new FakeElement('main');
  await sheet.showContactSheet('demo');
  return { dir };
}

async function addNote(shot: string, note: Record<string, unknown>): Promise<string> {
  const answer = await call(handler, 'POST', `/api/production/projects/demo/contact-sheet/${shot}/notes`, JSON.stringify({ action: 'add', ...note }));
  expect(answer.status).toBe(200);
  return (JSON.parse(answer.body) as Array<{ id: string }>).at(-1)!.id;
}

async function reload(): Promise<void> {
  main = new FakeElement('main');
  await sheet.showContactSheet('demo');
}

const readJson = async (path: string) => JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown> & { notes: Array<Record<string, unknown>> };

describe('sending the contact sheet\'s shot notes', () => {
  it('ST-085: Every draft shot note goes into one round', async () => {
    const { dir } = await openSheet();
    await renderRounds(dir);
    const first = await addNote('shot-004', { text: 'too dark' });
    const second = await addNote('shot-009', { change: { prompts: { keyframe: 'the city at dawn' } } });
    await reload();
    const button = one('sheet-send');
    expect(button.text()).toBe('Send to agent (2 notes)');
    expect(button.disabled).toBe(false);
    await button.fire('click');

    expect(confirmed.at(-1)).toContain('Send 2 notes');
    const round = await readJson(join(dir, 'review', 'rounds', '003.json'));
    expect(round).toMatchObject({ version: 1, round: 3, source: 'contact-sheet' });
    expect(round).not.toHaveProperty('video');
    expect(round.notes).toEqual([
      { id: first, shot: 'shot-004', section: 'chorus_1', text: 'too dark', image: { path: 'assets/keyframes/shot-004.png', modified: expect.any(String) } },
      { id: second, shot: 'shot-009', section: 'outro', change: { prompts: { keyframe: 'the city at dawn' } } },
    ]);
    const notes = await readJson(join(dir, 'review', 'notes', 'contact-sheet.json'));
    expect(notes.notes.map((note) => [note.id, note.round])).toEqual([[first, 3], [second, 3]]);
    // The sent notes never change.
    const refused = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/shot-004/notes', JSON.stringify({ action: 'update', id: first, text: 'x' }));
    expect([refused.status, refused.body]).toEqual([400, JSON.stringify({ error: 'this note was sent in round 3 and cannot change' })]);
    // The tab shows the round, open, with the command to run; the button has nothing left to send.
    expect(main.text()).toContain('Round 3 is sent. Run in Claude Code:/video-next demo');
    const shown = byClass('sheet-round');
    expect(shown.map((node) => node.getAttribute('data-round'))).toEqual(['3']);
    expect(shown[0]!.text()).toContain('open');
    expect(one('sheet-send').disabled).toBe(true);
    expect(await openRoundSummaries(dir)).toEqual(['round 3 open: 2 note(s) on the contact sheet → review/rounds/003.json, reply in review/rounds/003.replies.json']);
    expect(await validateChangedFile(join(dir, 'review', 'rounds', '003.json'))).toBe('review round');

    // Once answered, the tab shows each reply.
    const replies = join(dir, 'review', 'rounds', '003.replies.json');
    await writeFile(replies, JSON.stringify({ version: 1, round: 3, answered_at: '2026-11-29T12:00:00.000Z', notes: [
      { id: first, status: 'fixed', reply: 'Brightened the keyframe.' }, { id: second, status: 'question', reply: 'Dawn or dusk?' },
    ] }));
    await validateChangedFile(replies);
    await reload();
    const answered = one('sheet-round');
    expect(answered.text()).toContain('answered');
    expect(answered.text()).toContain('Brightened the keyframe.');
    expect(answered.text()).toContain('Dawn or dusk?');
    expect(await openRoundSummaries(dir)).toEqual([]);
  });

  it.skipIf(!ffmpeg)('ST-085: A note with marks gets an annotated copy of its keyframe', async () => {
    const { dir } = await openSheet();
    const marks = [{ x: 0.25, y: 0.5, r: 0.1, text: 'hand has six fingers' }, { x: 0.75, y: 0.5, r: 0.1, text: 'logo is cut off' }];
    const id = await addNote('shot-004', { marks });
    await reload();
    await one('sheet-send').fire('click');

    const round = await readJson(join(dir, 'review', 'rounds', '001.json'));
    const copy = `review/rounds/001/shot-004-${id}.png`;
    expect(round.notes).toEqual([{
      id, shot: 'shot-004', section: 'chorus_1',
      marks: [{ n: 1, ...marks[0] }, { n: 2, ...marks[1] }],
      image: { path: 'assets/keyframes/shot-004.png', modified: expect.any(String) },
      annotated: copy,
    }]);
    expect(await readdir(join(dir, 'review', 'rounds', '001'))).toEqual([`shot-004-${id}.png`]);
    const { pixels, width, height } = await decodeImage(join(dir, copy));
    expect([width, height]).toEqual([200, 100]);
    const at = (x: number, y: number) => [...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 3)];
    // The keyframe stays where nothing is drawn; each mark is a circle with its number in a badge.
    expect(at(100, 50)).toEqual([...GREY]);
    // Mark 1 is centred at 50,50 and mark 2 at 150,50, both with a 20 px radius: the ring passes through x 70 and 170.
    // Each badge sits on its ring's upper left; its digit is 5×7 cells of 2×2 px from 31,29 (mark 1) and 131,29 (mark 2).
    const RED = [255, 45, 85];
    const WHITE = [255, 255, 255];
    const glyphs = [
      { left: 31, ring: [70, 50], centre: [50, 50], rows: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'] },
      { left: 131, ring: [170, 50], centre: [150, 50], rows: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'] },
    ];
    for (const [index, glyph] of glyphs.entries()) {
      expect(at(glyph.ring[0]!, glyph.ring[1]!)).toEqual(RED);
      expect(at(glyph.centre[0]!, glyph.centre[1]!)).toEqual([...GREY]);
      glyph.rows.forEach((row, gy) => {
        [...row].forEach((cell, gx) => {
          for (const [dx, dy] of [[0, 0], [1, 1]]) {
            const pixel = at(glyph.left + gx * 2 + dx!, 29 + gy * 2 + dy!);
            expect([index + 1, gx, gy, pixel]).toEqual([index + 1, gx, gy, cell === '#' ? WHITE : RED]);
          }
        });
      });
    }
    // The keyframe itself is unchanged.
    expect(await readFile(join(dir, 'assets', 'keyframes', 'shot-004.png'))).toEqual(greyPng());
  });

  it('ST-085: Nothing to send', async () => {
    const { dir } = await openSheet();
    const button = one('sheet-send');
    expect(button.text()).toBe('Send to agent (0 notes)');
    expect(button.disabled).toBe(true);
    await button.fire('click');
    expect(one('sheet-send-error').text()).toBe('No draft notes to send.');
    expect(existsSync(join(dir, 'review', 'rounds'))).toBe(false);
    expect(one('sheet-send').disabled).toBe(true);

    const answer = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}');
    expect([answer.status, answer.body]).toEqual([400, JSON.stringify({ error: 'No draft notes to send.' })]);
    expect(existsSync(join(dir, 'review', 'rounds'))).toBe(false);
    await reload();
    expect(one('sheet-send').disabled).toBe(true);
  });

  it('leaves a sent note out of the next round; a draft whose shot left the storyboard alone is nothing to send', async () => {
    const { dir } = await openSheet();
    await addNote('shot-004', { text: 'first' });
    expect((await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}')).status).toBe(200);
    const later = await addNote('shot-009', { text: 'second' });
    const sent = JSON.parse((await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}')).body) as { round: number; notes: Array<{ id: string }> };
    expect([sent.round, sent.notes.map((note) => note.id)]).toEqual([2, [later]]);

    await addNote('shot-009', { text: 'third' });
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots.find((candidate) => candidate.id === 'shot-009')!.id = 'shot-006';
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    const refused = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}');
    expect([refused.status, refused.body]).toEqual([400, JSON.stringify({ error: 'No draft notes to send.' })]);
    expect(existsSync(join(dir, 'review', 'rounds', '003.json'))).toBe(false);
    expect(existsSync(join(dir, 'review', 'rounds', '003'))).toBe(false);
    // The tab counts only drafts it can send.
    await reload();
    expect(one('sheet-send').text()).toBe('Send to agent (0 notes)');
    expect(one('sheet-send').disabled).toBe(true);
  });

  it('skips drafts whose shot left the storyboard, keeps them as drafts, and names their shots', async () => {
    const { dir } = await openSheet();
    const kept = await addNote('shot-004', { text: 'too dark' });
    const orphan = await addNote('shot-009', { text: 'gone' });
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots.find((candidate) => candidate.id === 'shot-009')!.id = 'shot-006';
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    await reload();
    expect(one('sheet-send').text()).toBe('Send to agent (1 note)');
    const before = (await readJson(join(dir, 'review', 'notes', 'contact-sheet.json'))).notes.find((note) => note.id === orphan);
    await one('sheet-send').fire('click');

    const round = await readJson(join(dir, 'review', 'rounds', '001.json'));
    expect(round.notes.map((note) => note.id)).toEqual([kept]);
    const notes = (await readJson(join(dir, 'review', 'notes', 'contact-sheet.json'))).notes;
    expect(notes.find((note) => note.id === orphan)).toEqual(before);
    expect(one('sheet-send-skipped').text()).toBe('Skipped notes on shot-009: the shot is no longer in the storyboard.');

    await addNote('shot-004', { text: 'again' });
    const answer = JSON.parse((await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}')).body) as { round: number; skipped: string[]; message: string };
    expect(answer).toMatchObject({ round: 2, skipped: ['shot-009'], message: 'Skipped notes on shot-009: the shot is no longer in the storyboard.' });
  });

  it('refuses a note id that would name a file outside the round folder, and writes nothing', async () => {
    const { dir } = await openSheet();
    await addNote('shot-004', { marks: [{ x: 0.5, y: 0.5, r: 0.1, text: 'here' }] });
    const path = join(dir, 'review', 'notes', 'contact-sheet.json');
    const file = await readJson(path);
    const hostile = 'x/../../../assets/keyframes/shot-004';
    file.notes[0]!.id = hostile;
    await writeFile(path, JSON.stringify(file));
    const keyframe = await readFile(join(dir, 'assets', 'keyframes', 'shot-004.png'));
    const before = await readdir(join(dir, 'assets', 'keyframes'));
    const refused = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}');
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('cannot name a file');
    expect(existsSync(join(dir, 'review', 'rounds'))).toBe(false);
    expect(await readdir(join(dir, 'assets', 'keyframes'))).toEqual(before);
    expect(await readFile(join(dir, 'assets', 'keyframes', 'shot-004.png'))).toEqual(keyframe);
    expect(existsSync(join(dir, 'assets', 'keyframes', 'shot-004.png.png'))).toBe(false);
    expect((await readJson(path)).notes[0]!.round).toBeUndefined();
  });

  it('refuses marks on a shot whose picture is gone, without writing a round', async () => {
    const { dir } = await openSheet();
    await addNote('shot-004', { marks: [{ x: 0.5, y: 0.5, r: 0.1, text: 'here' }] });
    await rm(join(dir, 'assets', 'keyframes', 'shot-004.png'));
    const refused = await call(handler, 'POST', '/api/production/projects/demo/contact-sheet/send', '{}');
    expect([refused.status, refused.body]).toEqual([400, JSON.stringify({ error: 'shot-004 has no keyframe or still for the marks of its note.' })]);
    expect(existsSync(join(dir, 'review', 'rounds', '001.json'))).toBe(false);
    const notes = await readJson(join(dir, 'review', 'notes', 'contact-sheet.json'));
    expect(notes.notes[0]!.round).toBeUndefined();
  });

  it('accepts a round without a video only from the contact sheet', () => {
    const shotNote = { id: 'n1', shot: 'shot-004', section: 'chorus_1', text: 'x' };
    expect(ReviewRoundSchema.safeParse({ version: 1, round: 1, source: 'contact-sheet', submitted_at: 'now', notes: [shotNote] }).success).toBe(true);
    expect(ReviewRoundSchema.safeParse({ version: 1, round: 1, submitted_at: 'now', notes: [shotNote] }).success).toBe(false);
    expect(ReviewRoundSchema.safeParse({ version: 1, round: 1, source: 'render', submitted_at: 'now', notes: [shotNote] }).success).toBe(false);
    expect(ReviewRoundSchema.safeParse({ version: 1, round: 1, source: 'contact-sheet', video: '16x9.mp4', fps: 30, submitted_at: 'now', notes: [shotNote] }).success).toBe(false);
    expect(ReviewRoundSchema.safeParse({ version: 1, round: 1, source: 'contact-sheet', submitted_at: 'now', notes: [{ ...shotNote, marks: [{ n: 1, x: 0.5, y: 0.5, r: 0.1, text: 'm' }] }] }).success).toBe(false);
  });
});
