import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { GpuNotReadyError, ModelChoiceSchema, ProvidersSchema, loadModelsConfig, modelCatalog, providerForRole, repoRoot, resolveModel, type FlexPromptInput } from '@coreslopper/core';
import { gpuDown, gpuUp } from '../packages/cli/src/gpu.ts';
import { markVastRunning, vastRunning } from '../packages/cli/src/gpu-server.ts';
import { gpuWatch } from '../packages/cli/src/gpu-watch.ts';
import { TUNNEL as VAST_TUNNEL, env as vastEnv, fakeVast, offer, tokenOf, workspace, type Fake } from './helpers/fake-vast.ts';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';
import {
  ComfyUIProvider,
  createProvider,
  vastServerEnv,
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
    ).rejects.toThrow('vast/minimax-h3 runs plain MiniMax H3');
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
    expect(entry?.result).toMatchObject({ provider: 'comfyui', model: 'ideogram-t2i', cached: false });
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
  writeFileSync(join(dir, 'ideogram-t2i.json'), JSON.stringify(workflow));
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

describe("the rental's ComfyUI in .env", () => {
  async function rent(vast: Fake, root: string) {
    return gpuUp({
      root,
      env: vastEnv,
      fetchImpl: vast.fetchImpl,
      portalFetchImpl: vast.fetchImpl,
      now: vast.now,
      sleep: vast.sleep,
      log: () => undefined,
      signals: new EventEmitter() as never,
    });
  }

  it('gpu up writes the tunnel URL and the access token to .env once the rental is ready, never to gpu/rentals.json', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    writeFileSync(join(root, '.env'), 'FAL_KEY=fal-1\n');
    await rent(vast, root);

    const file = parseEnv(readFileSync(join(root, '.env'), 'utf8'));
    expect(file).toMatchObject({ FAL_KEY: 'fal-1', VAST_COMFYUI_URL: VAST_TUNNEL, VAST_COMFYUI_TOKEN: tokenOf(vast) });
    expect(readFileSync(join(root, 'gpu', 'rentals.json'), 'utf8')).not.toContain(tokenOf(vast));
    expect(vastServerEnv(root, {})).toEqual({ VAST_COMFYUI_URL: VAST_TUNNEL, VAST_COMFYUI_TOKEN: tokenOf(vast) });
  });

  it('gpu down removes them, and the next vast batch finds no ready rental', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    writeFileSync(join(root, '.env'), 'FAL_KEY=fal-1\n');
    await rent(vast, root);
    // A process that loaded .env while the rental was ready still has it in its environment.
    const stale = { ...vastServerEnv(root, {}) };

    await gpuDown({ root, env: vastEnv, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined });

    const file = parseEnv(readFileSync(join(root, '.env'), 'utf8'));
    expect(file).toEqual({ FAL_KEY: 'fal-1' });
    expect(vastServerEnv(root, stale)).toEqual({ VAST_COMFYUI_URL: undefined, VAST_COMFYUI_TOKEN: undefined });
    expect(() => createProvider('vast', { env: vastServerEnv(root, stale) })).toThrow(GpuNotReadyError);
  });

  it('the watchdog shutdown removes them as well', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    vast.advance(31 * 60_000);

    const result = await gpuWatch({ root, env: vastEnv, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined });

    expect(result.shutDown.map((entry) => entry.reason)).toEqual(['idle']);
    expect(readFileSync(join(root, '.env'), 'utf8')).not.toMatch(/VAST_COMFYUI_(URL|TOKEN)/);
  });

  it('the vast provider sends its token only to the rental and refuses an address that is not its tunnel', async () => {
    expect(() => createProvider('vast', { env: { VAST_COMFYUI_URL: 'http://203.0.113.7:8188', VAST_COMFYUI_TOKEN: TOKEN } })).toThrow(
      /not the HTTPS tunnel of a vast rental/,
    );
    const server = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const forwarded: string[] = [];
    const provider = createProvider('vast', {
      env: READY,
      fetchImpl: (url, init) => {
        forwarded.push(url);
        return server.fetchImpl(url, init);
      },
    });
    expect(provider.name).toBe('vast');
    // A download URL that left the tunnel would be refused before any request.
    await expect(
      (provider as unknown as { fetchImpl: FetchLike }).fetchImpl('https://elsewhere.example/view?filename=x', {}),
    ).rejects.toThrow(/only calls its rental/);
    expect(forwarded).toEqual([]);
  });
});

