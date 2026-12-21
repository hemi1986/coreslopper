// The vast provider runs the MiniMax H3 Max graph of comfyui/workflows/, as the local server does (ADR 0059, ADR 0077).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultPreset, loadModelsConfig, modelCatalog, resolveModel, type ProjectConfig } from '@coreslopper/core';
import { VastProvider, type ComfyWorkflow } from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function stringInputs(workflow: ComfyWorkflow): string[] {
  return Object.values(workflow).flatMap((node) => Object.values(node.inputs).filter((value): value is string => typeof value === 'string'));
}

describe('the vast models in config/models.yaml', () => {
  it('offers minimax-h3-max with the same graph, settings and preset params as the local server, quality as its default', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const vast = catalog.models.filter((model) => model.provider === 'vast' && !model.hidden);
    expect(vast.map((model) => model.id)).toEqual(['minimax-h3-max']);
    const local = catalog.models.find((model) => model.provider === 'comfyui' && model.id === 'minimax-h3-max')!;
    const [max] = vast;
    expect(max!.settings).toEqual(local.settings);
    const params = (presets: typeof local.presets) => Object.fromEntries(Object.entries(presets ?? {}).map(([name, preset]) => [name, preset.params]));
    expect(params(max!.presets)).toEqual(params(local.presets));
    expect(defaultPreset(local)).toBe('pika');
    // The vast benchmark (docs/providers.md): Pika Flex at 2.0 MP scored best on the rented GPU.
    expect(defaultPreset(max!)).toBe('quality');
    expect(Object.keys(max!.operations).sort()).toEqual(Object.keys(local.operations).sort());
    for (const entry of Object.values(max!.operations)) {
      expect(entry!.model).toBe('h3-max');
      expect(entry!.h3Max).toBe(true);
    }
    expect(max!.settings!.weights!.options).toEqual(['int8', 'pruned-bf16', 'bf16']);
  });

  it('reads the earlier vast ids as presets of the Max graph', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const providers = { image: 'comfyui', video: 'vast', lipsync: 'vast' } as ProjectConfig['providers'];
    for (const [id, preset] of [
      ['minimax-h3', 'plain'],
      ['minimax-h3-fhd', 'quality'],
      ['minimax-h3-lipsync', 'plain'],
      ['minimax-h3-fhd-lipsync', 'quality'],
    ] as const) {
      const config = { providers, model_choice: { video: { provider: 'vast', model: id } } } as unknown as ProjectConfig;
      expect(resolveModel(catalog, { operation: 'image_to_video', config }), id).toMatchObject({
        catalogId: 'minimax-h3-max',
        preset,
      });
    }
    expect(resolveModel(catalog, { operation: 'lipsync', config: { providers } as ProjectConfig })).toMatchObject({
      provider: 'vast',
      catalogId: 'minimax-h3-max',
    });
  });
});

describe('the Max graph on the rental', () => {
  it('builds the h3-max graph from comfyui/workflows with the weights of the pick', async () => {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-vast-max-'));
    temporary.push(root);
    await mkdir(join(root, 'out'), { recursive: true });
    const frame = join(root, 'frame.png');
    await writeFile(frame, 'frame');
    const vast = new VastProvider({
      env: { VAST_COMFYUI_URL: 'https://quiet-words.trycloudflare.com', VAST_COMFYUI_TOKEN: 'rental-token' },
      fetchImpl: async () => {
        throw new Error('no request expected');
      },
    });
    const input = {
      model: 'h3-max',
      prompt: 'She turns to the window.',
      references: [frame],
      seed: 7,
      width: 1920,
      height: 1080,
      durationSeconds: 5,
      outputDir: join(root, 'out'),
    };
    const int8 = stringInputs(await vast.buildPrompt({ ...input, params: { speed: 'Pika Flex' } }, 'imageToVideo', { start: 'frame.png' }));
    expect(int8).toContain('minimax_h3_fl2va_pruned_int8_convrot.safetensors');
    const bf16 = stringInputs(
      await vast.buildPrompt({ ...input, params: { speed: 'Pika Flex', weights: 'bf16' } }, 'imageToVideo', { start: 'frame.png' }),
    );
    expect(bf16).toContain('minimax_h3_fl2va_bf16.safetensors');
    expect(bf16).toContain('qwen3vl_32b_minimax_h3_bf16.safetensors');
    expect(bf16).not.toContain('minimax_h3_fl2va_pruned_int8_convrot.safetensors');
  });
});

describe('doctor and the vast key', () => {
  async function workspace(projects: Record<string, string>) {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-vast-doctor-'));
    temporary.push(root);
    for (const [slug, providers] of Object.entries(projects)) {
      await mkdir(join(root, 'projects', slug), { recursive: true });
      await writeFile(join(root, 'projects', slug, slug.startsWith('series') ? 'series.yaml' : 'project.yaml'), `providers:\n${providers}`);
    }
    return root;
  }

  it('warns about a missing VAST_API_KEY in a workspace with a vast project', async () => {
    const { vastChecks } = await import('../packages/cli/src/doctor.ts');
    const root = await workspace({
      clips: '  image: comfyui\n  video: vast\n',
      'series-lips': '  image: comfyui\n  video: comfyui\n  lipsync: vast\n',
      local: '  image: comfyui\n  video: comfyui\n',
    });
    const [check, ...rest] = await vastChecks(root, {});
    expect(rest).toEqual([]);
    expect(check).toMatchObject({ id: 'vast-key', ok: false, required: false });
    expect(check!.detail).toContain('projects/clips, projects/series-lips run on vast');
    expect(check!.detail).not.toContain('local');
    const [set] = await vastChecks(root, { VAST_API_KEY: 'key' });
    expect(set).toMatchObject({ id: 'vast-key', ok: true });
  });

  it('says nothing about vast in a workspace without a vast project', async () => {
    const { vastChecks } = await import('../packages/cli/src/doctor.ts');
    const root = await workspace({ local: '  image: comfyui\n  video: comfyui\n' });
    expect(await vastChecks(root, {})).toEqual([]);
    expect(await vastChecks(await workspace({}), {})).toEqual([]);
  });
});
