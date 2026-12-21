// ST-079, reworked by ADR 0062: the model choice in the wizard – the catalog from config/models.yaml, one model per
// group (images, video, lip-sync, audio) and optionally per operation, written by the music-video, series, and meme
// wizards, copied into an episode, and checked by validate-file.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { SeriesSchema, boardCatalog, loadModelsConfig, loadProject, modelCatalog, modelChoiceProblems, readYamlFile } from '@coreslopper/core';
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
  image: { provider: 'fal', model: 'flux-2-dev' },
  video: { provider: 'higgsfield', model: 'seedance-2.5' },
  lipsync: { provider: 'comfyui', model: 'minimax-h3-pika-lipsync' },
  first_last_frame: { provider: 'topview', model: 'wan-3.0' },
} as const;

const VIDEO = { slug: 'glass-harbor', title: 'Glass Harbor', artist: 'Test Artist', budget: 40, language: 'en', rights: 'own song', license: 'all rights reserved' };

describe('the model catalog', () => {
  it('names the group or operation, the provider, and the allowed models of a pick it does not offer', async () => {
    const catalog = modelCatalog(await loadModelsConfig(repo));
    expect(modelChoiceProblems(CHOICE, catalog)).toEqual([]);
    const [problem] = modelChoiceProblems({ video: { provider: 'fal', model: 'unknown/model' } }, catalog);
    expect(problem).toMatch(/model_choice\.video: fal has no video model "unknown\/model".*allowed: kling-4, kling-4-flash/);
    expect(modelChoiceProblems({ first_last_frame: { provider: 'fal', model: 'kling-4' } }, catalog)[0]).toMatch(/fal has no first_last_frame "kling-4".*fal offers no first_last_frame/);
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

  it('refuses a model the catalog does not offer, a missing group, and a provider field that disagrees', async () => {
    const ws = await workspace();
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { ...CHOICE, video: { provider: 'fal', model: 'unknown/model' } } })).rejects.toThrow(/allowed: kling/);
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { image: CHOICE.image, video: CHOICE.video } })).rejects.toThrow(/needs image, video, lipsync/);
    await expect(createVideoProject(ws, { ...VIDEO, imageProvider: 'topview', modelChoice: CHOICE })).rejects.toThrow(/differs/);
    await expect(createVideoProject(ws, { ...VIDEO, modelChoice: { ...CHOICE, image: { provider: 'vast', model: 'minimax-h3-max' } } })).rejects.toThrow();
  });

  it('a series writes it with its audio model, and a new episode of that series gets the same model_choice', async () => {
    const ws = await workspace();
    const choice = { ...CHOICE, audio: { provider: 'mock', model: 'voxcpm' } };
    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', modelChoice: choice });
    const series = await readYamlFile(join(seriesDir, 'series.yaml'), SeriesSchema);
    expect(series.providers).toMatchObject({ image: 'fal', video: 'higgsfield', lipsync: 'comfyui', audio: 'mock' });
    expect(series.model_choice).toEqual(choice);
    await validateChangedFile(join(seriesDir, 'series.yaml'));
    const episode = await createEpisode(ws, { series: 'night-ferry', episode: 1, slug: 'night-ferry-01', budget: 10 });
    expect((await loadProject(episode)).config.model_choice).toEqual(choice);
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
    expect(options.models.groups.video).toContain('first_last_frame');
    expect(options.models.models.find((model) => model.provider === 'fal' && model.operations.image_to_video?.default)?.id).toBe('kling-4');
    expect(options.lipsyncDefaults).toMatchObject({ topview: 'fal', vast: 'comfyui', fal: 'fal' });
  });
});

