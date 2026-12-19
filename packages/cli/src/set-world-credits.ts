import { dirname, join } from 'node:path';
import { type LoadedProject, type WorldPlateCredit } from '@coreslopper/core';
import { readWorldPlatesRecord } from './world-plates.js';
import { readWorldRenderRecord } from './world-render.js';

// The outside media of the set worlds a storyboard uses (ST-273): Meridian reports a credit per reference;
// `world render` records them with the world render, `world plates` with each set's rendered plates.

type SetWorldProject = Pick<LoadedProject, 'paths'> & Partial<Pick<LoadedProject, 'storyboard'>>;

/** The world render's references when a shot is a world shot. The record lists them for the whole run, not per set. */
function worldShotReferences(project: SetWorldProject): WorldPlateCredit[] {
  if (!project.storyboard?.shots.some((shot) => shot.source === 'world')) return [];
  return readWorldRenderRecord(project.paths.root)?.credits ?? [];
}

/** The references of every set a shot names a rendered plate of (`refs.plate`), from the canon or the project. */
function plateReferences(project: SetWorldProject): WorldPlateCredit[] {
  const named = new Set((project.storyboard?.shots ?? []).flatMap((shot) => shot.refs.plate ?? []));
  const setsRoot = dirname(project.paths.sets ?? join(project.paths.root, 'sets.yaml'));
  const setIds = [...new Set([...named].map((plate) => plate.split('/')[0]!))].sort();
  return setIds.flatMap((setId) => {
    const record = readWorldPlatesRecord(setsRoot, setId);
    // A plate the record does not hold was not rendered from the set world: it shows none of its media.
    return record?.plates.some((plate) => named.has(`${setId}/${plate.id}`)) ? record.credits : [];
  });
}

/**
 * The credit texts of the set worlds the storyboard uses: of the world render when it has a world shot, then of the
 * sets whose rendered plates its shots name.
 */
export function usedSetWorldCredits(project: SetWorldProject): string[] {
  return [...worldShotReferences(project), ...plateReferences(project)].flatMap((reference) => reference.credit ?? []);
}
