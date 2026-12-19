import { type LoadedProject } from '@coreslopper/core';
import { readWorldRenderRecord } from './world-render.js';

// The outside media of the set worlds a storyboard uses (ST-273): Meridian reports a credit per reference, and
// `world render` records them with the world render.

/**
 * The credits of the set worlds the storyboard uses: those of the world render when a shot is a world shot. The record
 * lists them for the whole run, not per set.
 */
export function usedSetWorldCredits(project: Pick<LoadedProject, 'paths'> & Partial<Pick<LoadedProject, 'storyboard'>>): string[] {
  const shots = project.storyboard?.shots ?? [];
  if (!shots.some((shot) => shot.source === 'world')) return [];
  const record = readWorldRenderRecord(project.paths.root);
  return (record?.credits ?? []).flatMap((reference) => reference.credit ?? []);
}
