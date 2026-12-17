// ST-225: the MiniMax H3 Fun ControlNet graphs on the local ComfyUI server and on vast, their locks, doctor checks
// and the rental provisioning.
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { COMFYUI_MODEL_INPUTS, loadModelsConfig } from '@coreslopper/core';
import {
  ComfyUIProvider,
  H3_CONTROL_MODEL_FILES,
  VastProvider,
  h3ControlKind,
  h3Family,
  h3Variant,
  inspectWorkflow,
  nodesWithTitle,
  parseWorkflow,
  plainH3LockKey,
  type ComfyWorkflow,
  type FetchLike,
  type Operation,
} from '../packages/providers/src/index.ts';

const ROOT = join(__dirname, '..');
const DIRS = ['workflows', 'vast'] as const;
const PATCH = H3_CONTROL_MODEL_FILES.patch.file;

interface GraphSpec {
  name: string;
  operation: Operation;
  kind: 'depth' | 'pose';
  variant: 'ref2va' | 'fl2va';
}

const GRAPHS: GraphSpec[] = [
  { name: 'h3-ref2va-control', operation: 'referenceToVideo', kind: 'depth', variant: 'ref2va' },
  { name: 'h3-t2v-control', operation: 'textToVideo', kind: 'depth', variant: 'fl2va' },
  { name: 'h3-ref2va-control-pose', operation: 'referenceToVideo', kind: 'pose', variant: 'ref2va' },
  { name: 'h3-t2v-control-pose', operation: 'textToVideo', kind: 'pose', variant: 'fl2va' },
];

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function read(dir: (typeof DIRS)[number], name: string): ComfyWorkflow {
  return parseWorkflow(readFileSync(join(ROOT, 'comfyui', dir, `${name}.json`), 'utf8'), `${name}.json`);
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** Whether `from` depends on `source`, following links back through the graph. */
function dependsOn(workflow: ComfyWorkflow, from: string, source: string, seen = new Set<string>()): boolean {
  if (from === source) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  for (const value of Object.values(workflow[from]?.inputs ?? {})) {
    if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number') {
      if (dependsOn(workflow, value[0], source, seen)) return true;
    }
  }
  return false;
}

function sourceOf(workflow: ComfyWorkflow, id: string, input: string): string | undefined {
  const value = workflow[id]?.inputs[input];
  return Array.isArray(value) && typeof value[0] === 'string' ? value[0] : undefined;
}

function controlNode(workflow: ComfyWorkflow): { id: string; node: ComfyWorkflow[string] } {
  const entry = Object.entries(workflow).find(([, node]) => node.class_type === 'MiniMaxH3FunControlNetApply');
  expect(entry, 'MiniMaxH3FunControlNetApply').toBeDefined();
  return { id: entry![0], node: entry![1] };
}

