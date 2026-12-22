// ST-276 to ST-278 (ADR 0078): the models of a production change on the board, the question whether to generate its
// assets again, and the workspace's default models. The page modules run on a small fake document against the real
// board handler, as in board-set-wizard.test.ts.
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { explicitChoice, loadModelsConfig, loadProject, modelCatalog, resolveModel, type ModelChoice } from '@coreslopper/core';
import { changeModels, productionModels, saveModelDefaults } from '../packages/cli/src/board-models.ts';
import { createEpisode, createSeriesCanon, wizardOptions } from '../packages/cli/src/board-wizard.ts';
import { fl2vaFromPlain, loadQueue } from '../packages/cli/src/queue.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

const repo = process.cwd();
const temporary: string[] = [];
let ws = '';
let dir = '';

const FAL: ModelChoice = {
  image: { provider: 'fal', model: 'flux-2-dev' },
  video: { provider: 'fal', model: 'kling-4' },
  lipsync: { provider: 'comfyui', model: 'minimax-h3-max' },
} as ModelChoice;
const with_ = (change: Record<string, unknown>) => ({ ...FAL, ...change });
const MAX = { provider: 'comfyui', model: 'minimax-h3-max' };

const attempt = (kind: string, id: string) => ({ n: 1, file: `assets/${kind}/attempts/${id}-a1`, verdict: 'pass' });
const keyframe = (id: string, extra: object = {}) => ({
  id: `keyframe:${id}`, kind: 'image', out: `assets/keyframes/${id}.png`, review: { shot: id }, status: 'passed', order: 1, attempts: [attempt('keyframes', id)],
  item: { operation: 'generateImage', role: 'image.keyframe', prompt: 'a pier', seed: 1 }, ...extra,
});
const clip = (id: string, item: object = {}, extra: object = {}) => ({
  id: `clip:${id}`, kind: 'clip', out: `assets/clips/${id}.mp4`, review: { shot: id }, after: [`keyframe:${id}`], status: 'passed', order: 2, attempts: [attempt('clips', id)],
  item: { operation: 'imageToVideo', role: 'video.image_to_video.quality', prompt: 'waves roll', references: [`assets/keyframes/${id}.png`], durationSeconds: 4, seed: 2, ...item }, ...extra,
});
const queue = (items: object[], at = dir) => writeFile(join(at, 'assets', 'queue.json'), JSON.stringify({ version: 1, items }));
const entry = (id: string, at = dir) => loadQueue(join(at, 'assets')).items.find((item) => item.id === id)!;
const config = async (at = dir) => parse(await readFile(join(at, 'project.yaml'), 'utf8'));

/** The demo project without media on the FAL choice, with a comment in its project.yaml. */
async function demo(target: string, kind = 'demo') {
  await cp(join(repo, 'projects', kind), target, { recursive: true, filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source) });
  await mkdir(join(target, 'assets'), { recursive: true });
}