describe('a vast generation outside a queue', () => {
  it('keeps the rental from an idle shutdown while it runs; a marker of a dead process does not', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await gpuUp({
      root,
      env: vastEnv,
      fetchImpl: vast.fetchImpl,
      portalFetchImpl: vast.fetchImpl,
      now: vast.now,
      sleep: vast.sleep,
      log: () => undefined,
      signals: new EventEmitter() as never,
    });
    vast.advance(31 * 60_000);
    const watch = () => gpuWatch({ root, env: vastEnv, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined });

    const unmark = await markVastRunning(root);
    expect((await watch()).kept).toEqual(['4242']);
    await unmark();
    mkdirSync(join(root, '.cache', 'vast-running'), { recursive: true });
    writeFileSync(join(root, '.cache', 'vast-running', 'dead'), '999999999');

    expect((await watch()).shutDown.map((entry) => entry.reason)).toEqual(['idle']);
    expect(existsSync(join(root, '.cache', 'vast-running', 'dead'))).toBe(false);
  });

  it('runBatch marks a vast batch as running until it ends', async () => {
    const project = target({ image: 'comfyui', video: 'vast' });
    const server = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const marked: boolean[] = [];
    await runBatch(project, BatchSchema.parse([referenceItem]), {
      log: false,
      providerFactory: factory(
        async (url, init) => {
          if (url.endsWith('/prompt')) marked.push(await vastRunning(repoRoot()));
          return server.fetchImpl(url, init);
        },
        fakeComfy({ node: '9', file: 'still.png', kind: 'images' }).fetchImpl,
      ),
      cacheKey: { test: randomUUID() },
    });
    expect(marked).toEqual([true]);
    expect(readdirSync(join(repoRoot(), '.cache', 'vast-running')).filter((name) => name.startsWith(`${process.pid}-`))).toEqual([]);
  });
});

describe('vast in the project providers', () => {
  it('takes vast for clips and lip-sync, not for stills, and keeps lip-sync local unless the project names vast', () => {
    const vastVideo = ProvidersSchema.parse({ image: 'comfyui', video: 'vast' });
    expect(providerForRole({ providers: vastVideo }, 'video.lipsync')).toBe('comfyui');
    expect(providerForRole({ providers: vastVideo }, 'video.reference_to_video')).toBe('vast');
    expect(providerForRole({ providers: vastVideo }, 'image.keyframe')).toBe('comfyui');
    expect(providerForRole({ providers: ProvidersSchema.parse({ image: 'comfyui', video: 'vast', lipsync: 'vast' }) }, 'video.lipsync')).toBe('vast');
    expect(ProvidersSchema.safeParse({ image: 'vast', video: 'vast' }).success).toBe(false);
  });
});

describe('vast clips in Full HD (ST-095)', () => {
  const imageItem = (params: Record<string, unknown>, durationSeconds: number) => ({
    operation: 'imageToVideo',
    role: 'video.image_to_video.quality',
    id: 'clip:shot-001',
    prompt: plainPrompt,
    references: ['assets/keyframes/shot-001.png'],
    durationSeconds,
    params,
  });

  async function submitted(params: Record<string, unknown>, durationSeconds: number, choice?: Record<string, unknown>) {
    const project = target({ image: 'comfyui', video: 'vast' });
    if (choice) Object.assign(project.config, { model_choice: choice });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const local = fakeComfy({ node: '9', file: 'still.png', kind: 'images' });
    const [entry] = await runBatch(project, BatchSchema.parse([imageItem(params, durationSeconds)]), {
      log: false,
      providerFactory: factory(vast.fetchImpl, local.fetchImpl),
      cacheKey: { test: randomUUID() },
    });
    expect(entry?.resolved).toMatchObject({ provider: 'vast', model: 'h3-i2v' });
    const prompt = vast.submitted()!;
    const byTag = (tag: string) => Object.values(prompt).find((node) => node._meta?.title === tag)!.inputs;
    return { byTag, local };
  }

  it('a vast item with 1920x1080 params and 15 s passes resolution and length to the workflow', async () => {
    // 15 s needs a model whose limit allows it (ST-096): the Full HD model, picked for the project.
    const { byTag, local } = await submitted({ width: 1920, height: 1080, megapixels: 2.07 }, 15, {
      video: { provider: 'vast', model: 'minimax-h3-fhd' },
    });
    expect(byTag('cs:aspect')).toMatchObject({ aspect_ratio: '16:9 (Widescreen)', megapixels: 2.07 });
    expect(byTag('cs:duration').value).toBe(15);
    expect(local.calls).toEqual([]);
  });

  it('leaves the Lightning switch off unless the model or a target turns it on', async () => {
    const { byTag } = await submitted({ width: 1920, height: 1080, megapixels: 2.07 }, 10);
    expect(byTag('cs:lightning').value).toBe(false);
  });

  it('takes 9:16 from 1080x1920 params and turns the Lightning LoRA on through its tag', async () => {
    const { byTag } = await submitted(
      { width: 1080, height: 1920, megapixels: 2.07, node_inputs: { 'cs:lightning.value': true } },
      10,
    );
    expect(byTag('cs:aspect')).toMatchObject({ aspect_ratio: '9:16 (Portrait Widescreen)', megapixels: 2.07 });
    expect(byTag('cs:duration').value).toBe(10);
    expect(byTag('cs:lightning').value).toBe(true);
  });
});

