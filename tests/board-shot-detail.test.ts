// A shot's modal on the contact sheet (ST-083): the details read model over a project in a temp workspace, its route,
// the modal in the tab's module with a small fake document, and the shot links of the review view's notes.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { shotDetail, type ShotDetail } from '../packages/cli/src/board-shot-detail.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

/** A workspace with a copy of projects/demo – its tracked files only – whose storyboard has 3 shots, shot-002 an AI clip. */
async function workspace(): Promise<{ ws: string; dir: string }> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-shot-'));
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
  Object.assign(shots[1]!, { source: 'ai-clip', prompts: { keyframe: 'a rain-lit street', video: 'the camera drifts' } });
  await writeFile(join(dir, 'storyboard.yaml'), stringify({ ...storyboard, shots }));
  return { ws, dir };
}

async function file(dir: string, path: string, content = 'x'): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

const attempt = (n: number, extra: Record<string, unknown>) => ({ n, file: `assets/clips/attempts/shot-002-a${n}.mp4`, seed: 2001 + n, provider: 'comfyui', ...extra });

/** shot-002's clip item with three attempts, the second passed and filed, plus the manifest lines that made them. */
async function threeAttempts(dir: string, entry: Record<string, unknown> = {}): Promise<void> {
  const references = ['assets/keyframes/shot-002.png'];
  await file(dir, 'assets/queue.json', JSON.stringify({
    version: 1,
    items: [{
      id: 'clip:shot-002', kind: 'clip', out: 'assets/clips/shot-002.mp4', review: { shot: 'shot-002' }, status: 'passed', attempt: 3,
      item: { operation: 'imageToVideo', role: 'video.image_to_video.quality', prompt: 'the camera drifts', references },
      attempts: [
        attempt(1, { verdict: 'fail', score: 4, issues: ['melting hands'], fix_operation: { type: 'edit', edit: 'mask', box: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } } }),
        attempt(2, { verdict: 'pass', score: 8, issues: [] }),
        attempt(3, { provider: 'fal', verdict: 'fail', score: 6, issues: ['wrong face'] }),
      ],
      ...entry,
    }],
  }));
  for (const n of [1, 2, 3]) await file(dir, `assets/clips/attempts/shot-002-a${n}.mp4`);
  await file(dir, 'assets/clips/shot-002.mp4');
  const line = (seed: number, provider: string, model: string, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ operation: 'imageToVideo', provider, model, seed, references, status: 'ok', files: [], ...extra });
  await file(dir, 'assets/manifest.jsonl', [
    line(2002, 'comfyui', 'ltx-2'),
    line(2003, 'comfyui', 'wan-2.2'),
    // The restore pass carries the clip's seed; another shot's clip has the same seed and provider.
    line(2003, 'comfyui', 'seedvr2', { operation: 'upscaleVideo' }),
    line(2003, 'comfyui', 'other-shot-model', { references: ['assets/keyframes/shot-001.png'] }),
    'not json',
    line(2004, 'fal', 'kling/v4/image-to-video'),
    '',
  ].join('\n'));
}

