/**
 * The model files of the MiniMax H3 Ultimate Max graph (`comfyui/workflows/h3-max.json`), and the weights a pick
 * runs it on. The graph ships with the small files (`int8`); a pick's `weights` setting swaps the H3 models, the text
 * encoder, the video VAE and the ControlNet patch for larger ones. `gpu up` downloads the files of the weights it
 * is asked for into the rental (ADR 0077).
 */
import { ConfigError } from '@coreslopper/core';
import type { ComfyWorkflow } from './comfyui.js';

/** The weights a Max pick may run on, smallest first. */
export const H3_WEIGHTS = ['int8', 'pruned-bf16', 'bf16'] as const;
export type H3Weights = (typeof H3_WEIGHTS)[number];

/** One file of a weights set: the ComfyUI models folder, its Hugging Face path, its size in GB. */
export interface H3File {
  folder: string;
  /** `<owner>/<repo>/resolve/main/<path>` on huggingface.co. */
  path: string;
  gb: number;
}

const MINIMAX = 'Comfy-Org/MiniMax-H3/resolve/main';

function file(folder: string, path: string, gb: number): H3File {
  return { folder, path, gb };
}

/** The parts of the graph a weights set swaps. */
interface H3WeightFiles {
  fl2va: H3File;
  ref2va: H3File;
  textEncoder: H3File;
  videoVae: H3File;
  controlnet: H3File;
}

