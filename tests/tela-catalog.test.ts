// ST-179: the tela provider, its models, and the three clip operations enter the model catalog (ADR 0071). The catalog
// stays the one place that says what runs where (ADR 0062): a tela model is picked like any other, ComfyUI stays the
// local default every other operation falls back to, and the model sets a tela operation needs are data in
// config/tela-models.yaml.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import {
  ModelChoiceSchema,
  ModelsConfigSchema,
  ProjectConfigSchema,
  TelaModelsConfigSchema,
  loadModelsConfig,
  loadTelaModels,
  modelCatalog,
  modelChoiceProblems,
  operationOfItem,
  operationTable,
  resolveOperation,
  MODEL_OPERATIONS,
  type ModelOperation,
  type ProjectConfig,
} from '@coreslopper/core';
import { formatOperationTable } from '../packages/cli/src/models-command.ts';

const root = join(import.meta.dirname, '..');
const models = await loadModelsConfig(root);
const catalog = modelCatalog(models);
const sets = await loadTelaModels(root);
const tela = models.catalog.filter((model) => model.provider === 'tela');

const providers = (overrides: Partial<ProjectConfig['providers']> = {}) =>
  ({ image: 'comfyui', video: 'comfyui', lipsync: 'comfyui', audio: 'comfyui', ...overrides }) as ProjectConfig['providers'];
