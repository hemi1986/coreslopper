import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { FlexPromptInput } from '@coreslopper/core';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';
import {
  ComfyUIProvider,
  createProvider,
  type ComfyWorkflow,
  type FetchLike,
  type Provider,
  type ProviderKind,
} from '../packages/providers/src/index.ts';

/** The rental's ComfyUI behind its tunnel and the user's own ComfyUI (feature vast-gpu, ST-074). */
const TUNNEL = 'https://quiet-words.trycloudflare.com';
const TOKEN = 'rental-token-0123456789';
const READY = { VAST_COMFYUI_URL: TUNNEL, VAST_COMFYUI_TOKEN: TOKEN };

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

interface Call {
  url: string;
  authorization?: string;
}

/** A ComfyUI server double; records every request with its authorization header. */
function fakeComfy(output: { node: string; file: string; kind: 'images' | 'gifs' }) {
  const calls: Call[] = [];
  let prompt: ComfyWorkflow | undefined;
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, ...(new Headers(init?.headers).get('authorization') ? { authorization: new Headers(init?.headers).get('authorization')! } : {}) });
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return json({ name: file.name, subfolder: 'coreslopper', type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompt = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      return json({ prompt_id: 'p0000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      return json({
        p0000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { [output.node]: { [output.kind]: [{ filename: output.file, subfolder: '', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('media'), { status: 200 });
    if (url.includes('/object_info/')) return json({});
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, calls, submitted: () => prompt };
}

function target(providers: Record<string, string>): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-vast-'));
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  writeFileSync(join(root, 'assets', 'keyframes', 'shot-001.png'), 'frame');
  return {
    label: 'project',
    config: {
      providers,
      models: {},
      formats: { master: { id: '16x9', width: 1920, height: 1080 } },
      batch_cap_usd: undefined,
      kind: 'music-video',
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 1.25, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const plainPrompt =
  'Realistic live-action look, cool blue night light. Keep the woman from <Picture 1> exactly.\n' +
  'SHOT 1: The scene opens exactly on image 1. Static locked-off camera. She lifts her head.\n' +
  'Audio: soft room tone. Nobody speaks, mouths stay closed.';

const referenceItem = {
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  id: 'clip:shot-001',
  prompt: plainPrompt,
  references: ['assets/keyframes/shot-001.png'],
  durationSeconds: 5,
};

/** The vast server and the local server, each built the way runBatch builds a provider. */
function factory(vast: FetchLike, local: FetchLike, env: Record<string, string | undefined> = READY, localWorkflows?: string) {
  return (kind: ProviderKind): Provider => {
    if (kind === 'vast') return createProvider('vast', { env, fetchImpl: vast });
    if (kind === 'comfyui') return new ComfyUIProvider({ fetchImpl: local, pollIntervalMs: 1, ...(localWorkflows ? { workflowsDir: localWorkflows } : {}) });
    return createProvider(kind);
  };
}

describe('the vast provider', () => {
  it('ST-074: A reference-to-video clip runs on the rented GPU at no project cost', async () => {
    const project = target({ image: 'comfyui', video: 'vast' });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const local = fakeComfy({ node: '9', file: 'still.png', kind: 'images' });
    const [entry] = await runBatch(project, BatchSchema.parse([referenceItem]), {
      log: false,
      providerFactory: factory(vast.fetchImpl, local.fetchImpl),
      cacheKey: { test: randomUUID() },
    });

    expect(entry?.resolved).toMatchObject({ provider: 'vast', model: 'h3-ref2va', cost: 0 });
    expect(entry?.result).toMatchObject({ provider: 'vast', costUsd: 0, cached: false });
    // Every request went to the rental's tunnel with its token; the local ComfyUI was never asked.
    expect(vast.calls.length).toBeGreaterThan(0);
    for (const call of vast.calls) {
      expect(call.url.startsWith(`${TUNNEL}/`), call.url).toBe(true);
      expect(call.authorization, call.url).toBe(`Bearer ${TOKEN}`);
    }
    expect(local.calls).toEqual([]);
    expect(String(Object.values(vast.submitted()!).find((node) => node._meta?.title?.includes('cs:prompt'))?.inputs.value)).toMatch(
      /^Realistic live-action look/,
    );
    // The project's spend stays as it was; the manifest names vast at $0.
    expect(project.state.budget.spentUsd).toBe(1.25);
    const [line] = readFileSync(project.paths.manifest, 'utf8').trim().split('\n').map((text) => JSON.parse(text) as Record<string, unknown>);
    expect(line).toMatchObject({ provider: 'vast', costUsd: 0 });
  });

  it('ST-074: A Flex prompt is rejected on vast', async () => {
    const project = target({ image: 'comfyui', video: 'vast' });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const local = fakeComfy({ node: '9', file: 'still.png', kind: 'images' });
    const { prompt: _plain, ...withoutPrompt } = referenceItem;
    const flexItem = { ...withoutPrompt, flex: flexPrompt };
    await expect(
      runBatch(project, BatchSchema.parse([flexItem]), {
        log: false,
        providerFactory: factory(vast.fetchImpl, local.fetchImpl),
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('vast takes a plain-text prompt');
    expect(vast.calls).toEqual([]);
    expect(local.calls).toEqual([]);
    expect(existsSync(project.paths.manifest)).toBe(false);
  });

  it('ST-074: Without a ready rental nothing is queued', async () => {
    const project = target({ image: 'comfyui', video: 'vast' });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const local = fakeComfy({ node: '5', file: 'still.png', kind: 'images' });
    const workflows = localWorkflows();
    await expect(
      runBatch(project, BatchSchema.parse([keyframeItem, referenceItem]), {
        log: false,
        providerFactory: factory(vast.fetchImpl, local.fetchImpl, {}, workflows),
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('No vast GPU is ready. Rent one with gpu up or Rent GPU in the board.');
    expect(vast.calls).toEqual([]);
    expect(local.calls).toEqual([]);
    expect(existsSync(project.paths.manifest)).toBe(false);
  });

  it('ST-074: Stills of a vast project stay on the local ComfyUI', async () => {
    const project = target({ image: 'comfyui', video: 'vast' });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const local = fakeComfy({ node: '5', file: 'still.png', kind: 'images' });
    const [entry] = await runBatch(project, BatchSchema.parse([keyframeItem]), {
      log: false,
      providerFactory: factory(vast.fetchImpl, local.fetchImpl, READY, localWorkflows()),
      cacheKey: { test: randomUUID() },
    });
    expect(entry?.result).toMatchObject({ provider: 'comfyui', model: 'qwen-t2i', cached: false });
    expect(local.calls.some((call) => call.url === 'http://127.0.0.1:8188/prompt')).toBe(true);
    // The local server never sees the rental's token, and the rental is not asked.
    expect(local.calls.every((call) => call.authorization === undefined)).toBe(true);
    expect(vast.calls).toEqual([]);
  });
});

const keyframeItem = {
  operation: 'generateImage',
  role: 'image.keyframe',
  id: 'keyframe:shot-001',
  prompt: 'A woman at a night window, cool blue light.',
};

/** A minimal local text-to-image export named like the keyframe role's comfyui alternative. */
function localWorkflows(): string {
  const dir = mkdtempSync(join(tmpdir(), 'cs-vast-local-'));
  const workflow: ComfyWorkflow = {
    '1': { class_type: 'PrimitiveStringMultiline', inputs: { value: 'demo' }, _meta: { title: 'cs_prompt' } },
    '4': { class_type: 'RandomNoise', inputs: { noise_seed: 1 }, _meta: { title: 'cs_seed' } },
    '5': { class_type: 'SaveImageAdvanced', inputs: { filename_prefix: 'q' }, _meta: { title: 'cs_output' } },
  };
  writeFileSync(join(dir, 'qwen-t2i.json'), JSON.stringify(workflow));
  return dir;
}

const flexPrompt: FlexPromptInput = {
  subjects: [
    { is: 'the woman', picture: 1, role: 'identity anchor', features: 'dark hair, a grey coat', avoid: 'the white backdrop of <Picture 1>' },
  ],
  summary: 'A five-second single shot: she lifts her head.',
  retention: [{ subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'face, hair, coat' }],
  backgrounds: [{ picture: 1, label: 'weak_reference', note: 'its backdrop is discarded' }],
  style: 'Realistic live-action look, cool night light.',
  shots: [['The camera holds on <Subject 1>.', 'At about three seconds she lifts her head.']],
  soundscape: 'Soft room tone.',
};