describe('the MiniMax H3 Fun ControlNet graphs (ST-225)', () => {
  it('ships depth and pose graphs for ref2va and t2v locally and on vast, the same files, with the control tags', () => {
    for (const spec of GRAPHS) {
      const local = read('workflows', spec.name);
      const vast = read('vast', spec.name);
      expect(readFileSync(join(ROOT, 'comfyui', 'workflows', `${spec.name}.json`), 'utf8')).toBe(
        readFileSync(join(ROOT, 'comfyui', 'vast', `${spec.name}.json`), 'utf8'),
      );
      for (const workflow of [local, vast]) {
        expect(h3Family(workflow)).toBe('plain');
        expect(h3Variant(workflow)).toBe(spec.variant);
        expect(h3ControlKind(workflow)).toBe(spec.kind);
        const inspection = inspectWorkflow(workflow);
        expect(inspection.operations[0]).toBe(spec.operation);
        expect(inspection.warnings).toEqual([]);
        expect(nodesWithTitle(workflow, 'cs_control_video')).toHaveLength(1);
        expect(nodesWithTitle(workflow, 'cs_control_strength')).toHaveLength(1);
        for (const tag of ['cs:prompt', 'cs:seed', 'cs:duration', 'cs:aspect', 'cs:output', 'cs_turbo', 'cs_steps']) {
          expect(nodesWithTitle(workflow, tag).length, `${spec.name} ${tag}`).toBeGreaterThan(0);
        }
        if (spec.variant === 'ref2va') {
          expect(nodesWithTitle(workflow, 'cs:ref_0').length).toBeGreaterThan(0);
          expect(nodesWithTitle(workflow, 'cs_ref_image_size').length).toBeGreaterThan(0);
        }
        const turbo = workflow[nodesWithTitle(workflow, 'cs_turbo')[0]!]!;
        expect(turbo.inputs.value).toBe(false);
        const steps = workflow[nodesWithTitle(workflow, 'cs_steps')[0]!]!;
        expect(steps.inputs.value).toBe(20);
        const applies = Object.values(workflow).filter((node) => node.class_type === 'MiniMaxH3FunControlNetApply');
        expect(applies).toHaveLength(1);
        const patch = Object.values(workflow).find((node) => node.class_type === 'ModelPatchLoader')!;
        expect(patch.inputs.name).toBe(PATCH);
      }
    }
  });

  it('wires a depth graph straight from the control video to the apply node, with no SDPose node', () => {
    for (const spec of GRAPHS.filter((entry) => entry.kind === 'depth')) {
      const workflow = read('vast', spec.name);
      expect(Object.values(workflow).some((node) => /^(SDPose|RTDETR)/.test(node.class_type))).toBe(false);
      const control = nodesWithTitle(workflow, 'cs_control_video')[0]!;
      const { id, node } = controlNode(workflow);
      expect(dependsOn(workflow, sourceOf(workflow, id, 'control_video')!, control)).toBe(true);
      expect(Object.values(workflow).filter((entry) => entry.class_type === 'MiniMaxH3FunControlNetApply')).toHaveLength(1);
      const guider = Object.values(workflow).find((entry) => entry.class_type === 'BasicGuider')!;
      expect(guider.inputs.model).toEqual([id, 0]);
    }
  });

  it('wires a pose graph from the control video through SDPose to the apply node', () => {
    for (const spec of GRAPHS.filter((entry) => entry.kind === 'pose')) {
      const workflow = read('vast', spec.name);
      const control = nodesWithTitle(workflow, 'cs_control_video')[0]!;
      const extractor = Object.entries(workflow).find(([, node]) => node.class_type === 'SDPoseKeypointExtractor')!;
      const draw = Object.entries(workflow).find(([, node]) => node.class_type === 'SDPoseDrawKeypoints')!;
      const detector = Object.entries(workflow).find(([, node]) => node.class_type === 'RTDETR_detect')!;
      expect(dependsOn(workflow, sourceOf(workflow, extractor[0], 'image')!, control)).toBe(true);
      expect(sourceOf(workflow, draw[0], 'keypoints')).toBe(extractor[0]);
      expect(dependsOn(workflow, draw[0], extractor[0])).toBe(true);
      expect(dependsOn(workflow, sourceOf(workflow, extractor[0], 'bboxes')!, detector[0])).toBe(true);
      const { id, node } = controlNode(workflow);
      expect(dependsOn(workflow, sourceOf(workflow, id, 'control_video')!, draw[0])).toBe(true);
      expect(node.inputs.model_patch).toEqual([
        Object.entries(workflow).find(([, entry]) => entry.class_type === 'ModelPatchLoader')![0],
        0,
      ]);
      const guider = Object.values(workflow).find((entry) => entry.class_type === 'BasicGuider')!;
      expect(guider.inputs.model).toEqual([id, 0]);
    }
  });

  it('checks every control graph: tags, depth and pose wiring, and the locked files', async () => {
    const locks = (await loadModelsConfig(ROOT)).comfyui_locks;
    for (const spec of GRAPHS) {
      for (const dir of DIRS) {
        const workflow = read(dir, spec.name);
        expect(nodesWithTitle(workflow, 'cs_control_video'), `${spec.name} control video tag`).toHaveLength(1);
        expect(nodesWithTitle(workflow, 'cs_control_strength'), `${spec.name} control strength tag`).toHaveLength(1);
        const control = nodesWithTitle(workflow, 'cs_control_video')[0]!;
        const { id, node } = controlNode(workflow);
        if (spec.kind === 'depth') {
          expect(dependsOn(workflow, sourceOf(workflow, id, 'control_video')!, control), spec.name).toBe(true);
          expect(Object.values(workflow).some((entry) => /^(SDPose|RTDETR)/.test(entry.class_type)), spec.name).toBe(false);
        } else {
          const extractor = Object.entries(workflow).find(([, entry]) => entry.class_type === 'SDPoseKeypointExtractor')!;
          const draw = Object.entries(workflow).find(([, entry]) => entry.class_type === 'SDPoseDrawKeypoints')!;
          expect(dependsOn(workflow, sourceOf(workflow, extractor[0], 'image')!, control), spec.name).toBe(true);
          expect(sourceOf(workflow, draw[0], 'keypoints'), spec.name).toBe(extractor[0]);
          expect(dependsOn(workflow, sourceOf(workflow, id, 'control_video')!, draw[0]), spec.name).toBe(true);
        }
        expect(node.inputs.model).not.toEqual([id, 0]);
        const allowed = locks[plainH3LockKey(spec.variant, spec.kind)]!;
        expect(allowed.name).toContain(PATCH);
        if (spec.kind === 'pose') {
          expect(allowed.ckpt_name).toContain(H3_CONTROL_MODEL_FILES.sdpose.file);
          expect(allowed.unet_name).toContain(H3_CONTROL_MODEL_FILES.rtDetr.file);
        }
      }
    }
  });

  it('locks the patch file for every control graph and SDPose and RT-DETR for the pose graphs', async () => {
    const locks = (await loadModelsConfig(ROOT)).comfyui_locks;
    for (const spec of GRAPHS) {
      const workflow = read('workflows', spec.name);
      const key = plainH3LockKey(spec.variant, spec.kind);
      const allowed = locks[key];
      expect(allowed, key).toBeDefined();
      for (const node of Object.values(workflow)) {
        for (const input of COMFYUI_MODEL_INPUTS) {
          const file = node.inputs[input];
          if (typeof file !== 'string') continue;
          expect(allowed![input], `${key} ${input} ${file}`).toContain(file);
        }
      }
      expect(allowed!.name).toContain(PATCH);
      if (spec.kind === 'pose') {
        expect(allowed!.ckpt_name).toContain(H3_CONTROL_MODEL_FILES.sdpose.file);
        expect(allowed!.unet_name).toContain(H3_CONTROL_MODEL_FILES.rtDetr.file);
      } else {
        expect(allowed!.ckpt_name).toBeUndefined();
        expect(allowed!.unet_name).not.toContain(H3_CONTROL_MODEL_FILES.rtDetr.file);
      }
    }
  });

  it('refuses a control graph that loads another patch or pose file or chains a second apply node', async () => {
    const base = read('workflows', 'h3-ref2va-control');
    const otherPatch = JSON.parse(JSON.stringify(base)) as ComfyWorkflow;
    Object.values(otherPatch).find((node) => node.class_type === 'ModelPatchLoader')!.inputs.name =
      'minimax_h3_fun_controlnet_union_pruned_int8_convrot.safetensors';
    const otherSdpose = read('workflows', 'h3-ref2va-control-pose');
    Object.values(otherSdpose).find((node) => node.class_type === 'CheckpointLoaderSimple')!.inputs.ckpt_name =
      'other_sdpose.safetensors';
    const otherDetector = read('workflows', 'h3-ref2va-control-pose');
    Object.values(otherDetector).find((node) => node.class_type === 'UNETLoader' && node.inputs.unet_name === H3_CONTROL_MODEL_FILES.rtDetr.file)!.inputs.unet_name =
      'other_detector.safetensors';
    const chained = read('workflows', 'h3-ref2va-control');
    const { node: apply } = controlNode(chained);
    chained['999'] = { class_type: 'MiniMaxH3FunControlNetApply', inputs: { ...apply.inputs } };
    const root = await mkdtemp(join(tmpdir(), 'cs-control-locks-'));
    temporary.push(root);
    const dir = join(root, 'workflows');
    await mkdir(dir, { recursive: true });
    for (const [name, workflow] of Object.entries({ 'other-patch': otherPatch, 'other-sdpose': otherSdpose, 'other-detector': otherDetector, chained })) {
      await writeFile(join(dir, `${name}.json`), JSON.stringify(workflow));
    }
    const locks = (await loadModelsConfig(ROOT)).comfyui_locks;
    const comfy = new ComfyUIProvider({ workflowsDir: dir, locks, fetchImpl: async () => json({}) });
    const request = (model: string) => ({
      model,
      prompt: 'A scene.',
      references: ['frame.png'],
      seed: 1,
      width: 1920,
      height: 1080,
      durationSeconds: 5,
      outputDir: root,
    });
    const build = (model: string, operation: Operation) =>
      comfy.buildPrompt(
        request(model),
        operation,
        { indexedReferences: operation === 'referenceToVideo' ? ['frame.png'] : [] },
      );
    await expect(build('other-patch', 'referenceToVideo')).rejects.toThrow(
      /not in comfyui_locks\.h3-ref2va-control\.name/,
    );
    await expect(build('other-sdpose', 'referenceToVideo')).rejects.toThrow(
      /not in comfyui_locks\.h3-ref2va-control-pose\.ckpt_name/,
    );
    await expect(build('other-detector', 'referenceToVideo')).rejects.toThrow(
      /not in comfyui_locks\.h3-ref2va-control-pose\.unet_name/,
    );
    await expect(build('chained', 'referenceToVideo')).rejects.toThrow(/exactly one MiniMaxH3FunControlNetApply/);
  });
});