const ok = (detail: ShotDetail) => {
  if (detail.status !== 'ok') throw new Error(`expected a shot, got ${JSON.stringify(detail)}`);
  return detail;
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

describe('a shot\'s details', () => {
  it('an AI shot with three attempts has its filed clip and the three attempts, the filed one marked', async () => {
    const { dir } = await workspace();
    await threeAttempts(dir);
    const detail = ok(await shotDetail(dir, 'shot-002'));
    expect(detail.card).toMatchObject({ id: 'shot-002', source: 'ai-clip', section: expect.any(String), description: expect.any(String) });
    expect(detail.card.models).toHaveProperty('video');
    expect(detail.clip?.filed?.path).toBe('assets/clips/shot-002.mp4');
    expect(detail.clip?.attempts.map((a) => [a.n, a.filed])).toEqual([[1, false], [2, true], [3, false]]);
    expect(detail.clip?.attempts[0]!.file?.path).toBe('assets/clips/attempts/shot-002-a1.mp4');
  });

  it('an attempt has its score, verdict, provider and the model from the manifest', async () => {
    const { dir } = await workspace();
    await threeAttempts(dir);
    const attempts = ok(await shotDetail(dir, 'shot-002')).clip!.attempts;
    expect(attempts.map(({ n, score, verdict, provider, model }) => ({ n, score, verdict, provider, model }))).toEqual([
      { n: 1, score: 4, verdict: 'fail', provider: 'comfyui', model: 'ltx-2' },
      { n: 2, score: 8, verdict: 'pass', provider: 'comfyui', model: 'wan-2.2' },
      { n: 3, score: 6, verdict: 'fail', provider: 'fal', model: 'kling/v4/image-to-video' },
    ]);
  });

  it('an attempt shows the repair its verdict named', async () => {
    const { dir } = await workspace();
    await threeAttempts(dir);
    const attempts = ok(await shotDetail(dir, 'shot-002')).clip!.attempts;
    expect(attempts[0]!.fix).toMatchObject({ type: 'edit', edit: 'mask' });
    expect(attempts[1]!.fix).toBeUndefined();
  });

  it('pairs attempts of a replaced item that repeat seed, provider and reference with the manifest lines in order', async () => {
    const { dir } = await workspace();
    // `queue add --replace` starts the seeds again: a1 and a3 share seed 2002; the model changed in between.
    await threeAttempts(dir, { attempts: [attempt(1, { seed: 2002 }), attempt(2, { seed: 2003 }), attempt(3, { seed: 2002 })] });
    const references = ['assets/keyframes/shot-002.png'];
    const line = (seed: number, model: string) => JSON.stringify({ operation: 'imageToVideo', provider: 'comfyui', model, seed, references, status: 'ok', files: [] });
    await file(dir, 'assets/manifest.jsonl', [line(2002, 'ltx-2'), line(2003, 'wan-2.2'), line(2002, 'kling-local')].join('\n'));
    expect(ok(await shotDetail(dir, 'shot-002')).clip!.attempts.map((a) => [a.n, a.model])).toEqual([[1, 'ltx-2'], [2, 'wan-2.2'], [3, 'kling-local']]);
    // A cache hit wrote a second line for seed 2002: the counts no longer line up, so neither attempt guesses.
    await file(dir, 'assets/manifest.jsonl', [line(2002, 'ltx-2'), line(2003, 'wan-2.2'), line(2002, 'kling-local'), line(2002, 'kling-local')].join('\n'));
    expect(ok(await shotDetail(dir, 'shot-002')).clip!.attempts.map((a) => [a.n, a.model])).toEqual([[1, undefined], [2, 'wan-2.2'], [3, undefined]]);
  });

  it('treats a manifest line whose references are no list as no match, and the route still answers', async () => {
    const { ws, dir } = await workspace();
    await threeAttempts(dir);
    await file(dir, 'assets/manifest.jsonl', [
      JSON.stringify({ operation: 'imageToVideo', provider: 'comfyui', model: 'ltx-2', seed: 2002, references: 'assets/keyframes/shot-002.png', status: 'ok' }),
      JSON.stringify({ operation: 'imageToVideo', provider: 'comfyui', model: 'wan-2.2', seed: 2003, references: ['assets/keyframes/shot-002.png'], status: 'ok' }),
    ].join('\n'));
    const answer = await request(boardHandler({ root: ws, refresh: async () => undefined }), '/api/production/projects/demo/contact-sheet/shot-002');
    expect(answer.status).toBe(200);
    expect(ok(JSON.parse(answer.body) as ShotDetail).clip!.attempts.map((a) => a.model)).toEqual([undefined, 'wan-2.2', undefined]);
  });

  it('leaves out a file from queue.json that lies outside the project', async () => {
    const { ws, dir } = await workspace();
    await threeAttempts(dir, { out: '../outside.mp4', attempts: [attempt(1, { file: '../outside.mp4' }), attempt(2, { file: '/etc/hostname' })] });
    await writeFile(join(ws, 'projects', 'outside.mp4'), 'x');
    const clip = ok(await shotDetail(dir, 'shot-002')).clip!;
    expect(clip.filed).toBeUndefined();
    expect(clip.attempts.map((a) => a.file)).toEqual([undefined, undefined]);
  });

  it('marks the attempt the user accepted, and none while nothing is filed', async () => {
    const { dir } = await workspace();
    await threeAttempts(dir, { note: 'accepted attempt 3: the face reads fine' });
    expect(ok(await shotDetail(dir, 'shot-002')).clip!.attempts.filter((a) => a.filed).map((a) => a.n)).toEqual([3]);
    await threeAttempts(dir, { status: 'needs-fix' });
    expect(ok(await shotDetail(dir, 'shot-002')).clip!.attempts.some((a) => a.filed)).toBe(false);
  });

  it('an AI shot without a queue item has no attempts, and no filed clip until one is on disk', async () => {
    const { dir } = await workspace();
    expect(ok(await shotDetail(dir, 'shot-002')).clip).toEqual({ attempts: [] });
  });

  it('a motion shot has its still and no clip, and says it has no prompt', async () => {
    const { dir } = await workspace();
    await file(dir, 'review/stills/shot-001.png');
    const detail = ok(await shotDetail(dir, 'shot-001'));
    expect(detail.card.still?.path).toBe('review/stills/shot-001.png');
    expect(detail).not.toHaveProperty('clip');
    expect(detail.prompts).toEqual({});
    expect(ok(await shotDetail(dir, 'shot-002')).prompts).toEqual({ keyframe: 'a rain-lit street', video: 'the camera drifts' });
  });

  it('a shot that is not in the storyboard is unknown', async () => {
    const { dir } = await workspace();
    expect(await shotDetail(dir, 'shot-999')).toEqual({ status: 'unknown', shot: 'shot-999' });
  });

  it('is served at the shot\'s route, and the stills route stays a POST', async () => {
    const { ws, dir } = await workspace();
    await threeAttempts(dir);
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    const answer = await request(handler, '/api/production/projects/demo/contact-sheet/shot-002');
    expect(answer.status).toBe(200);
    expect(ok(JSON.parse(answer.body) as ShotDetail).clip?.attempts).toHaveLength(3);
    expect(JSON.parse((await request(handler, '/api/production/projects/demo/contact-sheet/shot-999')).body)).toEqual({ status: 'unknown', shot: 'shot-999' });
    expect((await request(handler, '/api/production/projects/nope/contact-sheet/shot-002')).status).toBe(400);
  });
});

// ---- the modal and the review view's links ----

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event: unknown) => void>();
  className = '';
  textContent = '';
  src = '';
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  get id() { return this.attributes.get('id') ?? ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); if (name === 'src') this.src = String(value); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  addEventListener(name: string, listener: (event: unknown) => void) { this.listeners.set(name, listener); }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  removeChild(child: FakeElement) { this.children = this.children.filter((c) => c !== child); return child; }
  querySelector(selector: string) { return this.all().find((node) => node.tagName === selector.toUpperCase()) ?? null; }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  text(): string { return this.textContent + this.children.map((c) => c.text()).join(''); }
}