const onTela = { providers: providers({ video: 'tela' }), model_choice: { video: { provider: 'tela', model: 'minimax-h3' } } } as never;
const at = (operation: ModelOperation, config: Parameters<typeof resolveOperation>[1]['config']) => {
  const resolution = resolveOperation(catalog, { operation, config });
  return `${resolution.provider}/${resolution.model.id}`;
};

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('tela catalog: what a project with a tela model choice runs on', () => {
  it('resolves the clip operations and the three new ones to tela/minimax-h3, the restore pass to tela/relayvsr', () => {
    for (const operation of ['image_to_video', 'reference_to_video', 'video_edit', 'video_extension', 'video_dub'] as const) {
      expect(at(operation, onTela), operation).toBe('tela/minimax-h3');
    }
    expect(at('video_upscale', onTela)).toBe('tela/relayvsr');
    expect(at('lipsync', { providers: providers({ lipsync: 'tela' }) } as never)).toBe('tela/minimax-h3-lipsync');
  });

  it("resolves stills to the image provider's default and every audio operation to comfyui", () => {
    expect(at('text_to_image', onTela)).toBe('comfyui/ideogram-4.6');
    for (const operation of ['voice', 'voice_design', 'sfx', 'music'] as const) expect(at(operation, onTela), operation).toMatch(/^comfyui\//);
    // The stills run on tela when the image provider is tela; the character sheet and the cutout still fall back.
    const stills = { providers: providers({ image: 'tela' }) } as never;
    expect(at('text_to_image', stills)).toBe('tela/ideogram-4.6');
    expect(at('image_edit', stills)).toBe('tela/ideogram-4.6');
    expect(at('character_sheet', stills)).toMatch(/^comfyui\//);
    expect(at('background_removal', stills)).toMatch(/^comfyui\//);
  });

  it('resolves no operation to tela for a project without a model choice on tela', () => {
    const plain = { providers: providers() } as never;
    for (const operation of MODEL_OPERATIONS) {
      if (['video_edit', 'video_extension', 'video_dub'].includes(operation)) continue;
      expect(at(operation, plain), operation).toMatch(/^comfyui\//);
    }
  });

  it('fails a clip operation only tela offers with the providers that offer it, and never falls back to comfyui', () => {
    for (const operation of ['video_edit', 'video_extension', 'video_dub'] as const) {
      const config = { providers: providers() } as never;
      expect(() => resolveOperation(catalog, { operation, config }), operation).toThrow(
        new RegExp(`comfyui has no ${operation} model in config/models.yaml; pick one of tela in model_choice.${operation}\\.`),
      );
      // A group pick on another provider's model does not hand the operation to comfyui either.
      const fal = { providers: providers({ video: 'fal' }), model_choice: { video: { provider: 'fal', model: 'kling-4' } } } as never;
      expect(() => resolveOperation(catalog, { operation, config: fal }), operation).toThrow(/pick one of tela/);
    }
  });

  it('shows the three operations and what each runs on in `models <project>`', () => {
    const lines = formatOperationTable(operationTable(catalog, onTela)).join('\n');
    expect(lines).toMatch(/video_edit\s+tela · MiniMax H3 \(Tela\) \(minimax_h3_ref2va_pruned_int8_convrot\.safetensors\)/);
    expect(lines).toMatch(/video_extension\s+tela · /);
    expect(lines).toMatch(/video_dub\s+tela · /);
    const without = formatOperationTable(operationTable(catalog, { providers: providers() } as never)).join('\n');
    expect(without).toMatch(/✖ video_edit\s+comfyui has no video_edit model.*pick one of tela/);
  });

  it('maps the generation operations of a clip edit, extension, dub, and reference module to catalog operations', () => {
    expect(operationOfItem('editVideo', 'video.edit')).toBe('video_edit');
    expect(operationOfItem('extendVideo', 'video.extension')).toBe('video_extension');
    expect(operationOfItem('dubVideo', 'video.dub')).toBe('video_dub');
    // A reference module has no catalog operation of its own: it runs with the item's reference_to_video model.
    expect(operationOfItem('bakeReference', 'video.reference')).toBe('reference_to_video');
  });
});

describe('tela catalog: tela in a project file', () => {
  const base = {
    version: 1,
    slug: 't',
    title: 'T',
    created: '2026-12-14T12:00:00.000Z',
    workflow: { version: '0.1.0' },
    budget_usd: 1,
    formats: { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 } },
  };
  const project = (providerBlock: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    ProjectConfigSchema.safeParse({ ...base, providers: providerBlock, ...extra });

  it('accepts provider tela for images, video, and lip-sync, and in a model choice', () => {
    expect(project({ image: 'mock', video: 'mock' }).success).toBe(true);
    for (const group of ['image', 'video', 'lipsync'] as const) expect(project({ image: 'mock', video: 'mock', [group]: 'tela' }).success, group).toBe(true);
    expect(ModelChoiceSchema.safeParse({ video: { provider: 'tela', model: 'minimax-h3' }, video_edit: { provider: 'tela', model: 'viggle-remake' } }).success).toBe(true);
    expect(modelChoiceProblems({ video: { provider: 'tela', model: 'minimax-h3' }, video_edit: { provider: 'tela', model: 'viggle-remake' } }, catalog)).toEqual([]);
  });

  it('refuses tela for audio, in the providers and in a model choice', () => {
    expect(project({ image: 'mock', video: 'mock', audio: 'tela' }).success).toBe(false);
    expect(ModelChoiceSchema.safeParse({ audio: { provider: 'tela', model: 'minimax-h3' } }).success).toBe(false);
  });
});

describe('tela catalog: the catalog schema', () => {
  const entry = (extra: Record<string, unknown> = {}) => ({ model: 'm.safetensors', default: true, requires: ['minimax-h3'], ...extra });
  const config = (operations: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    version: 2,
    catalog: [{ provider: 'tela', id: 't', label: 'T', operations, ...extra }],
  });

  it('refuses a tela model for an audio operation', () => {
    expect(ModelsConfigSchema.safeParse(config({ music: entry() })).error?.message).toMatch(/tela runs image, video, lipsync only; music belongs to the audio group/);
  });

  it('refuses two defaults for one tela operation, and none', () => {
    const two = { version: 2, catalog: ['a', 'b'].map((id) => ({ provider: 'tela', id, label: id, operations: { video_edit: entry() } })) };
    expect(ModelsConfigSchema.safeParse(two).error?.message).toMatch(/tela needs exactly one video_edit model with default: true, not 2/);
    expect(ModelsConfigSchema.safeParse(config({ video_edit: entry({ default: false }) })).error?.message).toMatch(/not 0/);
  });

  it('refuses control and requires on a model that is not tela, and an h3 form that is neither base nor ref', () => {
    const fal = (operation: Record<string, unknown>) => ({ version: 2, catalog: [{ provider: 'fal', id: 'f', label: 'F', operations: { image_to_video: { model: 'x', default: true, ...operation } } }] });
    expect(ModelsConfigSchema.safeParse(fal({ control: true })).error?.message).toMatch(/control and requires are fields of tela models/);
    expect(ModelsConfigSchema.safeParse(fal({ requires: ['minimax-h3'] })).error?.message).toMatch(/control and requires are fields of tela models/);
    expect(ModelsConfigSchema.safeParse(config({ video_edit: entry({ h3: 'both' }) })).success).toBe(false);
    expect(ModelsConfigSchema.safeParse(config({ video_edit: entry({ h3: 'ref', control: true }) })).success).toBe(true);
  });

  it('refuses an h3 form on a provider whose table row runs no plain MiniMax H3, and accepts it on tela and vast', () => {
    const at = (provider: string, operation: string) => ({
      version: 2,
      catalog: [{ provider, id: 'm', label: 'M', operations: { [operation]: { model: 'x', default: true, h3: 'base', ...(provider === 'tela' ? { requires: ['minimax-h3'] } : {}) } } }],
    });
    expect(ModelsConfigSchema.safeParse(at('comfyui', 'image_to_video')).error?.message).toMatch(/h3 marks a plain MiniMax H3 model, which comfyui does not run/);
    expect(ModelsConfigSchema.safeParse(at('fal', 'image_to_video')).success).toBe(false);
    expect(ModelsConfigSchema.safeParse(at('tela', 'image_to_video')).success).toBe(true);
    expect(ModelsConfigSchema.safeParse(at('vast', 'image_to_video')).success).toBe(true);
  });

  it('needs requires on every tela operation', () => {
    expect(ModelsConfigSchema.safeParse(config({ video_edit: { model: 'm', default: true } })).error?.message).toMatch(/a tela operation lists the model sets it needs in requires/);
  });

  /** A copy of the config folder whose two files a test may change before loading the catalog from it. */
  async function workspace(
    editModels: (models: { catalog: Array<{ provider: string; id: string; operations: Record<string, { requires?: string[]; control?: true }> }> }) => void = () => {},
    editSets: (sets: { sets: Record<string, { control?: true }> }) => void = () => {},
  ): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'cs-tela-catalog-'));
    temporary.push(dir);
    await cp(join(root, 'config'), join(dir, 'config'), { recursive: true });
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
    for (const [file, edit] of [
      ['models.yaml', editModels],
      ['tela-models.yaml', editSets],
    ] as const) {
      const path = join(dir, 'config', file);
      const data = parse(await readFile(path, 'utf8'));
      (edit as (value: unknown) => void)(data);
      await writeFile(path, stringify(data));
    }
    return dir;
  }
  const problems = async (dir: string) => {
    const error = (await loadModelsConfig(dir).then(() => undefined, (caught: unknown) => caught)) as { message: string; details?: unknown } | undefined;
    expect(error?.message).toMatch(/Invalid .*models\.yaml/);
    return JSON.stringify(error?.details ?? error?.message);
  };

  it('refuses, when the file is loaded, a requires entry that config/tela-models.yaml does not list', async () => {
    const dir = await workspace((models) => {
      models.catalog.find((model) => model.provider === 'tela' && model.id === 'relayvsr')!.operations.video_upscale!.requires = ['relayvsr', 'no-such-set'];
    });
    expect(await problems(dir)).toMatch(/requires the model set \\?"no-such-set\\?", which config\/tela-models\.yaml does not list/);
  });

  it('reports one error that names the file when config/tela-models.yaml is missing', async () => {
    const dir = await workspace();
    await rm(join(dir, 'config', 'tela-models.yaml'));
    const text = await problems(dir);
    expect(text.match(/config\/tela-models\.yaml is missing/g)).toHaveLength(1);
    expect(text).not.toMatch(/does not list/);
  });

  it('links an operation with control: true to exactly one model set with control: true', async () => {
    const none = await workspace(undefined, (sets) => {
      for (const set of Object.values(sets.sets)) delete set.control;
    });
    expect(await problems(none)).toMatch(/needs exactly one model set with control: true, not 0/);
    expect(Object.entries(sets.sets).filter(([, set]) => set.control).map(([name]) => name)).toEqual(['minimax-h3-controlnet']);
    const two = { ...sets, sets: { ...sets.sets, 'minimax-h3': { ...sets.sets['minimax-h3']!, control: true as const } } };
    expect(TelaModelsConfigSchema.safeParse(two).error?.message).toMatch(/at most one model set is the control set/);
  });
});

