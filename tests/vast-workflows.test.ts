import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadModelsConfig, modelCatalog, operationOfItem, providerForRole, resolveModel, type ProjectConfig } from '@coreslopper/core';
import {
  ComfyUIProvider,
  h3Family,
  inspectWorkflow,
  nodesWithTitle,
  parseWorkflow,
  pikaVariant,
  silentWav,
  type ComfyWorkflow,
  type FetchLike,
  type Operation,
  type ProviderInput,
} from '../packages/providers/src/index.ts';

const VAST_DIR = join(__dirname, '..', 'comfyui', 'vast');

/** The shipped exports and the operation each one runs (ST-076). */
const EXPORTS: [string, 'textToVideo' | 'imageToVideo' | 'firstLastFrameToVideo' | 'referenceToVideo' | 'lipSync'][] = [
  ['h3-t2v', 'textToVideo'],
  ['h3-i2v', 'imageToVideo'],
  ['h3-flf2v', 'firstLastFrameToVideo'],
  ['h3-ref2va', 'referenceToVideo'],
  ['h3-ref2va-lipsync', 'lipSync'],
];

const read = (name: string): ComfyWorkflow =>
  parseWorkflow(readFileSync(join(VAST_DIR, `${name}.json`), 'utf8'), `${name}.json`);

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function scratch(workflows: Record<string, ComfyWorkflow> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-vast-workflows-'));
  temporary.push(root);
  const dir = join(root, 'workflows');
  await mkdir(dir, { recursive: true });
  for (const [name, workflow] of Object.entries(workflows)) await writeFile(join(dir, `${name}.json`), JSON.stringify(workflow));
  const frame = join(root, 'frame.png');
  await writeFile(frame, 'frame');
  const end = join(root, 'end.png');
  await writeFile(end, 'end');
  const vocal = join(root, 'vocal.wav');
  await writeFile(vocal, silentWav(1));
  return { root, dir, frame, end, vocal };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** A ComfyUI server double that answers /object_info with the files vast's template downloads (F13). */
function fakeServer() {
  let prompt: ComfyWorkflow | undefined;
  const uploads: string[] = [];
  const installed: Record<string, string[]> = {
    unet_name: ['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'],
    clip_name: ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'],
    vae_name: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_audio_vae_fp32.safetensors'],
    lora_name: [
      'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
      'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
    ],
  };
  const fetchImpl: FetchLike = async (url, init) => {
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      uploads.push(file.name);
      return json({ name: file.name, subfolder: 'coreslopper', type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompt = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      return json({ prompt_id: 'vast00000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      return json({
        vast00000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { '92': { images: [{ filename: 'clip.mp4', subfolder: 'video', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('mp4'), { status: 200 });
    const info = /\/object_info\/(.+)$/.exec(url);
    if (info) {
      const classType = decodeURIComponent(info[1]!);
      const required = Object.fromEntries(Object.entries(installed).map(([name, files]) => [name, [files]]));
      return json({ [classType]: { input: { required } } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, uploads, submitted: () => prompt! };
}

/** The vast model of a role's operation, as a vast project resolves it (ADR 0062). */
async function vastModel(role: string) {
  const operation = operationOfItem(Object.entries(ROLE_OF).find(([, name]) => name === role)![0], role);
  const providers = { image: 'comfyui', video: 'vast', lipsync: 'vast' } as ProjectConfig['providers'];
  return resolveModel(modelCatalog(await loadModelsConfig()), { operation, config: { providers } });
}

const ROLE_OF: Record<Operation, string> = {
  textToVideo: 'video.text_to_video',
  imageToVideo: 'video.image_to_video.quality',
  firstLastFrameToVideo: 'video.first_last_frame',
  referenceToVideo: 'video.reference_to_video',
  lipSync: 'video.lipsync',
} as Record<Operation, string>;

function request(model: string, params: Record<string, unknown>, paths: { root: string; frame: string; end: string; vocal: string }, operation: Operation): ProviderInput {
  return {
    model,
    prompt: 'Realistic live-action look. SHOT 1: The scene opens exactly on image 1; she smiles. Audio: room tone.',
    references:
      operation === 'textToVideo' ? [] : operation === 'firstLastFrameToVideo' ? [paths.frame, paths.end] : [paths.frame],
    ...(operation === 'lipSync' ? { audio: paths.vocal, audioStartSeconds: 12.5 } : {}),
    seed: 42,
    width: 1920,
    height: 1080,
    durationSeconds: 4.65,
    params,
    outputDir: join(paths.root, 'out'),
    idempotencyKey: '0123456789abcdefffff',
  };
}

describe('the vast MiniMax H3 workflows', () => {
  it('ships one tagged export per operation', () => {
    for (const [name, operation] of EXPORTS) {
      const workflow = read(name);
      expect(h3Family(workflow), name).toBe('plain');
      // Not a Pika graph: no Flex or FL2VA prompt, no Pika locks.
      expect(pikaVariant(workflow), name).toBeUndefined();
      const inspection = inspectWorkflow(workflow);
      expect(inspection.operations[0], name).toBe(operation);
      expect(inspection.warnings, name).toEqual([]);
    }
  });

  it('every export passes the tag and model-lock checks and runs on a mocked server', async () => {
    for (const [name, operation] of EXPORTS) {
      const paths = await scratch();
      const server = fakeServer();
      const comfy = new ComfyUIProvider({ workflowsDir: VAST_DIR, fetchImpl: server.fetchImpl, pollIntervalMs: 1 });
      const resolved = await vastModel(ROLE_OF[operation]);
      expect(resolved.model, name).toBe(name);
      const output = await comfy[operation](request(resolved.model, resolved.params, paths, operation));
      expect(output.files, name).toHaveLength(1);
      const submitted = server.submitted();
      const byTag = (tag: string) => submitted[nodesWithTitle(submitted, tag)[0]!]!.inputs;
      expect(byTag('cs:seed').noise_seed, name).toBe(42);
      expect(byTag('cs:duration').value, name).toBe(4.65);
      expect(byTag('cs:aspect'), name).toMatchObject({ aspect_ratio: '16:9 (Widescreen)', megapixels: 0.9 });
      expect(byTag('cs:output').filename_prefix, name).toBe(`coreslopper/${name}/0123456789abcdef`);
      const prompt = byTag('cs:prompt');
      expect(prompt.value ?? prompt.prompt, name).toMatch(/^Realistic live-action look/);
      // The template's example images never leak into a clip.
      for (const node of Object.values(submitted).filter((node) => node.class_type === 'LoadImage')) {
        expect(String(node.inputs.image), name).toMatch(/^coreslopper\//);
      }
    }
  });

  it('runs image-to-video and first/last frame with the frames they are given', async () => {
    const paths = await scratch();
    const server = fakeServer();
    const comfy = new ComfyUIProvider({ workflowsDir: VAST_DIR, fetchImpl: server.fetchImpl, pollIntervalMs: 1 });
    await comfy.firstLastFrameToVideo(request('h3-flf2v', {}, paths, 'firstLastFrameToVideo'));
    const flf = server.submitted();
    // ST-208: the reference-to-video model, the frames as <Picture 1>/<Picture 2>, anchored at the first and last frame.
    const start = nodesWithTitle(flf, 'cs:start_image')[0]!;
    const end = nodesWithTitle(flf, 'cs:end_image')[0]!;
    const ref2va = Object.values(flf).find((node) => node.class_type === 'MiniMaxH3ReferenceToVideo')!;
    expect(ref2va.inputs['ref_images.ref_image_0']).toEqual([start, 0]);
    expect(ref2va.inputs['ref_images.ref_image_1']).toEqual([end, 0]);
    const guides = Object.values(flf).filter((node) => node.class_type === 'MiniMaxH3AddGuide');
    expect(guides.map((guide) => [guide.inputs.image, guide.inputs.frame_idx])).toEqual([
      [[start, 0], 0],
      [[end, 0], -1],
    ]);
    expect(server.uploads).toHaveLength(2);
    expect(flf[start]!.inputs.image).toBe(`coreslopper/${server.uploads[0]}`);
    expect(flf[end]!.inputs.image).toBe(`coreslopper/${server.uploads[1]}`);

    await comfy.textToVideo(request('h3-t2v', {}, paths, 'textToVideo'));
    const t2v = server.submitted();
    expect(Object.values(t2v).some((node) => node.class_type === 'LoadImage')).toBe(false);
  });

  it('rejects a vast workflow that loads another model or leaves the template sampler', async () => {
    const pikaLora = read('h3-ref2va');
    const lora = Object.values(pikaLora).find((node) => node.class_type === 'LoraLoaderModelOnly')!;
    lora.inputs.lora_name = 'pika_h3_flex_ref2va_v1_bf16.safetensors';
    const otherUnet = read('h3-t2v');
    Object.values(otherUnet).find((node) => node.class_type === 'UNETLoader')!.inputs.unet_name = 'wan22.safetensors';
    const sampler = read('h3-i2v');
    Object.values(sampler).find((node) => node.class_type === 'KSamplerSelect')!.inputs.sampler_name = 'euler';
    const untagged = read('h3-i2v');
    untagged['114']!._meta = { title: 'Load Image' };
    const paths = await scratch({ 'pika-lora': pikaLora, 'other-unet': otherUnet, sampler, untagged });
    const comfy = new ComfyUIProvider({ workflowsDir: paths.dir, fetchImpl: fakeServer().fetchImpl });
    for (const [model, operation, message] of [
      ['pika-lora', 'referenceToVideo', /not in comfyui_locks\.h3-ref2va\.lora_name/],
      ['other-unet', 'textToVideo', /not in comfyui_locks\.h3-fl2va\.unet_name/],
      ['sampler', 'imageToVideo', /sampler must be res_multistep/],
      ['untagged', 'imageToVideo', /\(MiniMax H3 FL2VA\) has no node titled cs:start_image/],
    ] as const) {
      await expect(
        comfy.buildPrompt(request(model, {}, paths, operation), operation, { start: 'f.png', indexedReferences: ['f.png'] }),
        model,
      ).rejects.toThrow(message);
    }
  });

  it('rejects a first/last-frame graph whose frames are not anchored at the first and the last frame', async () => {
    const shifted = read('h3-flf2v');
    shifted['169']!.inputs.frame_idx = 120;
    const unguided = read('h3-flf2v');
    unguided['126']!.inputs.conditioning = ['147', 0];
    const unreferenced = read('h3-flf2v');
    delete unreferenced['136']!.inputs['ref_images.ref_image_1'];
    const untagged = read('h3-flf2v');
    untagged['167']!._meta = { title: 'Load Image' };
    const paths = await scratch({ shifted, unguided, unreferenced, untagged });
    const comfy = new ComfyUIProvider({ workflowsDir: paths.dir, fetchImpl: fakeServer().fetchImpl });
    for (const [model, message] of [
      ['shifted', /\(MiniMax H3 first\/last frame\): the end frame needs a MiniMaxH3AddGuide at frame_idx -1/],
      ['unguided', /: the guides must feed the guider\.$/],
      ['unreferenced', /the end frame must be ref_images\.ref_image_1/],
      ['untagged', /\(MiniMax H3 Ref2VA\) has no node titled cs:end_image/],
    ] as const) {
      await expect(
        comfy.buildPrompt(request(model, {}, paths, 'firstLastFrameToVideo'), 'firstLastFrameToVideo', { start: 'f.png', end: 'e.png' }),
        model,
      ).rejects.toThrow(message);
    }
  });

  it('keeps the fixed part of a vast workflow out of node_inputs', async () => {
    const paths = await scratch();
    const comfy = new ComfyUIProvider({ workflowsDir: VAST_DIR, fetchImpl: fakeServer().fetchImpl });
    await expect(
      comfy.buildPrompt(request('h3-t2v', { node_inputs: { '140:139.value': true } }, paths, 'textToVideo'), 'textToVideo'),
    ).rejects.toThrow(/must address a cs: tag/);
  });
});

describe('lip-sync on vast', () => {
  it('a lipSync item of a project with providers.lipsync vast runs the lip-sync workflow', async () => {
    const project: Pick<ProjectConfig, 'providers'> = { providers: { image: 'comfyui', video: 'comfyui', lipsync: 'vast' } };
    const provider = providerForRole(project, 'video.lipsync');
    expect(provider).toBe('vast');
    const resolved = resolveModel(modelCatalog(await loadModelsConfig()), { operation: 'lipsync', config: project });
    expect(resolved).toMatchObject({ provider: 'vast', model: 'h3-ref2va-lipsync', pricing: { usd: 0 } });

    const paths = await scratch();
    const server = fakeServer();
    const comfy = new ComfyUIProvider({ workflowsDir: VAST_DIR, fetchImpl: server.fetchImpl, pollIntervalMs: 1 });
    await comfy.lipSync(request(resolved.model, resolved.params, paths, 'lipSync'));
    const submitted = server.submitted();
    const byTag = (tag: string) => submitted[nodesWithTitle(submitted, tag)[0]!]!.inputs;
    const [faceUpload, vocalUpload] = server.uploads.map((name) => `coreslopper/${name}`);
    expect(byTag('cs:ref_0').image).toBe(faceUpload);
    expect(byTag('cs:audio').audio).toBe(vocalUpload);
    expect(byTag('cs:audio_start')).toMatchObject({ start_index: 12.5, duration: [nodesWithTitle(submitted, 'cs:duration')[0], 0] });
    const [guideId, guide] = Object.entries(submitted).find(([, node]) => node.class_type === 'MiniMaxH3AddGuide')!;
    expect(guide.inputs.frame_idx).toBe(0);
    expect(guide.inputs.audio).toEqual([nodesWithTitle(submitted, 'cs:audio_start')[0], 0]);
    expect(Object.values(submitted).find((node) => node.class_type === 'BasicGuider')!.inputs.conditioning).toEqual([guideId, 0]);
  });

  it('rejects a lip-sync graph without the guide at frame 0 or with the vocal on ref_audios', async () => {
    const shifted = read('h3-ref2va-lipsync');
    Object.values(shifted).find((node) => node.class_type === 'MiniMaxH3AddGuide')!.inputs.frame_idx = 12;
    const unguided = read('h3-ref2va-lipsync');
    delete unguided['202'];
    unguided['126']!.inputs.conditioning = ['136', 0];
    const asReference = read('h3-ref2va-lipsync');
    asReference['136']!.inputs['ref_audios.ref_audio_0'] = ['201', 0];
    const paths = await scratch({ shifted, unguided, 'as-reference': asReference });
    const comfy = new ComfyUIProvider({ workflowsDir: paths.dir, fetchImpl: fakeServer().fetchImpl });
    for (const [model, message] of [
      ['shifted', /\(MiniMax H3 lip-sync\): the audio guide must start at frame_idx 0/],
      ['unguided', /exactly one MiniMaxH3AddGuide/],
      ['as-reference', /no reference audio on MiniMaxH3ReferenceToVideo/],
    ] as const) {
      await expect(
        comfy.buildPrompt(request(model, {}, paths, 'lipSync'), 'lipSync', { indexedReferences: ['f.png'], audio: 'v.wav' }),
        model,
      ).rejects.toThrow(message);
    }
  });
});

describe('the vast models in config/models.yaml', () => {
  it('gives every clip operation, lip-sync included, a vast model at price 0 with its shipped export', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    const vast = catalog.models.filter((model) => model.provider === 'vast');
    const operations = [...new Set(vast.flatMap((model) => Object.keys(model.operations)))].sort();
    expect(operations).toEqual(['first_last_frame', 'image_to_video', 'lipsync', 'reference_to_video', 'text_to_video']);
    for (const model of vast) {
      for (const [operation, entry] of Object.entries(model.operations)) {
        expect(entry!.pricing?.usd, operation).toBe(0);
        // The rent per clip is a planning figure for the board, from a bench (ST-096).
        expect(entry!.rent?.usd, `${model.id} ${operation}`).toBeGreaterThan(0);
        expect(readFileSync(join(VAST_DIR, `${entry!.model}.json`), 'utf8').length, operation).toBeGreaterThan(0);
      }
    }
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