interface SheetModule {
  showContactSheet(slug: string, shot?: string): Promise<void>;
  sheetShown(slug: string): boolean;
  openShot(slug: string, shot?: string): Promise<void>;
}
interface ReviewModule { showReview(slug: string, video?: string): Promise<void> }
let sheet: SheetModule;
let review: ReviewModule;
let main: FakeElement;
let responses: Record<string, unknown> = {};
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
  vi.stubGlobal('fetch', async (path: string) => ({ ok: true, statusText: 'OK', json: async () => responses[path] }));
  // @ts-expect-error the board's page modules are plain JS without type declarations
  sheet = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  review = (await import('../packages/cli/src/board/review.js')) as ReviewModule;
});

const picture = (path: string) => ({ path, modified: '2026-11-29T10:00:00.000Z' });
const card = (id: string, source: string, extra: Record<string, unknown> = {}) => ({
  id, source, section: 'verse_1', startSeconds: 4, endSeconds: 8.5, description: `the ${id}`, ...extra,
});
const base = '/api/production/projects/demo';
const sheetResponses = (detail?: [string, unknown]) => ({
  [base]: { slug: 'demo', title: 'Neon Rain', hasRelease: false },
  [`${base}/contact-sheet`]: { status: 'ok', durationSeconds: 12, cards: [card('shot-001', 'motion'), card('shot-002', 'ai-clip')] },
  ...(detail ? { [`${base}/contact-sheet/${detail[0]}`]: detail[1] } : {}),
});
const aiDetail = {
  status: 'ok',
  card: card('shot-002', 'ai-clip', { keyframe: picture('assets/keyframes/shot-002.png'), models: { video: { provider: 'comfyui', model: 'ltx-2.5', label: 'LTX 2.5 (draft)', operation: 'image_to_video', override: true } } }),
  prompts: { keyframe: 'a rain-lit street' },
  clip: {
    filed: picture('assets/clips/shot-002.mp4'),
    attempts: [
      { n: 1, file: picture('assets/clips/attempts/shot-002-a1.mp4'), verdict: 'fail', score: 4, provider: 'comfyui', model: 'ltx-2', filed: false },
      { n: 2, file: picture('assets/clips/attempts/shot-002-a2.mp4'), verdict: 'pass', score: 8, provider: 'comfyui', model: 'wan-2.2', filed: true },
      { n: 3, file: picture('assets/clips/attempts/shot-002-a3.mp4'), verdict: 'fail', score: 6, provider: 'fal', filed: false },
    ],
  },
};
const byClass = (name: string) => main.all().filter((node) => node.className.split(' ').includes(name));

