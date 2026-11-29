import type { PostFxEffect } from '@coreslopper/core';
import { seedFromString } from './timing';

/** The share of a beat (or of the gap to the next onset) a glitch stays on after it fires. */
export const GLITCH_WINDOW = 0.25;

type Glitch = Extract<PostFxEffect, { effect: 'glitch' }>;

/**
 * How strong the glitch is on this frame: its `strength` in the first GLITCH_WINDOW of a downbeat or an onset, as
 * `useDownbeat` and `useOnset` report them, and 0 otherwise.
 */
export function glitchAmount(
  glitch: Glitch,
  downbeat: { downbeat: boolean; progress: number; index: number },
  onset: { index: number; progress: number },
): number {
  if (glitch.on === 'downbeat') return downbeat.downbeat && downbeat.progress < GLITCH_WINDOW ? glitch.strength : 0;
  if (glitch.on === 'onset') return onset.index >= 0 && onset.progress < GLITCH_WINDOW ? glitch.strength : 0;
  return 0;
}

/** The seed of the time-dependent effects (glitch, noise) on a frame: the shot id and the frame, never a clock. */
export function postFxSeed(shotId: string, frame: number): number {
  return (seedFromString(`${shotId}:${frame}`) % 100_000) / 100_000;
}
