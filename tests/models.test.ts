import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  ModelChoiceSchema,
  ModelsConfigSchema,
  defaultLipSyncProvider,
  loadModelsConfig,
  modelCatalog,
  modelChoiceProblems,
  operationOfItem,
  providerForRole,
  resolveOperation,
  type ProjectConfig,
} from '../packages/core/src/index.ts';

// The one resolution rule of the model catalog (ADR 0062): shot operation > shot group > project operation >
// project group > the provider's default > the local default.

const catalog = modelCatalog(await loadModelsConfig());
const providers = (overrides: Partial<ProjectConfig['providers']> = {}) =>
  ({ image: 'fal', video: 'fal', lipsync: 'fal', audio: 'comfyui', ...overrides }) as ProjectConfig['providers'];
const resolve = (operation: Parameters<typeof resolveOperation>[1]['operation'], config: Parameters<typeof resolveOperation>[1]['config'], extra = {}) =>
  resolveOperation(catalog, { operation, config, ...extra });

describe('resolving an operation', () => {
  it("runs the provider's default when nothing picks a model", () => {
    const edit = resolve('image_edit', { providers: providers() });
    expect([edit.provider, edit.model.id, edit.entry.model, edit.source]).toEqual(['fal', 'flux-2-pro', 'fal-ai/flux-2-pro/edit', 'default']);
    expect(resolve('lipsync', { providers: providers({ lipsync: 'higgsfield' }) }).entry.model).toBe('higgsfield-ai/speak');
  });

  it('runs an operation the provider lacks on the local default', () => {
    const removal = resolve('background_removal', { providers: providers() });
    expect([removal.provider, removal.entry.model, removal.source]).toEqual(['comfyui', 'qwen-bg-remove', 'local']);
  });

  it("the group's model runs every operation it does; another goes to its provider's default", () => {
    const config = { providers: providers({ image: 'comfyui' }), model_choice: { image: { provider: 'comfyui', model: 'qwen-image-quality' } } } as never;
    expect(resolve('text_to_image', config).entry.model).toBe('qwen-t2i-quality');
    expect(resolve('image_edit', config).entry.model).toBe('qwen-edit-quality');
    expect(resolve('character_sheet', config).entry.model).toBe('qwen-edit-quality');
  });

  it("an operation's own pick wins over the group's, and a shot's over the project's", () => {
    const config = {
      providers: providers({ video: 'comfyui' }),
      model_choice: { video: { provider: 'comfyui', model: 'minimax-h3-pika' }, first_last_frame: { provider: 'comfyui', model: 'ltx-2.5-quality' } },
    } as never;
    // The group's pick names an earlier id of the Max model: it runs that model on the id's preset.
    expect(resolve('image_to_video', config)).toMatchObject({ entry: { model: 'h3-max' }, preset: 'pika' });
    expect(resolve('first_last_frame', config).entry.model).toBe('ltx-flf2v-quality');
    const shot = { id: 'shot-004', choice: { video: { provider: 'fal', model: 'kling-4-flash' } } } as never;
    const clip = resolve('image_to_video', config, { shot });
    expect([clip.provider, clip.entry.model, clip.source, clip.shot]).toEqual(['fal', 'kling/v4/flash/image-to-video', 'shot', 'shot-004']);
    // The shot's video model has no first/last frame, but the project names one for that operation.
    expect(resolve('first_last_frame', config, { shot }).entry.model).toBe('ltx-flf2v-quality');
  });

  it('a batch provider override keeps a pick at that provider, else takes its default, and never falls back', () => {
    const config = { providers: providers(), model_choice: { video: { provider: 'fal', model: 'kling-4-flash' } } } as never;
    expect(resolve('image_to_video', config, { provider: 'fal' }).entry.model).toBe('kling/v4/flash/image-to-video');
    expect(resolve('image_to_video', config, { provider: 'higgsfield' }).entry.model).toBe('alibaba/happy-wan/image-to-video');
    expect(() => resolve('music', config, { provider: 'fal' })).toThrow(/fal has no music model.*comfyui/);
  });

  it('refuses a pick the catalog does not list, naming what is allowed', () => {
    const config = { providers: providers(), model_choice: { video: { provider: 'fal', model: 'unknown/model' } } } as never;
    expect(() => resolve('image_to_video', config)).toThrow(ConfigError);
    expect(() => resolve('image_to_video', config)).toThrow(/fal has no video model "unknown\/model".*allowed: kling-4/);
  });

  it('reads the keys and slugs of ADR 0060: keyframe as image, clip as video, a slug as its model', () => {
    const parsed = ModelChoiceSchema.parse({ keyframe: { provider: 'comfyui', model: 'qwen-edit-quality' }, clip: { provider: 'comfyui', model: 'ltx-i2v-quality' } });
    expect(parsed).toEqual({ image: { provider: 'comfyui', model: 'qwen-edit-quality' }, video: { provider: 'comfyui', model: 'ltx-i2v-quality' } });
    const config = { providers: providers({ image: 'comfyui', video: 'comfyui' }), model_choice: parsed } as never;
    expect(resolve('text_to_image', config).model.id).toBe('qwen-image-quality');
    expect(resolve('image_to_video', config).model.id).toBe('ltx-2.5-quality');
    // The slug of a graph that is gone names no model: the pick is refused with the models the provider has.
    const gone = { providers: providers({ video: 'comfyui' }), model_choice: { video: { provider: 'comfyui', model: 'pika-h3-flf2va' } } } as never;
    expect(() => resolve('image_to_video', gone)).toThrow(/comfyui has no video model "pika-h3-flf2va".*allowed: minimax-h3-max, ltx-2\.5/);
    expect(ModelChoiceSchema.parse({ keyframe: { provider: 'fal', model: 'a' }, image: { provider: 'fal', model: 'b' } })).toEqual({ image: { provider: 'fal', model: 'b' } });
  });

  it('the mock runs every operation offline, standing in for fal, else for the local model', () => {
    const config = { providers: { image: 'mock', video: 'mock', lipsync: 'mock', audio: 'mock' } } as never;
    expect(resolve('image_to_video', config)).toMatchObject({ provider: 'mock', entry: { model: 'kling/v4/image-to-video' } });
    expect(resolve('voice', config)).toMatchObject({ provider: 'mock', entry: { model: 'voxcpm-clone' } });
  });
});