describe('validate-file and model_choice', () => {
  it('warns, without failing, that a models.<role> override is ignored since the model choice replaced it', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, models: { 'video.image_to_video.fast': { params: { megapixels: 1.9 } } } }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await expect(validateChangedFile(path)).resolves.toBe('project');
      expect(warn.mock.calls.map((call) => call[0])).toEqual([expect.stringMatching(/^! models.video.image_to_video.fast is ignored since ADR 0062/)]);
    } finally {
      warn.mockRestore();
    }
  });

  it('rejects model_choice.video { provider: fal, model: unknown/model } in project.yaml and series.yaml, listing the allowed models', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, model_choice: { ...CHOICE, video: { provider: 'fal', model: 'unknown/model' } } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.video: fal has no video model "unknown\/model".*allowed: kling-4/);
    await writeFile(path, stringify({ ...config, model_choice: { video: { provider: 'higgsfield', model: 'kling-3.0', tier: 'x' } } }));
    await expect(validateChangedFile(path)).rejects.toThrow();

    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', audioProvider: 'mock', modelChoice: CHOICE });
    const seriesPath = join(seriesDir, 'series.yaml');
    const series = parse(await readFile(seriesPath, 'utf8'));
    await writeFile(seriesPath, stringify({ ...series, model_choice: { video: { provider: 'fal', model: 'unknown/model' } } }));
    await expect(validateChangedFile(seriesPath)).rejects.toThrow(/allowed: kling/);
  });

  it('rejects a group pick whose provider differs from the providers field, naming the group and both providers', async () => {
    const ws = await workspace();
    const dir = await createVideoProject(ws, { ...VIDEO, modelChoice: CHOICE });
    const path = join(dir, 'project.yaml');
    const config = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...config, providers: { ...config.providers, video: 'fal' } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.video: provider "higgsfield" differs from providers\.video "fal"/);
    await writeFile(path, stringify({ ...config, providers: { ...config.providers, lipsync: 'fal' } }));
    await expect(validateChangedFile(path)).rejects.toThrow(/model_choice\.lipsync: provider "comfyui" differs from providers\.lipsync "fal"/);

    const seriesDir = await createSeriesCanon(ws, { slug: 'night-ferry', title: 'Night Ferry', budget: 80, format: '9x16', audioProvider: 'mock', modelChoice: CHOICE });
    const seriesPath = join(seriesDir, 'series.yaml');
    const series = parse(await readFile(seriesPath, 'utf8'));
    await writeFile(seriesPath, stringify({ ...series, providers: { ...series.providers, image: 'comfyui' } }));
    await expect(validateChangedFile(seriesPath)).rejects.toThrow(/model_choice\.image: provider "fal" differs from providers\.image "comfyui"/);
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
  let catalog: ReturnType<typeof boardCatalog>;
  beforeAll(async () => {
    catalog = boardCatalog(modelCatalog(await loadModelsConfig(repo)));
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
        providers: { fal: true, higgsfield: true, topview: false, comfyui: true, vast: false },
        minimumBudgetUsd: 5, formats: ['16x9', '9x16'], series: [], slugs: [], library: [], memeDefaultBudgetUsd: 10,
        models: catalog, lipsyncDefaults: { fal: 'fal', higgsfield: 'higgsfield', topview: 'fal', comfyui: 'comfyui', vast: 'comfyui', mock: 'mock' },
      }),
    }));
    // @ts-expect-error the board's page modules are plain JS without type declarations
    wizard = await import('../packages/cli/src/board/wizard.js');
  });

  const optionsOf = (select: FakeElement) => select.children.map((o) => [o.attributes.get('value'), o.textContent]);
  const selectsOf = () => main.all().filter((e) => e.tagName === 'SELECT');
  /** A group's model select, and the provider select right before it. */
  const group = (name: string) => {
    const selects = selectsOf();
    const index = selects.findIndex((select) => select.attributes.get('data-group') === name);
    return { provider: selects[index - 1]!, model: selects[index]! };
  };
  const operation = (name: string) => selectsOf().find((select) => select.attributes.get('data-operation') === name)!;

  for (const kind of ['video', 'series', 'meme']) {
    it(`the ${kind} wizard shows the four groups; a new provider refills its models, and each operation shows what it runs on`, async () => {
      main = new FakeElement('main');
      await wizard.showWizard(kind);
      const text = main.all().map((e) => e.textContent).join('\n');
      for (const label of ['Models', 'Images – Provider', 'Basic video – Provider', 'Hard video – Provider', 'Basic lip-sync – Provider', 'Hard lip-sync – Provider', 'Audio – Provider', 'Per operation', 'First/last frame to video']) {
        expect(text).toContain(label);
      }
      const image = group('image');
      expect(optionsOf(image.model)).toEqual([
        ['flux-2-pro', 'FLUX.2 [pro] – $0.05/image'],
        ['flux-2-dev', 'FLUX.2 [dev] – $0.03/image'],
        ['nano-banana-2.1', 'Nano Banana 2.1 (2K) – $0.15/image'],
      ]);
      // The video group starts on the local default, the Max graph on its pika preset: it does every clip operation itself.
      expect(group('video').model.value).toBe('minimax-h3-max\tpika');
      expect(optionsOf(operation('first_last_frame'))[0]![1]).toBe('automatic: comfyui · MiniMax H3 Max · Pika Flex, ~1 MP');
      expect(optionsOf(operation('text_to_video'))[0]![1]).toBe('automatic: comfyui · MiniMax H3 Max · Pika Flex, ~1 MP');
      const video = group('video');
      video.provider.value = 'higgsfield';
      video.provider.onchange!();
      expect(optionsOf(group('video').model)[0]).toEqual(['happy-wan', 'Happy Wan (1080p) – $0.2/s']);
      // Happy Wan does first/last frame on Higgsfield too.
      expect(optionsOf(operation('first_last_frame'))[0]![1]).toBe('automatic: higgsfield · Happy Wan (1080p)');
      // fal has no first/last-frame model: it runs locally, and the row says so.
      video.provider.value = 'fal';
      video.provider.onchange!();
      expect(optionsOf(operation('first_last_frame'))[0]![1]).toBe('automatic: comfyui · MiniMax H3 Max · Pika Flex, ~1 MP (local, the provider cannot do it)');
      const lipsync = group('lipsync');
      lipsync.provider.value = 'comfyui';
      lipsync.provider.onchange!();
      // One option per preset of the Max graph, its default first, then the LTX lip-sync models.
      expect(optionsOf(group('lipsync').model).map(([value]) => value)).toEqual([
        'minimax-h3-max\tpika',
        'minimax-h3-max\tturbo',
        'minimax-h3-max\tfast',
        'minimax-h3-max\tdraft',
        'minimax-h3-max\tquality',
        'minimax-h3-max\tplain',
        'ltx-2.5-lipsync',
        'ltx-2.5-lipsync-quality',
      ]);
    });
  }

  it('offers an optional hard video and lip-sync model, each with the catalog hint, "same as basic" first', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    const hard = group('video_hard');
    expect(hard.provider.value).toBe('comfyui');
    const options = optionsOf(hard.model);
    expect(options[0]).toEqual(['', '– same as basic –']);
    expect(options.find(([value]) => value === 'minimax-h3-max\tquality')![1]).toContain('MiniMax H3 Max · quality');
    expect(options.find(([value]) => value === 'minimax-h3-max\tquality')![1]).toContain('2.0 MP at full size');
    expect(hard.model.value).toBe('');
    expect(optionsOf(group('lipsync_hard').model)[0]).toEqual(['', '– same as basic –']);
  });

  it('offers the Max graph on vast for video and lip-sync, one option per preset (ADR 0077)', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    const video = group('video');
    video.provider.value = 'vast';
    video.provider.onchange!();
    // The vast default preset is quality (the vast benchmark), listed first.
    const presets = ['quality', 'turbo', 'fast', 'draft', 'pika', 'plain'];
    expect(optionsOf(group('video').model).map(([value]) => value)).toEqual(presets.map((preset) => `minimax-h3-max\t${preset}`));
    expect(optionsOf(group('video').model)[0]![1]).toMatch(/^MiniMax H3 Max \(rented GPU\) · quality – rented GPU/);
    const lipsync = group('lipsync');
    lipsync.provider.value = 'vast';
    lipsync.provider.onchange!();
    expect(optionsOf(group('lipsync').model).map(([value]) => value)).toEqual(presets.map((preset) => `minimax-h3-max\t${preset}`));
  });

  it('the quality image model runs its quality edit; a picked operation goes into the choice', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    const image = group('image');
    image.provider.value = 'comfyui';
    image.provider.onchange!();
    image.model.value = 'qwen-image-quality';
    image.model.onchange!();
    expect(optionsOf(operation('image_edit'))[0]![1]).toBe('automatic: comfyui · Qwen Image 2.1 (quality)');
    expect(optionsOf(operation('background_removal'))[0]![1]).toBe('automatic: comfyui · Qwen Image 2.1 (quality)');
    expect(optionsOf(operation('image_edit')).map(([value]) => value)).toContain('comfyui\nqwen-image');
  });

  it('a provider without a catalog model for a group is not offered there; one without credentials keeps its hint', async () => {
    main = new FakeElement('main');
    await wizard.showWizard('video');
    const providers = (select: FakeElement) => optionsOf(select).map(([value]) => value);
    expect(providers(group('audio').provider)).toEqual(['mock', 'comfyui']);
    expect(providers(group('image').provider)).not.toContain('vast');
    expect(providers(group('video').provider)).toContain('vast');
    expect(optionsOf(group('lipsync').provider)).toContainEqual(['topview', 'topview (no access in .env)']);
    expect(main.all().map((e) => e.textContent).join('\n')).not.toContain('no model in config/models.yaml');
  });
});