describe('H3 Full HD as its own vast model (ST-096)', () => {
  const fullHd = { video: { provider: 'vast', model: 'minimax-h3-fhd' } };
  const clip = (operation: 'imageToVideo' | 'firstLastFrameToVideo', durationSeconds: number) => ({
    operation,
    role: operation === 'imageToVideo' ? 'video.image_to_video.quality' : 'video.first_last_frame',
    id: 'clip:shot-001',
    prompt: plainPrompt,
    references: operation === 'imageToVideo' ? ['assets/keyframes/shot-001.png'] : ['assets/keyframes/shot-001.png', 'assets/keyframes/shot-001.png'],
    durationSeconds,
  });

  async function run(item: ReturnType<typeof clip>, choice?: Record<string, unknown>, master = { id: '16x9', width: 1920, height: 1080 }) {
    const project = target({ image: 'comfyui', video: 'vast' });
    Object.assign(project.config, { formats: { master }, ...(choice ? { model_choice: choice } : {}) });
    const vast = fakeComfy({ node: '92', file: 'clip.mp4', kind: 'images' });
    const [entry] = await runBatch(project, BatchSchema.parse([item]), {
      log: false,
      providerFactory: factory(vast.fetchImpl, fakeComfy({ node: '9', file: 'still.png', kind: 'images' }).fetchImpl),
      cacheKey: { test: randomUUID() },
    });
    const prompt = vast.submitted()!;
    const byTag = (tag: string) => Object.values(prompt).find((node) => node._meta?.title === tag)!.inputs;
    return { entry, byTag };
  }

  it('a vast clip item with the Full HD model passes 1920x1080 (1080x1920 for 9:16) and its length to the workflow', async () => {
    const wide = await run(clip('imageToVideo', 8), fullHd);
    expect(wide.entry?.resolved).toMatchObject({ provider: 'vast', model: 'h3-i2v', cost: 0 });
    expect(wide.byTag('cs:aspect')).toMatchObject({ aspect_ratio: '16:9 (Widescreen)', megapixels: 2.07 });
    expect(wide.byTag('cs:duration').value).toBe(8);
    expect(wide.byTag('cs:lightning').value).toBe(true);

    const tall = await run(clip('firstLastFrameToVideo', 6), fullHd, { id: '9x16', width: 1080, height: 1920 });
    expect(tall.entry?.resolved).toMatchObject({ provider: 'vast', model: 'h3-flf2v' });
    expect(tall.byTag('cs:aspect')).toMatchObject({ aspect_ratio: '9:16 (Portrait Widescreen)', megapixels: 2.07 });
    expect(tall.byTag('cs:duration').value).toBe(6);
  });

  it('a 12 s clip on the Full HD model is accepted, on the fast model refused', async () => {
    const accepted = await run(clip('imageToVideo', 12), fullHd);
    expect(accepted.byTag('cs:duration').value).toBe(12);
    await expect(run(clip('imageToVideo', 12))).rejects.toThrow(/12 s is longer than MiniMax H3 \(rented GPU\) allows \(10 s\)/);
    await expect(run(clip('imageToVideo', 16), fullHd)).rejects.toThrow(/allows \(15 s\)/);
  });

  it('keeps the 0.9 MP model as the vast default, and the Full HD lip-sync next to it', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const config = { providers: ProvidersSchema.parse({ image: 'comfyui', video: 'vast', lipsync: 'vast' }) };
    expect(resolveModel(catalog, { operation: 'image_to_video', config })).toMatchObject({ catalogId: 'minimax-h3', params: { megapixels: 0.9 }, maxDuration: 10 });
    expect(resolveModel(catalog, { operation: 'lipsync', config })).toMatchObject({ catalogId: 'minimax-h3-lipsync' });
    const picked = { ...config, model_choice: ModelChoiceSchema.parse({ video: { provider: 'vast', model: 'minimax-h3-fhd' }, lipsync: { provider: 'vast', model: 'minimax-h3-fhd-lipsync' } }) };
    expect(resolveModel(catalog, { operation: 'lipsync', config: picked })).toMatchObject({ model: 'h3-ref2va-lipsync', params: { megapixels: 2.07 } });
    // Text- and reference-to-video were not benched in Full HD: the pick hands them to the 0.9 MP default.
    expect(resolveModel(catalog, { operation: 'reference_to_video', config: picked })).toMatchObject({ catalogId: 'minimax-h3', source: 'default' });
  });
});
