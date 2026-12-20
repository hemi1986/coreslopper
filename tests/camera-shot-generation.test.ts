// ST-215: a camera-shot batch item renders on plain MiniMax H3 without the turbo LoRA, at full reference size and
// the shot library's length; on the Max graph it runs on the pick's preset and settings and never changes its model
// (ADR 0077); other models and keyframe-completion prompts refuse.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.ts';
import {
  ComfyUIProvider,
  MockProvider,
  nodesWithTitle,
  silentWav,
  type ComfyWorkflow,
  type FetchLike,
  type Provider,
  type ProviderKind,
} from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of temporary.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** A ComfyUI server double capturing the workflow each generation submits. */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push(url);
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return json({ name: file.name, subfolder: 'coreslopper', type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompts.push((JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt);
      return json({ prompt_id: 'p0000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      return json({
        p0000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { '92': { images: [{ filename: 'clip.mp4', subfolder: '', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('mp4'), { status: 200 });
    if (url.includes('/object_info/')) return json({});
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, prompts, calls, submitted: () => prompts.at(-1) };
}

/** A project with a reference image, a video model choice, and a local ComfyUI factory. */
function project(
  modelChoice: Record<string, { provider: string; model: string }>,
  providers: Record<string, string> = { image: 'comfyui', video: 'comfyui' },
): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-camera-shot-'));
  temporary.push(root);
  mkdirSync(join(root, 'assets', 'refs'), { recursive: true });
  writeFileSync(join(root, 'assets', 'refs', 'hero.png'), 'png');
  return {
    label: 'project',
    config: {
      providers,
      models: {},
      formats: { master: { id: '16x9', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice: modelChoice,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

function factory(comfy: FetchLike): (kind: ProviderKind) => Provider {
  return (kind) => {
    if (kind === 'comfyui') return new ComfyUIProvider({ fetchImpl: comfy, pollIntervalMs: 1 });
    return new MockProvider();
  };
}

const referenceItem = (cameraShot: string, extra: Record<string, unknown> = {}) => ({
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  id: 'clip:shot-004',
  cameraShot,
  prompt: 'The camera moves. Room tone.',
  references: ['assets/refs/hero.png'],
  ...extra,
});

/** The H3 graph's frame count for a duration: round(seconds × 24), snapped to 17n+5, at least 5. */
function h3Frames(seconds: number): number {
  const frames = Math.max(5, Math.round(seconds * 24));
  return frames + ((5 - (frames % 17) + 17) % 17);
}

describe('camera-shot generation', () => {
  it('ST-215: A camera-shot clip runs 20 steps without turbo at full reference size', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    const [done] = await runBatch(
      target,
      BatchSchema.parse([referenceItem('dolly-zoom', { out: 'assets/clips/shot-004.mp4' })]),
      { log: false, providerFactory: factory(comfy.fetchImpl), cacheKey: { test: randomUUID() } },
    );

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-ref2va', durationSeconds: 5.17 });
    const out = join(target.paths.root, 'assets/clips/shot-004.mp4');
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, 'utf8')).toBe('mp4');

    const workflow = comfy.submitted()!;
    const turbo = workflow[nodesWithTitle(workflow, 'cs_turbo')[0]!]!;
    expect(turbo.inputs.value).toBe(false);
    const steps = workflow[nodesWithTitle(workflow, 'cs_steps')[0]!]!;
    expect(steps.inputs.value).toBe(20);
    const duration = workflow[nodesWithTitle(workflow, 'cs_duration')[0]!]!;
    expect(Number(duration.inputs.value)).toBe(5.17);
    expect(h3Frames(Number(duration.inputs.value))).toBe(124);
    const sizeNode = workflow[nodesWithTitle(workflow, 'cs_ref_image_size')[0]!]!;
    expect(sizeNode.inputs.ref_image_size).toBe('max');
  });

  it('a camera shot on a pick of the earlier id minimax-h3-pika stays on the Max graph, on its pika preset', async () => {
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3-pika' } });
    const [done] = await runBatch(target, BatchSchema.parse([referenceItem('orbit-360')]), { dryRun: true, log: false });

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max', durationSeconds: 5.17 });
    expect(done!.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
    for (const forced of ['turbo', 'steps', 'ref_image_size']) expect(done!.resolved.params).not.toHaveProperty(forced);
    expect(done!.resolved.notes?.join('\n')).not.toContain('→');
  });

  it('a camera shot keeps the Max graph for a Flex prompt and for an H3 prompt, whichever shot it names', async () => {
    const flex = {
      subjects: [{ is: 'the woman', picture: 1, role: 'identity anchor', features: 'short grey hair and a green raincoat' }],
      summary: 'A five-second single shot on a wet harbour quay.',
      retention: [{ subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'face, hair and raincoat' }],
      style: 'Overcast natural light, one unbroken camera move.',
      shots: [['The camera sweeps a complete circle around <Subject 1>, who stays where she is.', 'At about three seconds she breaks into a slow smile.']],
      soundscape: 'Gulls, lapping water, a distant crane.',
    };
    const h3 = {
      subjects: ['the woman in <Picture 1>.'],
      summary: { tasks: ['reference generation'], text: 'A single shot on a wet harbour quay.' },
      retention: [{ subject: 1, shots: [1], marker: 'fully_preserved', text: 'face, hair and raincoat' }],
      shots: [{ text: 'The camera moves around <Subject 1>.' }],
      soundscape: 'Gulls and lapping water.',
    };
    const { prompt: _prompt, ...item } = referenceItem('dolly-zoom', { durationSeconds: 3 });
    // No pick: the local default is the Max graph on its pika preset.
    for (const form of [{ flex }, { h3 }]) {
      const [done] = await runBatch(project({}), BatchSchema.parse([{ ...item, ...form }]), { dryRun: true, log: false });
      // The clip is at least as long as the shot library's 124 frames.
      expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max', durationSeconds: 5.17 });
      expect(done!.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 0.92 });
      expect(done!.resolved.notes?.join('\n')).not.toContain('→');
    }
  });

  it('ST-215: Another video model refuses a camera-shot item', async () => {
    // On the reference route (cameraRoute: reference, ADR 0076): a text-to-video camera shot on a cloud model.
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'higgsfield', model: 'happy-wan' } }, { image: 'comfyui', video: 'higgsfield' });
    let created = 0;
    const providerFactory = (kind: ProviderKind): Provider => {
      created += 1;
      return factory(comfy.fetchImpl)(kind);
    };
    const item = { ...referenceItem('whip-pan'), id: 'clip:shot-009', operation: 'textToVideo', role: 'video.text_to_video', references: [] };
    await expect(
      runBatch(target, BatchSchema.parse([item]), { log: false, providerFactory, cacheKey: { test: randomUUID() } }),
    ).rejects.toThrow('camera shot whip-pan runs on MiniMax H3 (comfyui/minimax-h3-max, comfyui/minimax-h3, vast/minimax-h3), not higgsfield/happy-wan');
    expect(created).toBe(0);
    expect(comfy.calls).toHaveLength(0);
  });

  it('ADR 0076: A camera shot from its keyframe runs on another video model too', async () => {
    const target = project({ video: { provider: 'fal', model: 'kling-4' } }, { image: 'comfyui', video: 'fal' });
    const item = {
      ...referenceItem('whip-pan'),
      id: 'clip:shot-009',
      operation: 'imageToVideo',
      role: 'video.image_to_video.fast',
    };
    const [done] = await runBatch(target, BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(done!.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video' });
  });

  it('ST-215: Keyframe completion is refused for a camera shot', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    let created = 0;
    const providerFactory = (kind: ProviderKind): Provider => {
      created += 1;
      return factory(comfy.fetchImpl)(kind);
    };
    const { prompt: _prompt, ...withoutPrompt } = referenceItem('crane-rise');
    const item = {
      ...withoutPrompt,
      id: 'clip:shot-010',
      h3: {
        subjects: ['the hero in <Picture 1>.'],
        summary: { tasks: ['keyframe completion'], text: 'A single shot.' },
        retention: [{ subject: 1, shots: [1], marker: 'fully_preserved', text: 'face and coat' }],
        shots: [{ text: 'The hero turns.' }],
        soundscape: 'Room tone.',
      },
    };
    await expect(
      runBatch(target, BatchSchema.parse([item]), {
        log: false,
        providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow(
      'camera shot crane-rise: keyframe completion suppresses the camera move; use reference generation',
    );
    expect(created).toBe(0);
    expect(comfy.calls).toHaveLength(0);
  });

  it('refuses a camera shot on a lip-sync item', async () => {
    const comfy = fakeComfy();
    let created = 0;
    const providerFactory = (kind: ProviderKind): Provider => {
      created += 1;
      return factory(comfy.fetchImpl)(kind);
    };
    const vast = project({}, { image: 'comfyui', video: 'vast', lipsync: 'vast' });
    writeFileSync(join(vast.paths.root, 'assets/refs/vocal.wav'), silentWav(1));
    const item = {
      operation: 'lipSync',
      role: 'video.lipsync',
      id: 'clip:shot-022',
      cameraShot: 'dolly-zoom',
      prompt: 'Sing.',
      references: ['assets/refs/hero.png'],
      audio: 'assets/refs/vocal.wav',
      seed: 5,
    };
    await expect(
      runBatch(vast, BatchSchema.parse([item]), { log: false, providerFactory, cacheKey: { test: randomUUID() } }),
    ).rejects.toThrow('camera shot dolly-zoom needs an image-to-video or first-and-last-frame item from its keyframe');
    expect(created).toBe(0);
    expect(comfy.calls).toHaveLength(0);
  });

  it('ADR 0076: A camera shot from its keyframe stays on the shot model with its settings', async () => {
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3-max' } }, { image: 'comfyui', video: 'comfyui' });
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    const item = {
      ...referenceItem('orbit-360'),
      operation: 'imageToVideo',
      role: 'video.image_to_video.quality',
      references: ['assets/refs/hero.png'],
    };
    const [done] = await runBatch(target, BatchSchema.parse([item]), { dryRun: true });
    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(done!.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92 });
    expect(done!.resolved.params).not.toHaveProperty('steps');
    expect(done!.resolved.durationSeconds).toBe(5.17);
    expect(lines.some((line) => line.includes('camera shot orbit-360 · from the keyframe · comfyui/minimax-h3-max'))).toBe(true);
  });

  it('a camera shot on the reference route stays on a Max model, on the settings of the pick', async () => {
    const pick = { provider: 'comfyui', model: 'minimax-h3-max', preset: 'quality', settings: { megapixels: 1.5 } };
    const target = project({ video: pick }, { image: 'comfyui', video: 'comfyui' });
    const [done] = await runBatch(target, BatchSchema.parse([referenceItem('orbit-360')]), { dryRun: true, log: false });
    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(done!.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 1.5 });
    for (const forced of ['turbo', 'steps', 'ref_image_size']) expect(done!.resolved.params).not.toHaveProperty(forced);
    expect(done!.resolved.notes?.join('\n')).not.toContain('→');
    expect(done!.resolved.notes?.some((note) => note.includes('camera shot orbit-360 · comfyui/minimax-h3-max (h3-max) · speed Pika Flex'))).toBe(true);
  });

  it('a mock project dry-runs a camera-shot batch on plain MiniMax H3', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));

    const target = project({ video: { provider: 'mock', model: 'minimax-h3' } }, { image: 'mock', video: 'mock' });
    const [done] = await runBatch(target, BatchSchema.parse([referenceItem('orbit-360')]), { dryRun: true });
    expect(done!.resolved).toMatchObject({ provider: 'mock', model: 'h3-ref2va', durationSeconds: 5.17 });
    expect(done!.resolved.params).toMatchObject({ turbo: false, steps: 20, ref_image_size: 'max' });
    const output = lines.join('\n');
    expect(output).toContain('mock/minimax-h3');
    expect(output).toContain('20 steps');
    expect(output).toContain('turbo off');
    expect(output).toContain('124 frames');

    const explicit = project({ video: { provider: 'mock', model: 'minimax-h3' } }, { image: 'mock', video: 'mock' });
    const [plain] = await runBatch(explicit, BatchSchema.parse([referenceItem('dolly-zoom')]), {
      dryRun: true,
      log: false,
    });
    expect(plain!.resolved).toMatchObject({ provider: 'mock', model: 'h3-ref2va' });
    expect(plain!.resolved.params).toMatchObject({ turbo: false, steps: 20, ref_image_size: 'max' });
  });

  it('a camera-shot clip does not reuse a fast clip of the same prompt', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    const common = {
      operation: 'referenceToVideo',
      role: 'video.reference_to_video',
      prompt: 'The camera moves. Room tone.',
      references: ['assets/refs/hero.png'],
      durationSeconds: 5.17,
      seed: 42,
    };
    const batch = BatchSchema.parse([
      { ...common, id: 'clip:fast' },
      { ...common, id: 'clip:dolly', cameraShot: 'dolly-zoom' },
      { ...common, id: 'clip:whip', cameraShot: 'whip-pan' },
    ]);
    const results = await runBatch(target, batch, {
      log: false,
      providerFactory: factory(comfy.fetchImpl),
      cacheKey: { test: randomUUID() },
    });

    expect(results.map((entry) => entry.result?.cached)).toEqual([false, false, false]);
    expect(comfy.prompts).toHaveLength(3);
    const manifest = readFileSync(target.paths.manifest, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(manifest[0]).not.toHaveProperty('cameraShot');
    expect(manifest[1]).toMatchObject({ cameraShot: 'dolly-zoom' });
    expect(manifest[2]).toMatchObject({ cameraShot: 'whip-pan' });
  });

  it('generate --dry-run prints the camera-shot model, steps, turbo and frames per item', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    const batch = BatchSchema.parse([
      referenceItem('dolly-zoom', { id: 'clip:shot-004' }),
      referenceItem('yoyo-zoom', { id: 'clip:shot-006' }),
    ]);
    const [one, two] = await runBatch(target, batch, { dryRun: true });

    expect(one!.resolved.durationSeconds).toBe(5.17);
    expect(two!.resolved.durationSeconds).toBe(8);
    const output = lines.join('\n');
    expect(output).toContain('comfyui/minimax-h3');
    expect(output).toContain('20 steps');
    expect(output).toContain('turbo off');
    expect(output).toContain('124 frames');
    expect(output).toContain('192 frames');
    expect(lines.filter((line) => line.includes('camera shot dolly-zoom') && line.includes('124 frames'))).toHaveLength(1);
    expect(lines.filter((line) => line.includes('camera shot yoyo-zoom') && line.includes('192 frames'))).toHaveLength(1);
    expect(comfy.prompts).toHaveLength(0);
  });
});
