// ST-079: the model choice in the wizard – the catalog from config/models.yaml, `model_choice` written by the
// music-video, series, and meme wizards, copied into an episode, and checked by validate-file (ADR 0060).
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { ModelsConfigSchema, SeriesSchema, loadModelsConfig, loadProject, modelCatalog, modelChoiceProblems, readYamlFile } from '@coreslopper/core';
import { createEpisode, createMeme, createSeriesCanon, createVideoProject, wizardOptions } from '../packages/cli/src/board-wizard.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

const repo = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-model-choice-'));
  temporary.push(dir);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(dir, folder), { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  return dir;
}

const CHOICE = {
  keyframe: { provider: 'fal', model: 'fal-ai/flux-2' },
  clip: { provider: 'higgsfield', model: 'bytedance/seedance-2.5/image-to-video' },
  lipsync: { provider: 'comfyui', model: 'pika-h3-ref2va-lipsync' },
} as const;

const VIDEO = { slug: 'glass-harbor', title: 'Glass Harbor', artist: 'Test Artist', budget: 40, language: 'en', rights: 'own song', license: 'all rights reserved' };

describe('the model catalog', () => {
  it('lists each purpose’s distinct models per provider, the default role’s model first, with its price', async () => {
    const catalog = modelCatalog(await loadModelsConfig(repo));
    // ST-091: the keyframe purpose also lists the edit models (ADR 0061).
    expect(catalog.purposes.keyframe.fal!.map((entry) => entry.model)).toEqual(['fal-ai/flux-2-pro', 'fal-ai/flux-2', 'fal-ai/flux-2-pro/edit']);
    expect(catalog.purposes.keyframe.fal![0]).toMatchObject({ role: 'image.keyframe', pricing: { unit: 'image', usd: 0.05 } });
    const clips = catalog.purposes.clip.higgsfield!.map((entry) => entry.model);
    expect(clips[0]).toBe('kling-video/v3.0/std/image-to-video');
    expect(new Set(clips).size).toBe(clips.length);
    expect(catalog.purposes.lipsync.comfyui!.map((entry) => entry.model)).toEqual(['pika-h3-ref2va-lipsync']);
    expect(catalog.purposes.keyframe.vast).toBeUndefined();
    expect(catalog.follow.edit.fal).toBe('fal-ai/flux-2-pro/edit');
    expect(catalog.follow.firstLastFrame.vast).toBe('h3-flf2v');
  });

  it('names the purpose, the provider, and the allowed models of a pick it does not offer', async () => {
    const catalog = modelCatalog(await loadModelsConfig(repo));
    expect(modelChoiceProblems(CHOICE, catalog)).toEqual([]);
    const [problem] = modelChoiceProblems({ clip: { provider: 'fal', model: 'unknown/model' } }, catalog);
    expect(problem).toMatch(/model_choice\.clip: "unknown\/model".*at fal.*allowed: kling\/v4\/image-to-video, kling\/v4\/flash\/image-to-video/);
  });
});