beforeEach(async () => {
  ws = await mkdtemp(join(tmpdir(), 'coreslopper-board-models-'));
  temporary.push(ws);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(ws, folder), { recursive: true });
  await rm(join(ws, 'config', 'model-choice.yaml'), { force: true });
  await writeFile(join(ws, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  dir = join(ws, 'projects', 'demo');
  await demo(dir);
  await changeModels(ws, dir, { modelChoice: FAL });
  await writeFile(join(dir, 'project.yaml'), `# my note\n${await readFile(join(dir, 'project.yaml'), 'utf8')}`);
});
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('the models of a project', () => {
  it('just change while the project has no assets, and the rest of project.yaml stays', async () => {
    const before = await readFile(join(dir, 'state.json'), 'utf8');
    const result = await changeModels(ws, dir, { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }) });
    expect(result).toMatchObject({ changed: true, regenerating: [], plans: [{ shots: [] }] });
    expect(await config()).toMatchObject({ providers: { image: 'fal', video: 'higgsfield', lipsync: 'comfyui' }, model_choice: { video: { model: 'seedance-2.5' } } });
    expect(await readFile(join(dir, 'project.yaml'), 'utf8')).toContain('# my note');
    expect(await readFile(join(dir, 'state.json'), 'utf8')).toBe(before);
    await validateChangedFile(join(dir, 'project.yaml'));
  });

  it('need an answer once shots have assets on another model; no answer writes nothing', async () => {
    await queue([keyframe('shot-001'), clip('shot-001')]);
    const change = { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }) };
    const { plans } = await changeModels(ws, dir, { ...change, preview: true });
    expect(plans[0]).toMatchObject({ shots: ['shot-001'], images: 0, clips: 1, lipsyncs: 0, dependents: 0 });
    expect(plans[0]!.estimateUsd).toBeGreaterThan(0);
    await expect(changeModels(ws, dir, change)).rejects.toThrow(/say whether to generate them again/);
    expect((await config()).providers.video).toBe('fal');
  });

  it('"no" only changes the models', async () => {
    await queue([keyframe('shot-001'), clip('shot-001')]);
    await changeModels(ws, dir, { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }), regenerate: false });
    expect((await config()).providers.video).toBe('higgsfield');
    expect(entry('clip:shot-001')).toMatchObject({ status: 'passed', attempt: 1 });
    // The demo skipped its assets stage; it stays as it was.
    expect((await loadProject(dir)).state.stages.assets!.status).toBe('skipped');
  });

  it('"yes" puts only the changed assets back into the queue as a next attempt and opens the stages from assets on', async () => {
    await queue([keyframe('shot-001'), clip('shot-001'), clip('shot-002', {}, { id: 'clip:shot-002', status: 'pending', attempts: [] })]);
    const result = await changeModels(ws, dir, { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }), regenerate: true });
    expect(result.regenerating).toEqual(['demo']);
    expect(entry('keyframe:shot-001').status).toBe('passed');
    expect(entry('clip:shot-001')).toMatchObject({ status: 'pending', attempt: 2, attempts: [{ n: 1 }] });
    const { stages } = (await loadProject(dir)).state;
    expect([stages.storyboard!.status, stages.assets!.status, stages.assembly!.status, stages['qa-export']!.status]).toEqual(['done', 'pending', 'pending', 'pending']);
  });

  it('a new image model takes the clips and lip-syncs along that start from the pictures, and they wait for them', async () => {
    const lipsync = { id: 'lipsync:shot-002', kind: 'clip', out: 'assets/clips/shot-002.mp4', status: 'passed', order: 3, attempts: [attempt('clips', 'shot-002')], item: { operation: 'lipSync', role: 'video.lipsync', prompt: 'sings', audio: 'audio/x.wav', references: ['assets/keyframes/shot-002.png'] } };
    const sheet = { id: 'sheet:mira', kind: 'image', out: 'characters/mira/sheet.png', review: { ref: 'character:mira' }, status: 'passed', order: 0, attempts: [attempt('refs', 'mira')], item: { operation: 'generateImage', role: 'image.keyframe', prompt: 'Mira' } };
    await queue([sheet, keyframe('shot-001'), clip('shot-001'), keyframe('shot-002'), lipsync]);
    const change = { modelChoice: with_({ image: { provider: 'higgsfield', model: (await loadModelsConfig(ws)).catalog.find((m) => m.provider === 'higgsfield' && m.operations.text_to_image)!.id } }) };
    const { plans } = await changeModels(ws, dir, { ...change, preview: true });
    expect(plans[0]).toMatchObject({ shots: ['shot-001', 'shot-002'], images: 2, clips: 1, lipsyncs: 1, dependents: 2 });
    await changeModels(ws, dir, { ...change, regenerate: true });
    expect(entry('lipsync:shot-002')).toMatchObject({ status: 'pending', after: ['keyframe:shot-002'] });
    expect(entry('sheet:mira').status).toBe('passed');
  });

  it("a shot's own model stays, so its clip is not made again", async () => {
    const path = join(dir, 'storyboard.yaml');
    await writeFile(path, (await readFile(path, 'utf8')).replace('  - id: shot-001\n', '  - id: shot-001\n    model_choice: { video: { provider: fal, model: kling-4 } }\n'));
    await queue([keyframe('shot-001'), clip('shot-001')]);
    const { plans } = await changeModels(ws, dir, { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }), preview: true });
    expect(plans[0]!.shots).toEqual([]);
  });

  it('builds a prompt in the old model’s form again, and hands a hand-written one to the agent', async () => {
    const path = join(dir, 'storyboard.yaml');
    await writeFile(path, (await readFile(path, 'utf8')).replace(/( {2}- id: shot-001\n(?: {4}.*\n)*? {4}source: )[\w-]+\n/, '$1ai-clip\n    prompts: { keyframe: a pier, video: Waves roll. }\n'));
    await changeModels(ws, dir, { modelChoice: with_({ video: MAX }) });
    const built = fl2vaFromPlain('Waves roll.');
    await queue([
      keyframe('shot-001'), clip('shot-001', { prompt: undefined, fl2va: built }),
      keyframe('shot-002'), clip('shot-002', { prompt: undefined, fl2va: { ...built, shots: ['The camera holds while she turns.'] } }),
    ]);
    await changeModels(ws, dir, { modelChoice: FAL, regenerate: true });
    expect(entry('clip:shot-001').item).toMatchObject({ prompt: 'Waves roll.' });
    expect(entry('clip:shot-001').item.fl2va).toBeUndefined();
    expect(entry('clip:shot-001').status).toBe('pending');
    expect(entry('clip:shot-002')).toMatchObject({ status: 'needs-fix', note: expect.stringMatching(/rewrite the prompt/), item: { fl2va: { shots: ['The camera holds while she turns.'] } } });
  });

  it('refuses while the queue runs, and never makes assets again under a running stage or an approved release', async () => {
    await queue([keyframe('shot-001'), clip('shot-001')]);
    const change = { modelChoice: with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } }) };
    await writeFile(join(dir, 'assets', 'queue.lock'), String(process.pid));
    await expect(changeModels(ws, dir, { ...change, regenerate: false })).rejects.toThrow(/queue is running/);
    await rm(join(dir, 'assets', 'queue.lock'));
    await mkdir(join(dir, 'review'), { recursive: true });
    await writeFile(join(dir, 'review', 'release-status.json'), JSON.stringify({ version: 1, items: {}, approval: { at: '2026-12-01T10:00:00.000Z', release_date: '2026-12-24' } }));
    await expect(changeModels(ws, dir, { ...change, regenerate: true })).rejects.toThrow(/revoke the approval/);
    await rm(join(dir, 'review', 'release-status.json'));
    const state = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'));
    state.stages.assembly.status = 'running';
    await writeFile(join(dir, 'state.json'), JSON.stringify(state));
    await expect(changeModels(ws, dir, { ...change, regenerate: true })).rejects.toThrow(/stage assembly is running/);
    await changeModels(ws, dir, { ...change, regenerate: false });
    expect((await config()).providers.video).toBe('higgsfield');
  });

  it('refuses a model outside the catalog and an unknown project', async () => {
    await expect(changeModels(ws, dir, { modelChoice: with_({ video: { provider: 'fal', model: 'nope' } }) })).rejects.toThrow(/allowed: kling-4/);
    expect((await call('POST', '/api/production/projects/nope/models', JSON.stringify({ modelChoice: FAL }))).status).toBe(400);
  });
});

