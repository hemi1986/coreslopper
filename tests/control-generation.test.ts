// ST-227: an item with a control video runs on plain MiniMax H3 with the Fun ControlNet graphs.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h3Frames } from '@coreslopper/core';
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
  for (const directory of temporary.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** A ComfyUI server double capturing the workflow and uploaded file names of each generation. */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  const uploads: string[] = [];
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push(url);
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      uploads.push(file.name);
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
  return { fetchImpl, prompts, uploads, calls, submitted: () => prompts.at(-1) };
}

/** A project with a reference image, a video model choice, and a local ComfyUI factory. */
function project(
  modelChoice: Record<string, { provider: string; model: string }>,
  providers: Record<string, string> = { image: 'comfyui', video: 'comfyui' },
  extra: Partial<BatchTarget['config']> = {},
): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-control-'));
  temporary.push(root);
  mkdirSync(join(root, 'assets', 'refs'), { recursive: true });
  mkdirSync(join(root, 'assets', 'blockouts'), { recursive: true });
  writeFileSync(join(root, 'assets', 'refs', 'hero.png'), 'png');
  writeFileSync(join(root, 'assets', 'blockouts', 'shot-004.depth.mp4'), 'depth video bytes');
  writeFileSync(join(root, 'assets', 'blockouts', 'shot-004.preview.mp4'), 'preview video bytes');
  return {
    label: 'project',
    config: {
      providers,
      models: {},
      formats: { master: { id: '16x9', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice: modelChoice,
      ...extra,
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

const controlItem = (extra: Record<string, unknown> = {}) => ({
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  id: 'clip:shot-004',
  prompt: 'Two friends walk through a rainy street at night.',
  references: ['assets/refs/hero.png'],
  control: {
    video: 'assets/blockouts/shot-004.depth.mp4',
    type: 'depth',
    strength: 1,
  },
  durationSeconds: 73 / 24,
  ...extra,
});

/** The name ComfyUI gives an uploaded file: the first 16 hex digits of its SHA-256 plus its extension. */
function uploadName(content: string, extension = '.mp4'): string {
  return `${createHash('sha256').update(content).digest('hex').slice(0, 16)}${extension}`;
}

describe('control video generation', () => {
  it('ST-227: A reference-to-video item runs with its control video', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    const cacheKey = { test: randomUUID() };
    const [done] = await runBatch(target, BatchSchema.parse([controlItem({ out: 'assets/clips/shot-004.mp4' })]), {
      log: false,
      providerFactory: factory(comfy.fetchImpl),
      cacheKey,
    });

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-ref2va-control' });
    const out = join(target.paths.root, 'assets/clips/shot-004.mp4');
    expect(existsSync(out)).toBe(true);
    expect(readFileSync(out, 'utf8')).toBe('mp4');

    const workflow = comfy.submitted()!;
    expect(Object.values(workflow).some((node) => node.class_type === 'MiniMaxH3FunControlNetApply')).toBe(true);
    expect(Object.values(workflow).some((node) => node.class_type === 'MiniMaxH3ReferenceToVideo')).toBe(true);
    expect(Object.values(workflow).some((node) => node.class_type === 'ManualSigmas')).toBe(false);
    const controlNode = workflow[nodesWithTitle(workflow, 'cs_control_video')[0]!]!;
    expect(controlNode.class_type).toBe('LoadVideo');
    expect(controlNode.inputs.file).toBe(`coreslopper/${uploadName('depth video bytes')}`);
    expect(comfy.uploads).toContain(uploadName('depth video bytes'));
    const applyNode = Object.values(workflow).find((node) => node.class_type === 'MiniMaxH3FunControlNetApply')!;
    expect(applyNode.inputs.strength).toBe(1);
    const steps = workflow[nodesWithTitle(workflow, 'cs_steps')[0]!]!;
    expect(steps.inputs.value).toBe(20);
    const turbo = workflow[nodesWithTitle(workflow, 'cs_turbo')[0]!]!;
    expect(turbo.inputs.value).toBe(false);
    const duration = workflow[nodesWithTitle(workflow, 'cs_duration')[0]!]!;
    expect(Number(duration.inputs.value)).toBe(73 / 24);
    expect(h3Frames(Number(duration.inputs.value))).toBe(73);

    const [stronger] = await runBatch(
      target,
      BatchSchema.parse([controlItem({ control: { video: 'assets/blockouts/shot-004.depth.mp4', type: 'depth', strength: 1.2 } })]),
      { log: false, providerFactory: factory(comfy.fetchImpl), cacheKey },
    );
    expect(stronger!.result!.hash).not.toBe(done!.result!.hash);
    expect(stronger!.result!.cached).toBe(false);
  });

  it('ST-227: A model without control refuses the item', async () => {
    const comfy = fakeComfy();
    const target = project({}, { image: 'comfyui', video: 'comfyui' }, { pin: { model: 'ltx' } });
    let created = 0;
    const providerFactory = (kind: ProviderKind): Provider => {
      created += 1;
      return factory(comfy.fetchImpl)(kind);
    };
    await expect(
      runBatch(target, BatchSchema.parse([controlItem()]), {
        log: false,
        providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('clip:shot-004: comfyui/ltx takes no control video');
    expect(created).toBe(0);
    expect(comfy.calls).toHaveLength(0);
  });

  it('ST-227: A prompt that names the control is refused', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3' } });
    let created = 0;
    const providerFactory = (kind: ProviderKind): Provider => {
      created += 1;
      return factory(comfy.fetchImpl)(kind);
    };
    await expect(
      runBatch(target, BatchSchema.parse([controlItem({ prompt: 'two grey mannequins walk' })]), {
        log: false,
        providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('clip:shot-004: the prompt names the control (mannequin); describe the scene instead');
    expect(created).toBe(0);
    expect(comfy.calls).toHaveLength(0);
  });

  it('ST-227: A Pika model switches to plain H3', async () => {
    const comfy = fakeComfy();
    const target = project({ video: { provider: 'comfyui', model: 'minimax-h3-pika' } });
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    const [done] = await runBatch(target, BatchSchema.parse([controlItem()]), {
      providerFactory: factory(comfy.fetchImpl),
      cacheKey: { test: randomUUID() },
    });

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-ref2va-control' });
    const workflow = comfy.submitted()!;
    expect(Object.values(workflow).some((node) => node.class_type === 'MiniMaxH3FunControlNetApply')).toBe(true);
    expect(Object.values(workflow).some((node) => node.class_type === 'ManualSigmas')).toBe(false);
    expect(
      lines.some((line) => line.includes('minimax-h3-pika → minimax-h3') && line.includes('Pika')),
    ).toBe(true);
    expect(lines.join('\n')).toContain('h3-ref2va-control');
  });
});