describe('the wizards write the model choice', () => {
  it('a music video gets the providers and model_choice as picked', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const config = parse(await readFile(join(dir, 'project.yaml'), 'utf8'));
    expect(config.providers).toEqual({ image: 'fal', video: 'higgsfield', lipsync: 'comfyui' });
    expect(config.model_choice).toEqual(CHOICE);
    await validateChangedFile(join(dir, 'project.yaml'));
  });

  it('refuses a model the catalog does not offer, a missing purpose, and a provider field that disagrees', async () => {
    const ws = await workspace();
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { ...CHOICE, clip: { provider: 'fal', model: 'unknown/model' } } })).rejects.toThrow(/allowed: kling/);
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { keyframe: CHOICE.keyframe, clip: CHOICE.clip } })).rejects.toThrow(/needs keyframe, clip, lipsync/);
    await expect(createVideoProject(ws, { ...VIDEO, imageProvider: 'topview', modelChoice: CHOICE })).rejects.toThrow(/differs/);
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { ...CHOICE, keyframe: { provider: 'vast', model: 'h3-i2v' } } })).rejects.toThrow();
  });

  it('a series writes it, and a new episode of that series gets the same model_choice', async () => {
    const ws = await workspace();
    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', audioProvider: 'mock', modelChoice: CHOICE });
    const series = await readYamlFile(join(seriesDir, 'series.yaml'), SeriesSchema);
    expect(series.providers).toMatchObject({ image: 'fal', video: 'higgsfield', lipsync: 'comfyui', audio: 'mock' });
    expect(series.model_choice).toEqual(CHOICE);
    await validateChangedFile(join(seriesDir, 'series.yaml'));
    const episode = await createEpisode(ws, { series: 'night-ferry', episode: 1, slug: 'night-ferry-01', budget: 10 });
    expect((await loadProject(episode)).config.model_choice).toEqual(CHOICE);
  });

  it('a meme writes it; without one (the CLI) nothing is written', async () => {
    const ws = await workspace();
    const meme = await createMeme(ws, { slug: 'office-prank', idea: 'a stapler revolts', modelChoice: CHOICE });
    expect((await loadProject(meme)).config).toMatchObject({ providers: { image: 'fal', video: 'higgsfield', lipsync: 'comfyui' }, model_choice: CHOICE });
    const plain = await createMeme(ws, { slug: 'plain-prank', idea: 'a stapler revolts', imageProvider: 'mock', videoProvider: 'mock' });
    expect(parse(await readFile(join(plain, 'project.yaml'), 'utf8'))).not.toHaveProperty('model_choice');
  });

  it('serves the catalog with the wizard options', async () => {
    const ws = await workspace();
    const options = await wizardOptions(ws, {});
    expect(options.models.purposes.clip.fal![0]!.model).toBe('kling/v4/image-to-video');
    expect(options.lipsyncDefaults).toMatchObject({ topview: 'fal', vast: 'comfyui', fal: 'fal' });
  });
});

describe('validate-file and model_choice', () => {
  it('warns, without failing, that a models.<role> override has no effect under a model_choice for its purpose', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, models: { 'image.keyframe': { model: 'fal-ai/other' }, 'image.edit': { model: 'x' } } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(validateChangedFile(path)).resolves.toBe('project');
      expect(warn.mock.calls.map((call) => call[0])).toEqual(['! models.image.keyframe has no effect: model_choice.keyframe decides the model of image.keyframe.']);
    } finally {
      warn.mockRestore();
    }
  });

  it('rejects model_choice.clip { provider: fal, model: unknown/model } in project.yaml and series.yaml, listing the allowed models', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, model_choice: { ...CHOICE, clip: { provider: 'fal', model: 'unknown/model' } } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.clip: "unknown\/model".*fal.*allowed: kling\/v4\/image-to-video/);
    await writeFile(path, stringify({ ...config, model_choice: { clip: { provider: 'fal', model: 'kling/v4/image-to-video', tier: 'x' } } }));
    await expect(validateChangedFile(path)).rejects.toThrow();

    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', audioProvider: 'mock', modelChoice: CHOICE });
    const seriesPath = join(seriesDir, 'series.yaml');
    const series = parse(await readFile(seriesPath, 'utf8'));
    await writeFile(seriesPath, stringify({ ...series, model_choice: { clip: { provider: 'fal', model: 'unknown/model' } } }));
    await expect(validateChangedFile(seriesPath)).rejects.toThrow(/allowed: kling/);
  });

  it('rejects a model_choice provider that differs from the matching providers field, naming the purpose and both providers', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, providers: { ...config.providers, video: 'fal' } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.clip: provider "higgsfield" differs from providers\.video "fal"/);
    await writeFile(path, stringify({ ...config, providers: { ...config.providers, lipsync: 'fal' } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.lipsync: provider "comfyui" differs from providers\.lipsync "fal"/);

    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', audioProvider: 'mock', modelChoice: CHOICE });
    const seriesPath = join(seriesDir, 'series.yaml');
    const series = parse(await readFile(seriesPath, 'utf8'));
    await writeFile(seriesPath, stringify({ ...series, providers: { ...series.providers, image: 'comfyui' } }));
    await expect(validateChangedFile(seriesPath)).rejects.toThrow(/model_choice\.keyframe: provider "fal" differs from providers\.image "comfyui"/);
  });
});