describe('the shot modal', () => {
  it('opens with the filed clip paused at its first frame and three attempts, the filed one marked; a click plays that attempt', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo', 'shot-002');
    expect(byClass('sheet-card')).toHaveLength(2);
    const [modal] = byClass('shot-modal');
    expect(modal!.getAttribute('data-shot')).toBe('shot-002');
    const video = modal!.all().find((node) => node.tagName === 'VIDEO')!;
    expect(video.getAttribute('src')).toMatch(/^\/files\/demo\/assets\/clips\/shot-002\.mp4\?v=/);
    expect(video.getAttribute('autoplay')).toBeNull();
    expect(video.getAttribute('preload')).toBe('metadata');
    const attempts = byClass('shot-attempt');
    expect(attempts.map((node) => node.getAttribute('data-attempt'))).toEqual(['1', '2', '3']);
    expect(attempts.map((node) => node.className.includes('filed'))).toEqual([false, true, false]);
    expect(attempts[1]!.all().some((node) => node.className === 'chip filed')).toBe(true);
    attempts[2]!.listeners.get('click')!({});
    expect(video.src).toMatch(/^\/files\/demo\/assets\/clips\/attempts\/shot-002-a3\.mp4\?v=/);
    expect(modal!.text()).toContain('Shot override');
    expect(modal!.all().find((node) => node.tagName === 'IMG')!.getAttribute('src')).toMatch(/keyframes\/shot-002\.png/);
  });

  it('an attempt shows its score, verdict, provider and model', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo', 'shot-002');
    const attempts = byClass('shot-attempt').map((node) => node.text());
    expect(attempts[0]).toBe('a14 · failcomfyui · ltx-2');
    expect(attempts[1]).toBe('a28 · passcomfyui · wan-2.2filed');
    expect(attempts[2]).toBe('a36 · failfal · model unknown');
  });

  it('shows the prompts read-only with a copy button, and "no prompt" for a missing one', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo', 'shot-002');
    const [keyframe, video] = byClass('shot-prompt');
    expect(keyframe!.all().find((node) => node.tagName === 'PRE')!.text()).toBe('a rain-lit street');
    expect(keyframe!.all().some((node) => node.className === 'copy')).toBe(true);
    expect(video!.text()).toContain('no prompt');
    expect(video!.all().some((node) => node.className === 'copy')).toBe(false);
  });

  it('a motion shot\'s modal shows its still and no clip strip', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-001', { status: 'ok', card: card('shot-001', 'motion', { still: picture('review/stills/shot-001.png') }), prompts: {} }]);
    await sheet.showContactSheet('demo', 'shot-001');
    const [modal] = byClass('shot-modal');
    expect(modal!.all().find((node) => node.tagName === 'IMG')!.getAttribute('src')).toMatch(/review\/stills\/shot-001\.png/);
    expect(modal!.all().some((node) => node.tagName === 'VIDEO' || node.className === 'shot-clip' || node.className === 'shot-attempts')).toBe(false);
  });

  it('a motion shot\'s modal shows no prompt section; an AI shot\'s modal still shows it', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-001', { status: 'ok', card: card('shot-001', 'motion', { still: picture('review/stills/shot-001.png') }), prompts: {} }]);
    await sheet.showContactSheet('demo', 'shot-001');
    expect(byClass('shot-modal')).toHaveLength(1);
    expect(byClass('shot-prompts')).toHaveLength(0);
    expect(byClass('shot-prompt')).toHaveLength(0);
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo', 'shot-002');
    expect(byClass('shot-prompts')).toHaveLength(1);
    expect(byClass('shot-prompt')).toHaveLength(2);
  });

  it('an unknown shot in the URL shows "This shot is not in the storyboard" and the grid', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-999', { status: 'unknown', shot: 'shot-999' }]);
    await sheet.showContactSheet('demo', 'shot-999');
    expect(byClass('shot-unknown')[0]!.text()).toBe('This shot is not in the storyboard: shot-999');
    expect(byClass('shot-modal')).toHaveLength(0);
    expect(byClass('sheet-card')).toHaveLength(2);
  });

  it('closes back to the contact sheet, and a card opens its modal', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo', 'shot-002');
    byClass('shot-close')[0]!.listeners.get('click')!({});
    expect(location.hash).toBe('#/p/demo/contact-sheet');
    byClass('sheet-card')[0]!.listeners.get('click')!({});
    expect(location.hash).toBe('#/p/demo/contact-sheet/shot-001');
  });

  it('opens and closes a shot\'s modal over the grid on screen without drawing the grid again', async () => {
    main = new FakeElement('main');
    responses = sheetResponses(['shot-002', aiDetail]);
    await sheet.showContactSheet('demo');
    const cards = byClass('sheet-card');
    expect(sheet.sheetShown('demo')).toBe(true);
    expect(sheet.sheetShown('other')).toBe(false);
    await sheet.openShot('demo', 'shot-002');
    expect(byClass('shot-modal').map((node) => node.getAttribute('data-shot'))).toEqual(['shot-002']);
    await sheet.openShot('demo');
    expect(byClass('shot-modal')).toHaveLength(0);
    expect(byClass('sheet-card')).toEqual(cards);
    // A note added in the modal changes the drafts: closing then draws the grid with them.
    responses[`${base}/contact-sheet`] = { status: 'ok', durationSeconds: 12, drafts: 1, cards: [card('shot-001', 'motion'), card('shot-002', 'ai-clip', { drafts: 1 })] };
    await sheet.openShot('demo', 'shot-002');
    await sheet.openShot('demo');
    expect(byClass('sheet-card')).not.toEqual(cards);
    expect(byClass('sheet-send')[0]!.text()).toContain('1');
    // Another view clears #main: the next shot address draws the tab.
    main.innerHTML = '';
    expect(sheet.sheetShown('demo')).toBe(false);
  });

  it('a shot id in a review note opens that shot\'s modal', async () => {
    main = new FakeElement('main');
    responses = {
      '/api/review/demo': {
        title: 'Neon Rain', durationSeconds: 12,
        renders: [{ name: 'master.mp4', path: 'renders/master.mp4', fps: 30, modified: '2026-11-29T10:00:00.000Z' }],
        sections: [], rounds: [],
        shots: [{ id: 'shot-001', start: 0, end: 4 }, { id: 'shot-002', start: 4, end: 8 }],
        notes: { 'master.mp4': { notes: [{ id: 'n1', seconds: 3, end_seconds: 5, frame: 90, time: '00:03.000', end_time: '00:05.000', text: 'too dark' }] } },
      },
      [base]: { slug: 'demo', title: 'Neon Rain', hasRelease: false },
    };
    await review.showReview('demo');
    const [shots] = byClass('note-shots');
    const links = shots!.children.filter((node) => node.tagName === 'A');
    expect(links.map((node) => [node.text(), node.getAttribute('href')])).toEqual([
      ['shot-001', '#/p/demo/contact-sheet/shot-001'],
      ['shot-002', '#/p/demo/contact-sheet/shot-002'],
    ]);
  });
});
