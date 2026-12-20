// ST-225: the files of the Fun ControlNet on the local ComfyUI server and on the vast rental. The control graphs
// themselves are gone: the MiniMax H3 Max graph runs a control video in its ControlNet mode (ADR 0077).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { COMFYUI_MODEL_INPUTS } from '@coreslopper/core';
import { H3_CONTROL_MODEL_FILES, VastProvider, type FetchLike } from '../packages/providers/src/index.ts';

const PATCH = H3_CONTROL_MODEL_FILES.patch.file;

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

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

describe('model files on the vast rental', () => {
  it('a rental without a file of the Max graph refuses the item before queueing and says how to get it', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cs-vast-files-'));
    temporary.push(root);
    const calls: string[] = [];
    // The rental lacks the text encoder.
    const fetchImpl = objectInfoFetch({ clip_name: [] }, calls);
    const vast = new VastProvider({
      env: { VAST_COMFYUI_URL: 'https://quiet-words.trycloudflare.com', VAST_COMFYUI_TOKEN: 'rental-token' },
      fetchImpl,
      pollIntervalMs: 1,
    });
    await expect(
      vast.textToVideo({
        model: 'h3-max',
        prompt: 'A scene.',
        seed: 1,
        width: 1920,
        height: 1080,
        durationSeconds: 5,
        outputDir: root,
      }),
    ).rejects.toThrow(/qwen3vl_32b_minimax_h3_nvfp4_awq\.safetensors.*gpu down && gpu up --weights/);
    expect(calls.some((url) => url.endsWith('/prompt'))).toBe(false);
  });
});