// The wizard page: a small fake document, as in the other board wizard tests.
class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  className = '';
  textContent = '';
  explicit?: string;
  style = {};
  onchange?: () => void;
  /** A select's value is its chosen option's, as in a browser. */
  get value(): string {
    if (this.explicit !== undefined || this.tagName !== 'SELECT') return this.explicit ?? '';
    const chosen = this.children.find((o) => o.attributes.has('selected')) ?? this.children[0];
    return chosen?.attributes.get('value') ?? '';
  }
  set value(value: string) { this.explicit = value; }
  constructor(tag: string) { this.tagName = tag.toUpperCase(); }
  set innerHTML(_value: string) { this.children = []; this.textContent = ''; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); }
  addEventListener() {}
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  all(): FakeElement[] { return this.children.flatMap((c) => [c, ...c.all()]); }
}

describe('the wizard page', () => {
  let main: FakeElement;
  let wizard: { showWizard(kind?: string, slug?: string): Promise<void> };
  let catalog: ReturnType<typeof modelCatalog>;
  beforeAll(async () => {
    catalog = modelCatalog(await loadModelsConfig(repo));
    vi.stubGlobal('navigator', { language: 'en-US' });
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeElement(tag),
      createTextNode: (data: string) => ({ data }),
      getElementById: (id: string) => (id === 'main' ? main : null),
      documentElement: new FakeElement('html'),
    });
    vi.stubGlobal('fetch', async () => ({
      ok: true,
      json: async () => ({
        providers: { fal: true, higgsfield: true, topview: false, comfyui: false, vast: false },
        minimumBudgetUsd: 5, formats: ['16x9', '9x16'], series: [], slugs: [], library: [], memeDefaultBudgetUsd: 10,
        models: catalog, lipsyncDefaults: { fal: 'fal', higgsfield: 'higgsfield', topview: 'fal', comfyui: 'comfyui', vast: 'comfyui', mock: 'mock' },
      }),
    }));
    // @ts-expect-error the board's page modules are plain JS without type declarations
    wizard = await import('../packages/cli/src/board/wizard.js');
  });

  const optionsOf = (select: FakeElement) => select.children.map((o) => [o.attributes.get('value'), o.textContent]);

  for (const kind of ['video', 'series', 'meme']) {
    it(`the ${kind} wizard shows the three rows; a new provider refills its model list with that provider's models and prices`, async () => {
      main = new FakeElement('main');
      await wizard.showWizard(kind);
      const text = main.all().map((e) => e.textContent).join('\n');
      for (const label of ['Models', 'Keyframes – Provider', 'Clips – Provider', 'Lip-sync – Provider']) expect(text).toContain(label);
      expect(text).toContain('Edits and character sheets: fal-ai/flux-2-pro/edit; first/last frame: not configured');
      const selects = main.all().filter((e) => e.tagName === 'SELECT');
      // The series form has its format and audio selects before the rows.
      const offset = kind === 'series' ? 2 : 0;
      const at = (row: string) => selects[['keyframe', 'keyframeModel', 'clip', 'clipModel', 'lipsync', 'lipsyncModel'].indexOf(row) + offset]!;
      const keyframeModel = at('keyframeModel');
      // ST-091: the catalog's name and the slug, edit models included (ADR 0061).
      expect(optionsOf(keyframeModel)).toEqual([
        ['fal-ai/flux-2-pro', 'FLUX.2 [pro] (fal-ai/flux-2-pro) – $0.05/image'],
        ['fal-ai/flux-2', 'FLUX.2 [dev] (fal-ai/flux-2) – $0.03/image'],
        ['fal-ai/flux-2-pro/edit', 'FLUX.2 [pro] edit (fal-ai/flux-2-pro/edit) – $0.05/image'],
      ]);
      const clip = at('clip');
      clip.value = 'higgsfield';
      clip.onchange!();
      expect(optionsOf(at('clipModel'))[0]).toEqual(['kling-video/v3.0/std/image-to-video', 'Kling 3.0 Standard (kling-video/v3.0/std/image-to-video) – $0.063/s']);
      const lipsync = at('lipsync');
      lipsync.value = 'comfyui';
      lipsync.onchange!();
      expect(optionsOf(at('lipsyncModel'))).toEqual([['pika-h3-ref2va-lipsync', 'Pika H3 Flex lip-sync (pika-h3-ref2va-lipsync) – local – free']]);
    });
  }

  it('ST-091: two clip models of one provider are both offered, the default preselected', async () => {
    const full = catalog;
    const models = ModelsConfigSchema.parse({
      roles: {},
      catalog: {
        clip: [
          { provider: 'fal', model: 'kling/v4/flash/image-to-video', label: 'Kling 4 Flash', pricing: { unit: 'second', usd: 0.08 } },
          { provider: 'fal', model: 'kling/v4/image-to-video', label: 'Kling 4', pricing: { unit: 'second', usd: 0.17 }, default: true },
        ],
      },
    });
    const offered = modelCatalog(models).purposes.clip;
    expect(offered.fal!.map((entry) => [entry.model, entry.default])).toEqual([['kling/v4/image-to-video', true], ['kling/v4/flash/image-to-video', false]]);
    catalog = { ...full, purposes: { ...full.purposes, clip: offered } };
    try {
      main = new FakeElement('main');
      await wizard.showWizard('video');
      const selects = main.all().filter((e) => e.tagName === 'SELECT');
      expect(optionsOf(selects[3]!)).toEqual([
        ['kling/v4/image-to-video', 'Kling 4 (kling/v4/image-to-video) – $0.17/s'],
        ['kling/v4/flash/image-to-video', 'Kling 4 Flash (kling/v4/flash/image-to-video) – $0.08/s'],
      ]);
      expect(selects[3]!.value).toBe('kling/v4/image-to-video');
    } finally {
      catalog = full;
    }
  });

  it('ST-091: the wizard shows pika-h3-flf2va, qwen-t2i-quality, and qwen-edit-quality at comfyui', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    const selects = main.all().filter((e) => e.tagName === 'SELECT');
    for (const index of [0, 2]) {
      selects[index]!.value = 'comfyui';
      selects[index]!.onchange!();
    }
    const values = (select: FakeElement) => optionsOf(select).map(([value]) => value);
    expect(values(selects[1]!)).toEqual(expect.arrayContaining(['qwen-t2i-quality', 'qwen-edit-quality']));
    expect(values(selects[3]!)).toEqual(['pika-h3-flf2va', 'ltx-i2v', 'ltx-i2v-quality']);
    expect(selects[3]!.value).toBe('pika-h3-flf2va');
    expect(selects[1]!.value).toBe('qwen-t2i');
  });

  it('ST-091: the catalog needs exactly one default per purpose and provider, and no model twice', () => {
    const entry = { provider: 'fal', model: 'kling/v4/image-to-video', label: 'Kling 4' };
    expect(() => ModelsConfigSchema.parse({ roles: {}, catalog: { clip: [entry] } })).toThrow(/fal needs exactly one model with default: true, not 0/);
    expect(() => ModelsConfigSchema.parse({ roles: {}, catalog: { clip: [{ ...entry, default: true }, { ...entry, model: 'x', default: true }] } })).toThrow(/not 2/);
    expect(() => ModelsConfigSchema.parse({ roles: {}, catalog: { clip: [{ ...entry, default: true }, entry] } })).toThrow(/fal lists .*kling\/v4\/image-to-video.* twice/);
  });

  it('a provider without a catalog model for a row is not offered there; one without credentials keeps its hint', async () => {
    const full = catalog;
    const { higgsfield: _dropped, ...lipsync } = full.purposes.lipsync;
    catalog = { ...full, purposes: { ...full.purposes, lipsync } };
    try {
      main = new FakeElement('main');
      await wizard.showWizard('video');
      const selects = main.all().filter((e) => e.tagName === 'SELECT');
      const providers = (select: FakeElement) => optionsOf(select).map(([value]) => value);
      expect(providers(selects[4]!)).not.toContain('higgsfield');
      expect(providers(selects[2]!)).toContain('higgsfield');
      expect(optionsOf(selects[4]!)).toContainEqual(['topview', 'topview (no access in .env)']);
      expect(main.all().map((e) => e.textContent).join('\n')).not.toContain('no model in config/models.yaml');
    } finally {
      catalog = full;
    }
  });
});