describe('the choice a form starts from', () => {
  it('names a pick for every group and moves no operation', async () => {
    const catalog = modelCatalog(await loadModelsConfig(repo));
    for (const providers of [{ image: 'fal', video: 'comfyui' }, { image: 'higgsfield', video: 'topview' }, { image: 'comfyui', video: 'vast' }, { image: 'mock', video: 'mock' }] as const) {
      const before = { providers: { ...providers } } as never;
      const after = { ...(before as object), model_choice: explicitChoice(catalog, before) } as never;
      expect(Object.keys(explicitChoice(catalog, before))).toEqual(expect.arrayContaining(['image', 'video', 'lipsync']));
      for (const operation of ['text_to_image', 'image_edit', 'character_sheet', 'background_removal', 'image_to_video', 'first_last_frame', 'video_upscale', 'lipsync', 'voice', 'sfx'] as const) {
        const run = (c: never) => { const m = resolveModel(catalog, { operation, config: c }); return [m.provider, m.model, m.params]; };
        expect(run(after), `${JSON.stringify(providers)} ${operation}`).toEqual(run(before));
      }
    }
  });
});

describe('series, episodes and the default models', () => {
  async function ferry() {
    const series = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', modelChoice: FAL });
    const one = await createEpisode(ws, { series: 'night-ferry', episode: 1, slug: 'night-ferry-01', budget: 10 });
    const two = await createEpisode(ws, { series: 'night-ferry', episode: 2, slug: 'night-ferry-02', budget: 10, modelChoice: with_({ image: { provider: 'mock', model: 'flux-2-dev' } }) });
    return { series, one, two };
  }

  it('an episode takes models of its own when it is created, else its series’', async () => {
    const { one, two } = await ferry();
    expect(await config(one)).toMatchObject({ providers: { image: 'fal' }, model_choice: FAL });
    expect(await config(two)).toMatchObject({ providers: { image: 'mock', video: 'fal' }, model_choice: { image: { provider: 'mock' } } });
    await validateChangedFile(join(two, 'project.yaml'));
  });

  it('a series changes its canon and only the chosen episodes', async () => {
    const { series, one, two } = await ferry();
    const change = with_({ video: { provider: 'higgsfield', model: 'seedance-2.5' } });
    expect((await productionModels(ws, series)).episodes!.map((e) => e.slug)).toEqual(['night-ferry-01', 'night-ferry-02']);
    expect((await changeModels(ws, series, { modelChoice: change, preview: true })).plans).toHaveLength(2);
    await expect(changeModels(ws, series, { modelChoice: change, episodes: [{ slug: 'demo' }] })).rejects.toThrow(/not an episode/);
    await changeModels(ws, series, { modelChoice: change, episodes: [{ slug: 'night-ferry-01' }] });
    expect(parse(await readFile(join(series, 'series.yaml'), 'utf8'))).toMatchObject({ providers: { video: 'higgsfield' }, model_choice: change });
    expect((await config(one)).model_choice.video.provider).toBe('higgsfield');
    expect((await config(two)).model_choice.video.provider).toBe('fal');
  });

  it('the default models are saved, checked, and offered to new productions only', async () => {
    expect((await wizardOptions(ws, {})).defaultModels).toBeUndefined();
    const before = await config();
    await expect(saveModelDefaults(ws, { modelChoice: with_({ image: { provider: 'fal', model: 'nope' } }) })).rejects.toThrow(/allowed:/);
    expect((await wizardOptions(ws, {})).defaultModels).toBeUndefined();
    await saveModelDefaults(ws, { modelChoice: FAL });
    expect((await wizardOptions(ws, {})).defaultModels).toEqual(FAL);
    expect(await config()).toEqual(before);
    const file = join(ws, 'config', 'model-choice.yaml');
    expect(await validateChangedFile(file)).toBe('default models');
    await writeFile(file, 'version: 1\nmodel_choice: { video: { provider: fal, model: nope } }\n');
    await expect(validateChangedFile(file)).rejects.toThrow(/allowed: kling-4/);
  });
});