describe('tela catalog: the tela models of the catalog', () => {
  it('lists the models of the story, all at price 0, with the sets they run on', () => {
    expect(tela.map((model) => model.id)).toEqual([
      'minimax-h3',
      'minimax-h3-quality',
      'minimax-h3-quality-int4',
      'minimax-h3-anyflow',
      'viggle-remake',
      'minimax-h3-lipsync',
      'relayvsr',
      'seedvr2',
      'ideogram-4.6',
      'minimax-h3-image',
    ]);
    for (const model of tela) {
      for (const [operation, entry] of Object.entries(model.operations)) {
        expect(entry!.pricing, `${model.id} ${operation}`).toEqual({ unit: 'request', usd: 0 });
        expect(entry!.requires?.length, `${model.id} ${operation} names its sets`).toBeGreaterThan(0);
      }
    }
    const operations = (id: string) => Object.keys(tela.find((model) => model.id === id)!.operations);
    expect(operations('minimax-h3')).toEqual(['text_to_video', 'image_to_video', 'first_last_frame', 'reference_to_video', 'video_edit', 'video_extension', 'video_dub']);
    expect(operations('minimax-h3-quality')).toEqual(['text_to_video', 'image_to_video', 'first_last_frame']);
    expect(operations('minimax-h3-anyflow')).toEqual(['text_to_video', 'reference_to_video']);
    expect(operations('viggle-remake')).toEqual(['video_edit']);
    expect(operations('minimax-h3-lipsync')).toEqual(['lipsync']);
    expect(operations('relayvsr')).toEqual(['video_upscale']);
    expect(operations('seedvr2')).toEqual(['video_upscale']);
    expect(operations('ideogram-4.6')).toEqual(['text_to_image', 'image_edit']);
    expect(operations('minimax-h3-image')).toEqual(['text_to_image', 'image_edit']);
  });

  it('makes the model of the story the default, and only that one', () => {
    const defaults = tela.flatMap((model) => Object.entries(model.operations).filter(([, entry]) => entry!.default).map(([operation]) => `${model.id}:${operation}`));
    expect(defaults.sort()).toEqual(
      [
        'minimax-h3:text_to_video',
        'minimax-h3:image_to_video',
        'minimax-h3:first_last_frame',
        'minimax-h3:reference_to_video',
        'minimax-h3:video_edit',
        'minimax-h3:video_extension',
        'minimax-h3:video_dub',
        'minimax-h3-lipsync:lipsync',
        'relayvsr:video_upscale',
        'ideogram-4.6:text_to_image',
        'ideogram-4.6:image_edit',
      ].sort(),
    );
  });

  it('marks the plain H3 models with their prompt form, the vast ones too, and the four clip operations as control', () => {
    const entry = (provider: string, id: string, operation: ModelOperation) => models.catalog.find((model) => model.provider === provider && model.id === id)!.operations[operation]!;
    expect(entry('tela', 'minimax-h3', 'first_last_frame')).toMatchObject({ h3: 'base', model: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors' });
    expect(entry('tela', 'minimax-h3', 'reference_to_video').h3).toBe('ref');
    expect(entry('tela', 'minimax-h3', 'video_edit').h3).toBe('ref');
    expect(entry('tela', 'minimax-h3-lipsync', 'lipsync').h3).toBe('ref');
    for (const operation of ['text_to_video', 'image_to_video', 'first_last_frame', 'reference_to_video'] as const) {
      expect(entry('tela', 'minimax-h3', operation).control, operation).toBe(true);
    }
    for (const operation of ['video_edit', 'video_extension', 'video_dub'] as const) expect(entry('tela', 'minimax-h3', operation).control, operation).toBeUndefined();
    expect(entry('tela', 'minimax-h3', 'first_last_frame').maxDuration).toBe(27);
    const vast = models.catalog.filter((model) => model.provider === 'vast').flatMap((model) => Object.entries(model.operations).map(([operation, e]) => [model.id, operation, e!.h3] as const));
    expect(vast.length).toBeGreaterThan(0);
    for (const [id, operation, h3] of vast) expect(h3, `vast/${id} ${operation}`).toBe(operation === 'reference_to_video' || operation === 'lipsync' ? 'ref' : 'base');
    // Pika models take a Flex or FL2VA prompt: no h3 form, and no other provider has one.
    for (const model of models.catalog.filter((candidate) => !['tela', 'vast'].includes(candidate.provider))) {
      for (const [operation, e] of Object.entries(model.operations)) expect(e!.h3, `${model.provider}/${model.id} ${operation}`).toBeUndefined();
    }
  });

  it('names the licence of its files in the notes of the entries that run on the licensed models', () => {
    const notes = (id: string) => Object.values(tela.find((model) => model.id === id)!.operations).map((entry) => entry!.notes ?? '').join(' ');
    expect(notes('ideogram-4.6')).toMatch(/Non-Commercial.*USD 1 million/s);
    // Tela 0.5.20 does not list the checkpoint: both entries name the first version that runs it.
    for (const operation of ['text_to_image', 'image_edit'] as const) {
      expect(tela.find((model) => model.id === 'ideogram-4.6')!.operations[operation]!.notes, operation).toMatch(/needs Tela 0\.5\.21 or later/);
    }
    expect(notes('minimax-h3')).toMatch(/community licen[cs]e/i);
    expect(notes('minimax-h3-image')).toMatch(/community licen[cs]e/i);
    expect(notes('viggle-remake')).toMatch(/community licen[cs]e/i);
    expect(notes('relayvsr')).toMatch(/Apache-2\.0/);
    expect(notes('seedvr2')).toMatch(/Apache-2\.0/);
    expect(notes('minimax-h3-anyflow')).toMatch(/Apache-2\.0/);
  });
});

describe('tela catalog: config/tela-models.yaml', () => {
  const setNames = [
    'minimax-h3',
    'minimax-h3-int4',
    'minimax-h3-image',
    'minimax-h3-controlnet',
    'anyflow2',
    'viggle-remake',
    'relayvsr',
    'seedvr2',
    'ideogram-4.6',
  ];

  it('lists the sets of the story', () => {
    expect(Object.keys(sets.sets)).toEqual(setNames);
  });

  it('names a repository, a licence with its page, and a size for every file', () => {
    for (const [name, set] of Object.entries(sets.sets)) {
      for (const file of set.files) {
        const label = `${name}: ${file.path}`;
        expect(file.repo, label).toMatch(/^[\w.-]+\/[\w.-]+$/);
        expect(file.license, label).not.toBe('');
        expect(file.license_url, label).toMatch(/^https:\/\//);
        expect(file.size, label).toBeGreaterThan(0);
      }
    }
  });

  it('puts every file in the Tela folder it is read from, and the INT4 checkpoints out of dit/', () => {
    for (const set of Object.values(sets.sets)) {
      for (const file of set.files) {
        if (file.path.startsWith('dit/')) expect(file.folder).toBe('diffusion_models');
        const first = file.path.split('/')[0];
        if (first === file.folder) expect(file.path.split('/').length).toBe(2);
      }
    }
    expect(sets.sets['minimax-h3']!.files.map((file) => file.path.split('/').at(-1))).toEqual([
      'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
      'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
      'qwen3vl_32b_minimax_h3_int4.safetensors',
      'minimax_h3_video_vae_int8_convrot.safetensors',
      'minimax_h3_audio_vae_fp32.safetensors',
      'pika_h3_flex_ref2va_v1_bf16.safetensors',
      'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
      'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
    ]);
  });

  it('marks only the Ideogram files gated, and the ControlNet patch as the control set', () => {
    const gated = Object.entries(sets.sets).filter(([, set]) => set.files.some((file) => file.gated)).map(([name]) => name);
    expect(gated).toEqual(['ideogram-4.6']);
    expect(Object.entries(sets.sets).filter(([, set]) => set.control).map(([name]) => name)).toEqual(['minimax-h3-controlnet']);
  });

  it('is required by the INT4 bench model only for the INT4 set, and every set a tela operation requires exists', () => {
    const required = new Set<string>();
    for (const model of tela) {
      for (const [operation, entry] of Object.entries(model.operations)) {
        for (const set of entry!.requires ?? []) {
          required.add(set);
          expect(Object.keys(sets.sets), `${model.id} ${operation} requires ${set}`).toContain(set);
        }
      }
    }
    // The INT4 checkpoints are the set of one model, minimax-h3-quality-int4, which measures them against the INT8 ones (ST-205).
    expect(tela.filter((model) => Object.values(model.operations).some((entry) => entry!.requires?.includes('minimax-h3-int4'))).map((model) => model.id)).toEqual(['minimax-h3-quality-int4']);
    // A set only a control video needs is no clip operation's requirement; the catalog says control: true instead.
    expect(required.has('minimax-h3-controlnet')).toBe(false);
    expect([...required].sort()).toEqual(setNames.filter((name) => name !== 'minimax-h3-controlnet').sort());
    expect(tela.some((model) => Object.values(model.operations).some((entry) => entry!.control))).toBe(true);
  });

  it('refuses a set without files, a file without a size, and a repository that is not owner/name', () => {
    const file = { repo: 'a/b', path: 'x.safetensors', folder: 'vae', size: 1, license: 'mit', license_url: 'https://example.org/l' };
    const parse = (value: unknown) => TelaModelsConfigSchema.safeParse({ version: 1, sets: { s: value } });
    expect(parse({ label: 'S', files: [file] }).success).toBe(true);
    expect(parse({ label: 'S', files: [] }).success).toBe(false);
    expect(parse({ label: 'S', files: [{ ...file, size: undefined }] }).success).toBe(false);
    expect(parse({ label: 'S', files: [{ ...file, repo: 'no-slash' }] }).success).toBe(false);
    expect(parse({ label: 'S', files: [{ ...file, license: undefined }] }).success).toBe(false);
  });

  it('refuses a repository with a . or .. part and a path that is absolute or climbs out', () => {
    const file = { repo: 'a/b', path: 'vae/x.safetensors', folder: 'vae', size: 1, license: 'mit', license_url: 'https://example.org/l' };
    const parse = (value: unknown) => TelaModelsConfigSchema.safeParse({ version: 1, sets: { s: { label: 'S', files: [value] } } });
    expect(parse(file).success).toBe(true);
    for (const repo of ['../..', './x', 'a/..', 'a/.b', '.a/b', '../a', 'a/b/c', 'a\\b', '/a/b']) expect(parse({ ...file, repo }).success, repo).toBe(false);
    for (const path of ['/etc/passwd', '../x.safetensors', 'a/../x.safetensors', 'a//x.safetensors', './x.safetensors', 'a/./x', 'a/', 'C:\\x', '~/x', '.hidden', 'a\\x']) {
      expect(parse({ ...file, path }).success, path).toBe(false);
    }
    for (const path of ['x.safetensors', 'dit/minimax-h3-fl2va-int4.safetensors', 'loras/a_b-c.v1.0_x.safetensors']) expect(parse({ ...file, path }).success, path).toBe(true);
  });
});