/** Per weights set, the files of the swapped parts (Comfy-Org/MiniMax-H3, checked 2026-12-20). */
export const H3_WEIGHT_FILES: Record<H3Weights, H3WeightFiles> = {
  int8: {
    fl2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors`, 21),
    ref2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors`, 21),
    textEncoder: file('text_encoders', `${MINIMAX}/text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`, 15.7),
    videoVae: file('vae', `${MINIMAX}/vae/minimax_h3_video_vae_int8_convrot.safetensors`, 2.8),
    controlnet: file('model_patches', `${MINIMAX}/model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`, 4.5),
  },
  'pruned-bf16': {
    fl2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_fl2va_pruned_bf16.safetensors`, 40.2),
    ref2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_ref2va_pruned_bf16.safetensors`, 40.2),
    textEncoder: file('text_encoders', `${MINIMAX}/text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors`, 27.1),
    videoVae: file('vae', `${MINIMAX}/vae/minimax_h3_video_vae_fp16.safetensors`, 5.2),
    controlnet: file('model_patches', `${MINIMAX}/model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors`, 8.4),
  },
  bf16: {
    fl2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_fl2va_bf16.safetensors`, 66.3),
    ref2va: file('diffusion_models', `${MINIMAX}/diffusion_models/minimax_h3_ref2va_bf16.safetensors`, 66.3),
    textEncoder: file('text_encoders', `${MINIMAX}/text_encoders/qwen3vl_32b_minimax_h3_bf16.safetensors`, 51.5),
    videoVae: file('vae', `${MINIMAX}/vae/minimax_h3_video_vae_fp16.safetensors`, 5.2),
    controlnet: file('model_patches', `${MINIMAX}/model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors`, 8.4),
  },
};

/** The files the graph reads whatever the weights: audio VAE, speed LoRAs and adapters, upscalers, RIFE, pose models. */
export const H3_MAX_SHARED_FILES: readonly H3File[] = [
  file('vae', `${MINIMAX}/vae/minimax_h3_audio_vae_fp32.safetensors`, 0.6),
  file('latent_upscale_models', 'TensorForger/Steppe-H3-Video/resolve/main/steppe_h3_video_259M_4step.safetensors', 0.3),
  file('loras', 'Lakonik/pi-H3/resolve/main/pi_h3_1_5_4step_dwd_adapter_int8_convrot.safetensors', 2.2),
  file('loras', 'Lakonik/pi-H3/resolve/main/pi_h3_1_5_2step_dwd_adapter_int8_convrot.safetensors', 2.2),
  file('loras', 'lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_fl2v_turbo_8step_v1.2_768p_comfyui_bf16.safetensors', 2),
  file('loras', 'lightx2v/Minimax-h3-Turbo/resolve/main/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16.safetensors', 2),
  file('loras', `${MINIMAX}/loras/pika_h3_flex_fl2va_v1_bf16.safetensors`, 2),
  file('loras', `${MINIMAX}/loras/pika_h3_flex_ref2va_v1_bf16.safetensors`, 2),
  file('loras', 'Pika-Labs/Pika-H3-Flex-Turbo-LoRA/resolve/main/pika_h3_flex_turbo_4step_fl2va_lite_r32.safetensors', 0.5),
  file('loras', 'Pika-Labs/Pika-H3-Flex-Turbo-LoRA/resolve/main/pika_h3_flex_turbo_4step_ref2va_lite_r32.safetensors', 0.5),
  file('loras', 'WepeNerd/H3_Ripple/resolve/main/minimax_H3_Ripple-v1.safetensors', 2),
  file('diffusion_models', 'Comfy-Org/RelayVSR/resolve/main/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors', 5.2),
  file('vae', 'Comfy-Org/RelayVSR/resolve/main/vae/relayvsr_flash_vae_x2_fp32.safetensors', 0.1),
  file('frame_interpolation', 'Comfy-Org/frame_interpolation/resolve/main/frame_interpolation/rife_v4.25.safetensors', 0.1),
  // The pose models of the ControlNet (pose) mode (H3_CONTROL_MODEL_FILES in comfyui.ts).
  file('checkpoints', 'Comfy-Org/SDPose/resolve/main/checkpoints/sdpose_wholebody_fp16.safetensors', 1.5),
  file('diffusion_models', 'Comfy-Org/SDPose/resolve/main/diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors', 0.2),
];

/** The node packs the Max graph needs besides ComfyUI's own nodes (GitHub owner/repository). */
export const H3_MAX_NODE_PACKS = ['Lakonik/ComfyUI-piFlow', 'TensorForger/ComfyUI-Steppe', 'WepeNerd/ComfyUI-WepeNerd'] as const;

export function fileName(entry: H3File): string {
  return entry.path.slice(entry.path.lastIndexOf('/') + 1);
}

/** Parse a weights value; undefined for none. */
export function parseH3Weights(value: unknown, label = 'weights'): H3Weights | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !(H3_WEIGHTS as readonly string[]).includes(value)) {
    throw new ConfigError(`${label} must be one of ${H3_WEIGHTS.join(', ')}, got ${JSON.stringify(value)}.`);
  }
  return value as H3Weights;
}

/**
 * Every file a rental needs for the given weights: the int8 set always (a pick without `weights` runs on it), the
 * shared files once, then the larger sets asked for. No file twice.
 */
export function h3MaxDownloads(weights: readonly H3Weights[]): H3File[] {
  const sets: H3Weights[] = ['int8', ...weights.filter((entry) => entry !== 'int8')];
  const files = [...sets.flatMap((set) => Object.values(H3_WEIGHT_FILES[set])), ...H3_MAX_SHARED_FILES];
  const seen = new Set<string>();
  return files.filter((entry) => (seen.has(entry.path) ? false : (seen.add(entry.path), true)));
}

/** The disk the files of `h3MaxDownloads(weights)` take, in GB, rounded up. */
export function h3MaxDownloadGb(weights: readonly H3Weights[]): number {
  return Math.ceil(h3MaxDownloads(weights).reduce((sum, entry) => sum + entry.gb, 0));
}

/**
 * Point the graph at the files of a weights set: every string input naming a file of a swapped part (the
 * PrimitiveString nodes of the model names, the text encoder and the video VAE loaders) gets that set's file. A
 * graph that names none of a part's files is not a Max graph this code knows.
 */
export function applyH3Weights(workflow: ComfyWorkflow, weights: H3Weights, label: string): void {
  const target = H3_WEIGHT_FILES[weights];
  for (const part of Object.keys(target) as (keyof H3WeightFiles)[]) {
    const names = new Set(H3_WEIGHTS.map((set) => fileName(H3_WEIGHT_FILES[set][part])));
    let found = false;
    for (const node of Object.values(workflow)) {
      for (const [input, value] of Object.entries(node.inputs)) {
        if (typeof value === 'string' && names.has(value)) {
          node.inputs[input] = fileName(target[part]);
          found = true;
        }
      }
    }
    if (!found) {
      throw new ConfigError(
        `ComfyUI workflow ${label} names no ${part} file of weights ${H3_WEIGHTS.join(', ')}; it cannot run on weights ${weights}.`,
      );
    }
  }
}
