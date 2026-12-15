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
