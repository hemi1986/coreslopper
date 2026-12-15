import { ValidationError } from './errors.js';
import type { TelaStartModel } from './tela-server.js';

/**
 * The pure rules of a generation on the `tela` provider (ST-185, ADR 0071): the clip's frames and size, and the start
 * settings an item needs from the server. The adapter (`packages/providers/src/tela.ts`) and the batch
 * (`packages/cli/src/tela-generation.ts`) both read them.
 */

/** Tela renders video at 24 fps (F3). */
export const TELA_FPS = 24;
/** The longest clip Tela renders in one pass: 651 frames, about 27.1 s (F3). */
export const TELA_MAX_FRAMES = 651;
/** The longest clip a tela item may ask for, in whole seconds. */
export const TELA_MAX_SECONDS = 27;

/**
 * The frames of a clip: its length at 24 fps, rounded up to the next `17k + 5` (F3): 3 s is 73 frames, 4 s 107, 5 s
 * 124. At least 5.
 */
export function telaFrames(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) throw new ValidationError(`A tela clip needs a positive length, got ${seconds}.`);
  const frames = Math.max(5, Math.ceil(seconds * TELA_FPS - 1e-9));
  return frames + ((((5 - (frames % 17)) % 17) + 17) % 17);
}

/** Refuses a clip longer than a tela model makes: `tela/minimax-h3 makes clips of at most 27 s; this item asks for 31 s`. */
export function checkTelaLength(model: string, seconds: number, maxSeconds = TELA_MAX_SECONDS): void {
  const limit = Math.min(maxSeconds, TELA_MAX_SECONDS);
  if (seconds > limit + 1e-9 || telaFrames(seconds) > TELA_MAX_FRAMES) {
    throw new ValidationError(`${model} makes clips of at most ${limit} s; this item asks for ${Number(seconds.toFixed(3))} s`);
  }
}

/** A size of `megapixels` with the aspect of `width`×`height`, both sides multiples of 32. */
export function telaSize(width: number, height: number, megapixels: number): { width: number; height: number } {
  const factor = Math.sqrt((megapixels * 1_000_000) / (width * height));
  return {
    width: Math.max(32, Math.round((width * factor) / 32) * 32),
    height: Math.max(32, Math.round((height * factor) / 32) * 32),
  };
}

/**
 * What an item needs from the server's start (AGG-TelaServer): the checkpoint it loads first, and what a request
 * cannot carry – the text encoder and the LoRA (Tela refuses both per request, spike). From the catalog entry's
 * `model` and params.
 */
export function telaStartOf(checkpoint: string, params: Record<string, unknown>): TelaStartModel {
  const textEncoder = params.text_encoder;
  const lora = params.lora;
  return {
    checkpoint,
    ...(typeof textEncoder === 'string' && textEncoder ? { textEncoder } : {}),
    ...(typeof lora === 'string' && lora ? { lora } : {}),
  };
}

/** Whether a running server's start serves an item: same text encoder and LoRA (another checkpoint loads by request). */
export function telaStartServes(running: Omit<TelaStartModel, 'checkpoint'>, needed: Omit<TelaStartModel, 'checkpoint'>): boolean {
  return (running.textEncoder ?? '') === (needed.textEncoder ?? '') && (running.lora ?? '') === (needed.lora ?? '');
}

/** The group key of an item's start settings: items with one key run one after another (HS-299). */
export function telaStartKey(start: TelaStartModel): string {
  return [start.checkpoint, start.textEncoder ?? '', start.lora ?? ''].join('\n');
}

/** The start settings as `tela serve` flags, for a message to the user who runs their own server. */
export function telaStartFlags(start: TelaStartModel): string {
  return [
    `--checkpoint ${start.checkpoint}`,
    ...(start.textEncoder ? [`--text-encoder ${start.textEncoder}`] : []),
    ...(start.lora ? [`--lora ${start.lora}`] : []),
  ].join(' ');
}

/** The bare name a baked **Reference Module** has in `refmods/` of the Tela model folder: made of its cache key (ST-187). */
export function refmodName(cacheKey: string): string {
  return `cs_${cacheKey.slice(0, 24)}`;
}

/** The subjects a reference module is baked for, and the concept Tela gets for each (ST-187). */
export const REFMOD_SUBJECTS = ['character', 'character_state', 'set'] as const;
export type RefmodSubject = (typeof REFMOD_SUBJECTS)[number];
export const REFMOD_RETENTIONS = ['fully_preserved', 'partially_preserved', 'attribute_transfer', 'weak_reference'] as const;
export type RefmodRetention = (typeof REFMOD_RETENTIONS)[number];

/** `tela refmod`'s concept for a subject: a character and its states are `character`, a set has none. */
export function refmodConcept(subject: RefmodSubject): string | undefined {
  return subject === 'set' ? undefined : 'character';
}

// ------------------------------------------------------------ clip operations (ST-192 to ST-196)

/** A masked edit is feathered by this many pixels (ST-192). */
export const TELA_MASK_FEATHER = 12;
/** The strength range Tela takes as `denoise`, for a masked edit of an image or a clip. */
export const TELA_STRENGTH_RANGE = { min: 0.05, max: 0.95 } as const;
/** How far an edit may move away from the source, per form (ST-192). */
export const TELA_EDIT_STRENGTH = { prompt: 0.6, mask: 0.85, face_fix: 0.65, swap: 1, keyframes: 1 } as const;
/** The last frames of a clip an extension continues from: Tela's example value (ST-194). */
export const TELA_EXTEND_BRIDGE_FRAMES = 39;
/** The forms of a **Clip Edit** (`editVideo`). */
export const CLIP_EDITS = ['prompt', 'mask', 'face_fix', 'swap', 'keyframes'] as const;
export type ClipEdit = (typeof CLIP_EDITS)[number];
/** The kinds of a **Control Video**: a skeleton render, a depth map, an edge map. */
export const CONTROL_TYPES = ['pose', 'depth', 'canny'] as const;
export type ControlType = (typeof CONTROL_TYPES)[number];
/** A prompt of a control item names none of these: the model draws them (F26). */
export const CONTROL_PROMPT_WORDS = ['skeleton', 'pose overlay', 'control video', 'depth map', 'the guide', 'guide video'] as const;

/** The frame a second of a clip is at 24 fps: what a keyframe is pinned to (ST-193). */
export function telaPinFrame(seconds: number): number {
  return Math.round(seconds * TELA_FPS);
}

/** A control clip covers a clip of `seconds` when it is at least half as long (Tela holds its last frame, F26). */
export function controlCovers(controlSeconds: number, clipSeconds: number): boolean {
  return controlSeconds + 0.05 >= clipSeconds / 2;
}

/** The first word of `CONTROL_PROMPT_WORDS` a prompt contains, if any. */
export function controlPromptViolation(prompt: string): string | undefined {
  const lower = prompt.toLowerCase();
  return CONTROL_PROMPT_WORDS.find((word) => lower.includes(word));
}

/** The model set a **Control Video** needs on top of the sets of its clip operation (the one set with `control: true`). */
export const TELA_CONTROL_SET = 'minimax-h3-controlnet';
/** The patch file of that set, named in `controlnet=` (bare names resolve in `model_patches/`, F19). */
export const TELA_CONTROLNET_FILE = 'minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors';