// ---------------------------------------------------------------- the page

class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  text = '';
  private own: string | undefined;
  checked = false;
  disabled = false;
  style = {};
  onsubmit: ((event: unknown) => unknown) | null = null;
  onchange: ((event: unknown) => unknown) | null = null;
  listeners = new Map<string, ((event: unknown) => unknown)[]>();
  classList = { add: () => undefined, remove: () => undefined, contains: () => false };
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  get textContent() { return this.text; }
  set textContent(value: string) { this.text = value; }
  /** A select without a set value has its selected or first option's, and takes only values it offers. */
  get value(): string {
    if (this.tagName !== 'SELECT') return this.own ?? this.attributes.get('value') ?? '';
    const options = this.children;
    if (this.own !== undefined && options.some((o) => o.value === this.own)) return this.own;
    return (options.find((o) => o.hasAttribute('selected')) ?? options[0])?.value ?? '';
  }
  set value(value: string) { this.own = value; }
  set innerHTML(_value: string) { this.children = []; this.text = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  hasAttribute(name: string) { return this.attributes.has(name); }
  removeAttribute(name: string) { this.attributes.delete(name); }
  addEventListener(type: string, fn: (event: unknown) => unknown) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]); }
  async fire(type: 'click' | 'submit' | 'change') {
    const event = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} };
    const own = type === 'submit' ? this.onsubmit : type === 'change' ? this.onchange : null;
    await Promise.all([...(own ? [own] : []), ...(this.listeners.get(type) ?? [])].map((fn) => fn(event)));
  }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.text += child.data;
    return child;
  }
  remove() {}
  querySelector() { return this.all().find((e) => e.tagName === 'BUTTON') ?? null; }
  querySelectorAll() { return []; }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
  full(): string { return this.text + this.children.map((c) => c.full()).join(' '); }
}

let main: FakeElement;
let hash = '';

function call(method: string, url: string, body?: string) {
  const handler = boardHandler({ root: ws, refresh: async () => undefined });
  return new Promise<{ status: number; body: string }>((done) => {
    const headers: Record<string, string> = { host: '127.0.0.1:4848' };
    if (method !== 'GET') Object.assign(headers, { origin: 'http://127.0.0.1:4848', 'content-type': 'application/json' });
    const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(body)]), { method, url, headers });
    const res = {
      statusCode: 200, setHeader() {}, writeHead(status: number) { this.statusCode = status; return this; },
      end(chunk?: Buffer | string) { done({ status: this.statusCode, body: String(chunk ?? '') }); },
      on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
    };
    void handler(req as never, res as never);
  });
}