function objectInfoFetch(installed: Record<string, string[]>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const match = /\/object_info\/(.+)$/.exec(url);
    if (match) {
      const classType = decodeURIComponent(match[1]!);
      const inputs: Record<string, [string[]]> = {};
      for (const name of COMFYUI_MODEL_INPUTS) {
        if (installed[name]) inputs[name] = [installed[name]!];
      }
      return json({ [classType]: { input: { required: inputs } } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
}

describe('control model files on the local server (ST-225)', () => {
  it('refuses a control item whose server lacks the patch before uploading or queueing, with its download command', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cs-control-missing-'));
    temporary.push(root);
    const calls: string[] = [];
    const fetchImpl = objectInfoFetch(
      {
        unet_name: ['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'],
        clip_name: ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'],
        vae_name: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_audio_vae_fp32.safetensors'],
        lora_name: [
          'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
          'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
        ],
        name: [],
      },
      calls,
    );
    const comfy = new ComfyUIProvider({
      workflowsDir: join(ROOT, 'comfyui', 'workflows'),
      fetchImpl,
      locks: (await loadModelsConfig(ROOT)).comfyui_locks,
    });
    await expect(
      comfy.textToVideo({
        model: 'h3-t2v-control',
        prompt: 'A scene.',
        seed: 1,
        width: 1920,
        height: 1080,
        durationSeconds: 5,
        outputDir: root,
      }),
    ).rejects.toThrow(
      new RegExp(`${PATCH}.*hf download Comfy-Org/MiniMax-H3 model_patches/${PATCH}`),
    );
    expect(calls.some((url) => url.endsWith('/upload/image') || url.endsWith('/prompt'))).toBe(false);
  });

  it('refuses a pose item whose server lacks SDPose, naming that file and its command', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cs-control-pose-missing-'));
    temporary.push(root);
    const fetchImpl = objectInfoFetch({
      unet_name: [
        'minimax_h3_fl2va_pruned_int8_convrot.safetensors',
        'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
        H3_CONTROL_MODEL_FILES.rtDetr.file,
      ],
      clip_name: ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'],
      vae_name: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_audio_vae_fp32.safetensors'],
      lora_name: [
        'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
        'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
      ],
      name: [PATCH],
      ckpt_name: [],
    });
    const comfy = new ComfyUIProvider({
      workflowsDir: join(ROOT, 'comfyui', 'workflows'),
      fetchImpl,
      locks: (await loadModelsConfig(ROOT)).comfyui_locks,
    });
    await expect(
      comfy.textToVideo({
        model: 'h3-t2v-control-pose',
        prompt: 'A scene.',
        seed: 1,
        width: 1920,
        height: 1080,
        durationSeconds: 5,
        outputDir: root,
      }),
    ).rejects.toThrow(
      new RegExp(`${H3_CONTROL_MODEL_FILES.sdpose.file}.*hf download Comfy-Org/SDPose checkpoints/${H3_CONTROL_MODEL_FILES.sdpose.file}`),
    );
  });

  it('doctor names each missing control file with its download command', async () => {
    const { controlModelChecks } = await import('../packages/cli/src/doctor.ts');
    const fetchImpl = objectInfoFetch({
      unet_name: ['minimax_h3_fl2va_pruned_int8_convrot.safetensors', H3_CONTROL_MODEL_FILES.rtDetr.file],
      name: [PATCH],
      ckpt_name: [],
    });
    const checks = await controlModelChecks('http://comfy.test:8188', fetchImpl);
    const missing = checks.filter((check) => !check.ok);
    expect(missing.map((check) => check.id)).toEqual([`comfyui-model-${H3_CONTROL_MODEL_FILES.sdpose.file}`]);
    expect(missing[0]!.detail).toContain(H3_CONTROL_MODEL_FILES.sdpose.file);
    expect(missing[0]!.detail).toContain(`hf download Comfy-Org/SDPose checkpoints/${H3_CONTROL_MODEL_FILES.sdpose.file}`);

    const noneInstalled = await controlModelChecks(
      'http://comfy.test:8188',
      objectInfoFetch({ unet_name: [], name: [], ckpt_name: [] }),
    );
    expect(noneInstalled.filter((check) => !check.ok).map((check) => check.detail)).toEqual([
      expect.stringContaining(`hf download Comfy-Org/MiniMax-H3 model_patches/${PATCH}`),
      expect.stringContaining(`hf download Comfy-Org/SDPose checkpoints/${H3_CONTROL_MODEL_FILES.sdpose.file}`),
      expect.stringContaining(`hf download Comfy-Org/SDPose diffusion_models/${H3_CONTROL_MODEL_FILES.rtDetr.file}`),
    ]);
  });
});

describe("control model files on the vast rental (ST-225)", () => {
  it('a rental without the files refuses the item and says how to get them', async () => {
    const calls: string[] = [];
    const fetchImpl = objectInfoFetch(
      {
        unet_name: ['minimax_h3_fl2va_pruned_int8_convrot.safetensors', 'minimax_h3_ref2va_pruned_int8_convrot.safetensors'],
        clip_name: ['qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'],
        vae_name: ['minimax_h3_video_vae_int8_convrot.safetensors', 'minimax_h3_audio_vae_fp32.safetensors'],
        lora_name: [
          'minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors',
          'minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors',
        ],
        name: [],
      },
      calls,
    );
    const vast = new VastProvider({
      env: { VAST_COMFYUI_URL: 'https://quiet-words.trycloudflare.com', VAST_COMFYUI_TOKEN: 'rental-token' },
      fetchImpl,
      pollIntervalMs: 1,
    });
    await expect(
      vast.textToVideo({
        model: 'h3-t2v-control',
        prompt: 'A scene.',
        seed: 1,
        width: 1920,
        height: 1080,
        durationSeconds: 5,
        outputDir: await mkdtemp(join(tmpdir(), 'cs-vast-control-')),
      }),
    ).rejects.toThrow(
      new RegExp(`${PATCH}.*hf download Comfy-Org/MiniMax-H3 model_patches/${PATCH}.*gpu down && gpu up`),
    );
    expect(calls.some((url) => url.endsWith('/prompt'))).toBe(false);
  });
});
