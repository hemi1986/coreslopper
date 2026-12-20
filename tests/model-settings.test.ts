import { describe, expect, it } from 'vitest';
import {
  ModelCatalogSchema,
  ModelChoiceSchema,
  loadModelsConfig,
  modelCatalog,
  modelChoiceProblems,
  resolveModel,
  type ModelChoice,
} from '@coreslopper/core';
import { formatOperationTable } from '../packages/cli/src/models-command.js';
import { operationTable } from '@coreslopper/core';

// A model with settings (ADR 0077): the user's pick names the model, a preset of it and single settings; the catalog
// lists what may be set. The shot type never changes them.

const providers = { image: 'comfyui', video: 'comfyui', lipsync: 'comfyui' } as never;
const run = async (
  choice: ModelChoice,
  operation: 'image_to_video' | 'reference_to_video' | 'video_ripple' | 'lipsync' = 'image_to_video',
) =>
  resolveModel(modelCatalog(await loadModelsConfig()), { operation, config: { providers, model_choice: choice } });

describe('a pick of a model with settings', () => {
  it('runs the default preset when the pick names none', async () => {
    const resolved = await run({ video: { provider: 'comfyui', model: 'minimax-h3-max' } });
    expect(resolved).toMatchObject({ catalogId: 'minimax-h3-max', model: 'h3-max', preset: 'pika', label: 'MiniMax H3 Max · Pika Flex, ~1 MP' });
    expect(resolved.params).toEqual({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
  });

  it('runs the preset of the pick, and its settings over the preset', async () => {
    const resolved = await run({
      video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'pika', settings: { megapixels: 1.5, better_sound: false } },
    });
    expect(resolved.preset).toBe('pika');
    expect(resolved.settings).toEqual({ megapixels: 1.5, better_sound: false });
    expect(resolved.params).toEqual({ speed: 'Pika Flex', upscale: 'Off', megapixels: 1.5, better_sound: false });
  });

  it('gives every operation of the model the same settings, but keeps what an operation fixes itself', async () => {
    const pick = { provider: 'comfyui', model: 'minimax-h3-max', preset: 'quality' } as const;
    expect((await run({ video: pick }, 'reference_to_video')).params).toMatchObject({ speed: 'Pika Flex', megapixels: 2 });
    // A Ripple edits at its own size.
    expect((await run({ video: pick }, 'video_ripple')).params).toMatchObject({ megapixels: 0.52, upscale: 'Steppe 2x' });
  });

  it('lip-sync runs on the video pick and its settings when no lip-sync pick is set; the sound pass stays off', async () => {
    const video = { provider: 'comfyui', model: 'minimax-h3-max', preset: 'quality', settings: { megapixels: 1.5 } } as const;
    const resolved = await run({ video }, 'lipsync');
    expect(resolved).toMatchObject({ catalogId: 'minimax-h3-max', model: 'h3-max', preset: 'quality', h3: 'ref', h3Max: true });
    expect(resolved.params).toEqual({ speed: 'Pika Flex', upscale: 'Off', megapixels: 1.5, better_sound: false });
    // A lip-sync pick wins, on the project or on the shot.
    const own = await run({ video, lipsync: { provider: 'comfyui', model: 'ltx-2.5-lipsync' } }, 'lipsync');
    expect(own.catalogId).toBe('ltx-2.5-lipsync');
    // A video model that does not lip-sync leaves it to the lip-sync default.
    const ltx = await run({ video: { provider: 'comfyui', model: 'ltx-2.5' } }, 'lipsync');
    expect(ltx.catalogId).not.toBe('ltx-2.5');
    // The shot's video pick stands in on its shot.
    const catalog = modelCatalog(await loadModelsConfig());
    const shot = resolveModel(catalog, {
      operation: 'lipsync',
      config: { providers, model_choice: {} },
      shot: { id: 'shot-004', choice: { video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'pika' } } },
    });
    expect(shot).toMatchObject({ catalogId: 'minimax-h3-max', preset: 'pika' });
    // Lip-sync at another provider than the video pick's keeps that provider.
    const cloud = resolveModel(catalog, {
      operation: 'lipsync',
      config: { providers: { image: 'comfyui', video: 'comfyui', lipsync: 'fal' } as never, model_choice: { video } },
    });
    expect(cloud.provider).toBe('fal');
  });

  it('reads an earlier id of the model as the model on that preset; a preset of the pick wins', async () => {
    const byAlias = await run({ video: { provider: 'comfyui', model: 'minimax-h3-max-draft' } });
    expect(byAlias).toMatchObject({ catalogId: 'minimax-h3-max', preset: 'draft' });
    expect(byAlias.params).toMatchObject({ speed: 'pi-H3 4 steps', upscale: 'RelayVSR 2x', megapixels: 0.9 });
    const own = await run({ video: { provider: 'comfyui', model: 'minimax-h3-max-draft', preset: 'plain' } });
    expect(own.preset).toBe('plain');
  });

  it('a hard pick takes a preset and settings like any pick', async () => {
    const choice = ModelChoiceSchema.parse({
      video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'pika' },
      video_hard: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'quality', settings: { speed: 'None' } },
    }) as ModelChoice;
    expect(modelChoiceProblems(choice, modelCatalog(await loadModelsConfig()))).toEqual([]);
  });

  it('names an unknown preset, an unknown setting and a value outside the setting', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const problems = (pick: Record<string, unknown>) => modelChoiceProblems({ video: { provider: 'comfyui', model: 'minimax-h3-max', ...pick } } as ModelChoice, catalog);
    expect(problems({ preset: 'ultra' })).toEqual([
      'model_choice.video: comfyui/minimax-h3-max has no preset "ultra"; allowed: turbo, fast, draft, pika, quality, plain',
    ]);
    expect(problems({ settings: { steps: 20 } })).toEqual([
      'model_choice.video: comfyui/minimax-h3-max has no setting "steps"; allowed: speed, megapixels, upscale, better_sound, weights',
    ]);
    expect(problems({ settings: { speed: 'Warp' } })[0]).toContain('setting speed: Warp is not allowed; allowed: pi-H3 4 steps');
    expect(problems({ settings: { megapixels: 8 } })).toEqual([
      'model_choice.video: comfyui/minimax-h3-max setting megapixels: 8 is not allowed; at most 3.5',
    ]);
    // A model without settings takes none.
    expect(modelChoiceProblems({ video: { provider: 'comfyui', model: 'ltx-2.5', preset: 'quality' } } as ModelChoice, catalog)).toEqual([
      'model_choice.video: comfyui/ltx-2.5 has no presets',
    ]);
    await expect(run({ video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'ultra' } })).rejects.toThrow('has no preset "ultra"');
  });

  it('models names the preset and what the run sets', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const config = { providers, model_choice: { video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'pika', settings: { megapixels: 1.5 } } } } as never;
    const line = formatOperationTable(operationTable(catalog, config)).find((row) => row.includes('image_to_video'))!;
    expect(line).toContain('comfyui · MiniMax H3 Max · Pika Flex, ~1 MP (h3-max) · speed Pika Flex, megapixels 1.5, upscale Off, better_sound false');
  });
});