let settings: { showModelSettings(scope: string, slug?: string): Promise<void> };
let wizard: { showWizard(kind: string): Promise<void> };
beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag), createTextNode: (data: string) => ({ data }),
    getElementById: (id: string) => (id === 'main' ? main : null), documentElement: new FakeElement('html'), addEventListener: () => undefined,
  });
  vi.stubGlobal('window', { addEventListener: () => undefined });
  vi.stubGlobal('location', { get hash() { return hash; }, set hash(value: string) { hash = value; } });
  vi.stubGlobal('fetch', async (path: string, options: { method?: string; body?: string } = {}) => {
    const r = await call(options.method ?? 'GET', path, options.body);
    return { ok: r.status < 400, statusText: String(r.status), json: async () => JSON.parse(r.body) };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  settings = await import('../packages/cli/src/board/model-settings.js');
  // @ts-expect-error the board's page modules are plain JS without type declarations
  wizard = await import('../packages/cli/src/board/wizard.js');
});

const find = (test: (e: FakeElement) => boolean) => main.all().find(test)!;
const groupSelect = (group: string) => find((e) => e.tagName === 'SELECT' && e.getAttribute('data-group') === group);
/** The provider select beside a group's model select. */
const providerSelect = (group: string) => {
  const selects = main.all().filter((e) => e.tagName === 'SELECT');
  return selects[selects.indexOf(groupSelect(group)) - 1]!;
};
const button = (text: string) => find((e) => e.tagName === 'BUTTON' && e.textContent === text);
const save = () => find((e) => e.tagName === 'FORM').fire('submit');

describe('the model settings page', () => {
  beforeEach(() => { main = new FakeElement('main'); });

  it('saves an untouched form as it was, a pick’s own settings included', async () => {
    const own = with_({ video: { ...MAX, preset: 'quality', settings: { megapixels: 1.5 } }, video_hard: { provider: 'fal', model: 'kling-4' }, first_last_frame: { provider: 'topview', model: 'wan-3.0' } });
    await changeModels(ws, dir, { modelChoice: own });
    await settings.showModelSettings('project', 'demo');
    expect(providerSelect('video').value).toBe('comfyui');
    await save();
    expect(main.full()).toContain('Saved.');
    expect((await config()).model_choice).toMatchObject(own);
  });

  it('asks before it touches assets, takes no save without an answer, and queues them on "yes"', async () => {
    await queue([keyframe('shot-001'), clip('shot-001')]);
    await settings.showModelSettings('project', 'demo');
    providerSelect('video').value = 'higgsfield';
    await providerSelect('video').fire('change');
    await save();
    expect(main.full()).toContain('1 shot(s) already have assets this would change. Generate them again?');
    expect((await config()).providers.video).toBe('fal');
    await button('Apply').fire('click');
    expect(main.full()).toContain('Choose for every production.');
    expect((await config()).providers.video).toBe('fal');
    find((e) => e.getAttribute('value') === 'again').checked = true;
    await button('Apply').fire('click');
    expect(main.full()).toContain('/video-next demo');
    expect((await config()).providers.video).toBe('higgsfield');
    expect(entry('clip:shot-001').status).toBe('pending');
  });

  it('a lip-sync model picked for the group is the one saved', async () => {
    await settings.showModelSettings('project', 'demo');
    providerSelect('lipsync').value = 'fal';
    await providerSelect('lipsync').fire('change');
    await save();
    expect((await config()).model_choice.lipsync.provider).toBe('fal');
  });

  it('saves the defaults, and the music-video, series and meme wizards start with them', async () => {
    await settings.showModelSettings('workspace');
    for (const group of ['image', 'video']) { providerSelect(group).value = 'higgsfield'; await providerSelect(group).fire('change'); }
    await save();
    expect(existsSync(join(ws, 'config', 'model-choice.yaml'))).toBe(true);
    for (const kind of ['video', 'series', 'meme']) {
      main = new FakeElement('main');
      await wizard.showWizard(kind);
      expect(providerSelect('image').value, kind).toBe('higgsfield');
    }
  });

  it('the episode wizard starts with the models of its series and writes the ones picked', async () => {
    await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', modelChoice: FAL });
    await wizard.showWizard('episode');
    expect([providerSelect('image').value, groupSelect('image').value]).toEqual(['fal', 'flux-2-dev']);
    providerSelect('video').value = 'higgsfield';
    await providerSelect('video').fire('change');
    await save();
    expect(hash).toBe('#/new/episode/night-ferry-01');
    expect((await config(join(ws, 'projects', 'night-ferry-01'))).providers).toMatchObject({ image: 'fal', video: 'higgsfield' });
  });
});
