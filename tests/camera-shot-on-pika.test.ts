// ST-242: a camera shot the ST-219 bench passed on Pika runs on Pika with a Flex prompt; an H3 prompt or a shot no bench
// covered switches to plain MiniMax H3, and an unbenched shot's Flex prompt is refused before any call.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pikaFrames, type FlexPromptInput, type H3Prompt } from '@coreslopper/core';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.ts';
import {
  ComfyUIProvider,
  MockProvider,
  nodesWithTitle,
  type ComfyWorkflow,
  type FetchLike,
  type Provider,
  type ProviderKind,
} from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A ComfyUI server double capturing the workflow each generation submits. */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push(url);
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: file.name, subfolder: 'coreslopper', type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompts.push((JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt);
      return Response.json({ prompt_id: 'p0000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      const output = nodesWithTitle(prompts.at(-1)!, 'cs_output')[0]!;
      return Response.json({
        p0000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { [output]: { images: [{ filename: 'clip.mp4', subfolder: '', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response('mp4');
    if (url.includes('/object_info/')) return Response.json({});
    throw new Error(`unexpected fetch ${url}`);
  };
  const providerFactory = (kind: ProviderKind): Provider =>
    kind === 'comfyui' ? new ComfyUIProvider({ fetchImpl, pollIntervalMs: 1 }) : new MockProvider();
  return { providerFactory, prompts, calls };
}

/** A project with one reference image whose video model resolves to local Pika H3 Flex. */
function pikaProject(): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-camera-pika-'));
  temporary.push(root);
  mkdirSync(join(root, 'assets', 'refs'), { recursive: true });
  writeFileSync(join(root, 'assets', 'refs', 'hero.png'), 'png');
  return {
    label: 'project',
    config: {
      providers: { image: 'comfyui', video: 'comfyui' },
      models: {},
      formats: { master: { id: '16x9', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice: { video: { provider: 'comfyui', model: 'minimax-h3-pika' } },
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const FLEX: FlexPromptInput = {
  subjects: [{ is: 'the woman', picture: 1, role: 'identity anchor', features: 'short grey hair and a green raincoat' }],
  summary: 'A five-second single shot on a wet harbour quay.',
  retention: [{ subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'face, hair and raincoat' }],
  style: 'Overcast natural light, one unbroken camera move.',
  shots: [['The camera sweeps a complete circle around <Subject 1>, who stays where she is.', 'At about three seconds she breaks into a slow smile.']],
  soundscape: 'Gulls, lapping water, a distant crane.',
};

const H3: H3Prompt = {
  subjects: ['the woman in <Picture 1>.'],
  summary: { tasks: ['reference generation'], text: 'A single shot on a wet harbour quay.' },
  retention: [{ subject: 1, shots: [1], marker: 'fully_preserved', text: 'face, hair and raincoat' }],
  shots: [{ text: 'The camera moves around <Subject 1>.' }],
  soundscape: 'Gulls and lapping water.',
};

/** A reference-to-video item of shot-004 with a camera shot and one prompt form. */
const cameraItem = (cameraShot: string, prompt: { flex: FlexPromptInput } | { h3: H3Prompt }) => ({
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  id: 'clip:shot-004',
  out: 'assets/clips/shot-004.mp4',
  cameraShot,
  references: ['assets/refs/hero.png'],
  seed: 2190,
  ...prompt,
});

/** Runs one camera-shot item and returns the item's resolved model, its notes and the printed log. */
async function generate(item: ReturnType<typeof cameraItem> & { durationSeconds?: number }) {
  const comfy = fakeComfy();
  const lines: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
  const [done] = await runBatch(pikaProject(), BatchSchema.parse([item]), {
    providerFactory: comfy.providerFactory,
    cacheKey: { test: randomUUID() },
  });
  return { done: done!, lines, comfy };
}

describe('camera shots on Pika', () => {
  it('ST-242: A benched camera shot with a Flex prompt runs on Pika', async () => {
    const { done, comfy } = await generate(cameraItem('orbit-360', { flex: FLEX }));

    expect(done.resolved).toMatchObject({ provider: 'comfyui', model: 'pika-h3-ref2va' });
    expect(done.resolved.params).not.toHaveProperty('turbo');
    expect(done.resolved.params).not.toHaveProperty('steps');
    expect(done.resolved.params).not.toHaveProperty('ref_image_size');
    expect(comfy.prompts).toHaveLength(1);
    const nodes = Object.values(comfy.prompts[0]!);
    expect(nodes.find((node) => node.class_type === 'KSamplerSelect')!.inputs.sampler_name).toBe('lcm');
    expect(nodes.find((node) => node.class_type === 'LoraLoaderModelOnly')!.inputs.lora_name).toBe(
      'pika_h3_flex_ref2va_v1_bf16.safetensors',
    );
    const duration = comfy.prompts[0]![nodesWithTitle(comfy.prompts[0]!, 'cs_duration')[0]!]!;
    // The shot library's 124 frames are 5.17 s at 24 fps.
    expect(Number(duration.inputs.value)).toBe(5.17);
    expect(pikaFrames(Number(duration.inputs.value))).toBe(124);
    expect(done.out).toMatch(/assets\/clips\/shot-004\.mp4$/);
    expect(existsSync(done.out!)).toBe(true);
  });

  it('ST-242: A camera shot without a Pika bench still switches to plain MiniMax H3', async () => {
    const { done, lines } = await generate(cameraItem('dolly-zoom', { h3: H3 }));

    expect(done.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-ref2va' });
    expect(lines.join('\n')).toContain('camera shot dolly-zoom: minimax-h3-pika → minimax-h3 (Pika is not benched for dolly-zoom)');
  });

  it('ST-242: An H3 prompt keeps a benched camera shot on plain MiniMax H3', async () => {
    const { done, lines } = await generate(cameraItem('whip-pan', { h3: H3 }));

    expect(done.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-ref2va' });
    expect(lines.join('\n')).toContain('camera shot whip-pan: minimax-h3-pika → minimax-h3 (an h3 prompt runs on plain MiniMax H3)');
  });

  it('ST-242: A Flex prompt for a camera shot without a Pika bench is refused', async () => {
    const comfy = fakeComfy();
    await expect(
      runBatch(pikaProject(), BatchSchema.parse([cameraItem('dolly-zoom', { flex: FLEX })]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('camera shot dolly-zoom is not benched on Pika: give an "h3" prompt, it runs on plain MiniMax H3');
    expect(comfy.calls).toEqual([]);
  });

  it('a benched camera shot on Pika renders at least the shot library length', async () => {
    const { done, comfy } = await generate({ ...cameraItem('aerial-pullback', { flex: FLEX }), durationSeconds: 3 });

    expect(done.resolved).toMatchObject({ model: 'pika-h3-ref2va', durationSeconds: 5.17 });
    const duration = comfy.prompts[0]![nodesWithTitle(comfy.prompts[0]!, 'cs_duration')[0]!]!;
    expect(Number(duration.inputs.value)).toBe(5.17);
  });
});