describe('the catalog checks a model with settings', () => {
  const model = (extra: Record<string, unknown>) => ({
    provider: 'comfyui',
    id: 'a',
    label: 'A',
    settings: { speed: { options: ['fast', 'slow'] }, megapixels: { min: 0.5, max: 2 } },
    presets: { quick: { label: 'quick', default: true, params: { speed: 'fast', megapixels: 1 } } },
    operations: { image_to_video: { model: 'wf', default: true } },
    ...extra,
  });
  const issues = (catalog: unknown[]) => {
    const parsed = ModelCatalogSchema.safeParse(catalog);
    return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
  };

  it('accepts presets of the settings, one of them the default', () => {
    expect(issues([model({})])).toEqual([]);
  });

  it('refuses a preset that sets what the model does not offer, and a value outside a setting', () => {
    expect(issues([model({ presets: { quick: { label: 'quick', default: true, params: { steps: 4 } } } })])).toEqual([
      'catalog: comfyui/a preset "quick" sets steps to 4; the model has no such setting',
    ]);
    expect(issues([model({ presets: { quick: { label: 'quick', default: true, params: { megapixels: 4 } } } })])).toEqual([
      'catalog: comfyui/a preset "quick" sets megapixels to 4; at most 2',
    ]);
  });

  it('refuses presets without exactly one default, and an alias of an unknown preset or a taken id', () => {
    expect(issues([model({ presets: { quick: { label: 'quick', params: { speed: 'fast' } } } })])).toEqual([
      'catalog: comfyui/a needs exactly one preset with default: true',
    ]);
    expect(issues([model({ aliases: { 'a-old': 'gone' } })])).toEqual(['catalog: comfyui/a alias "a-old" names the unknown preset "gone"']);
    const other = { provider: 'comfyui', id: 'b', label: 'B', operations: { text_to_video: { model: 'wf2', default: true } } };
    expect(issues([model({ aliases: { b: 'quick' } }), other])).toEqual(['catalog: comfyui lists "b" twice']);
  });
});