describe('the catalog file', () => {
  it('needs exactly one default per provider and operation, and no model id twice', () => {
    const base = { version: 2, catalog: [{ provider: 'fal', id: 'a', label: 'A', operations: { text_to_image: { model: 'x' } } }] };
    expect(() => ModelsConfigSchema.parse(base)).toThrow(/fal needs exactly one text_to_image model with default: true, not 0/);
    const twice = { version: 2, catalog: [0, 1].map(() => ({ provider: 'fal', id: 'a', label: 'A', operations: { text_to_image: { model: 'x', default: true } } })) };
    expect(() => ModelsConfigSchema.parse(twice)).toThrow(/lists \\?"a\\?" twice/);
    expect(() => ModelsConfigSchema.parse({ version: 2, catalog: [{ provider: 'vast', id: 'v', label: 'V', operations: { music: { model: 'm', default: true } } }] })).toThrow(/vast runs video, lipsync only; music belongs to the audio group/);
    // ST-232, ADR 0077: the Max graph is a ComfyUI workflow, local or on vast, that takes the H3 Prompt.
    const max = (provider: string, entry: Record<string, unknown>) => ({
      version: 2,
      catalog: [{ provider, id: 'm', label: 'M', operations: { text_to_video: { model: 'h3-max', default: true, h3Max: true, ...entry } } }],
    });
    expect(() => ModelsConfigSchema.parse(max('comfyui', {}))).toThrow(/h3Max marks a MiniMax H3 Max model, which runs where plain H3 runs, and needs h3.*comfyui\/m is not one or lacks h3/);
    expect(() => ModelsConfigSchema.parse(max('fal', { h3: 'base' }))).toThrow(/h3 marks a plain MiniMax H3 model/);
    expect(() => ModelsConfigSchema.parse(max('comfyui', { h3: 'base' }))).not.toThrow();
    expect(() => ModelsConfigSchema.parse(max('vast', { h3: 'base' }))).not.toThrow();
  });

  it('names a pick of the wrong group or an unknown model', () => {
    expect(modelChoiceProblems({ lipsync: { provider: 'comfyui', model: 'qwen-image' } }, catalog)).toEqual([
      expect.stringMatching(/model_choice.lipsync: comfyui has no lipsync "qwen-image".*allowed: minimax-h3-max, ltx-2.5-lipsync, ltx-2.5-lipsync-quality/),
    ]);
    expect(modelChoiceProblems({ image: { provider: 'fal', model: 'flux-2-dev' }, first_last_frame: { provider: 'topview', model: 'wan-3.0' } }, catalog)).toEqual([]);
  });
});

describe('operations and providers of a batch item', () => {
  it('maps the generation operation and the role to a catalog operation', () => {
    expect(operationOfItem('editImage', 'image.edit')).toBe('image_edit');
    expect(operationOfItem('editImage', 'image.background_removal')).toBe('background_removal');
    expect(operationOfItem('editImage', 'image.character_sheet')).toBe('character_sheet');
    expect(operationOfItem('imageToVideo', 'video.image_to_video.fast')).toBe('image_to_video');
    expect(operationOfItem('generateAudio', 'audio.voice_design')).toBe('voice_design');
    expect(() => operationOfItem('generateAudio', 'audio.unknown')).toThrow(/needs the role audio.voice/);
  });

  it('routes roles and lip-sync to the configured providers', () => {
    expect(providerForRole({ providers: providers({ image: 'higgsfield' }) }, 'image.keyframe')).toBe('higgsfield');
    expect(providerForRole({ providers: { image: 'fal', video: 'topview' } }, 'video.lipsync')).toBe(defaultLipSyncProvider('topview'));
    expect(providerForRole({ providers: { image: 'fal', video: 'fal' } }, 'audio.voice')).toBe('comfyui');
  });
});
