import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { worldPlatesRecordPath, worldRenderRecordPath, type LoadedProject, type WorldPlateCredit } from '@coreslopper/core';
import { readWorldPlatesRecord } from './world-plates.js';
import { readWorldRenderRecord } from './world-render.js';

// The outside media of the set worlds a storyboard uses (ST-273): Meridian reports a credit per reference;
// `world render` records them with the world render, `world plates` with each set's rendered plates.

type SetWorldProject = Pick<LoadedProject, 'paths'> & Partial<Pick<LoadedProject, 'storyboard'>>;

/** What one record credits, or the TODO for a record that is there and cannot be read. */
interface Recorded {
  references: WorldPlateCredit[];
  todo?: string;
}

/** The world render's references when a shot is a world shot. The record lists them for the whole run, not per set. */
function worldShotReferences(project: SetWorldProject): Recorded {
  if (!project.storyboard?.shots.some((shot) => shot.source === 'world')) return { references: [] };
  const record = readWorldRenderRecord(project.paths.root);
  if (record || !existsSync(join(project.paths.root, worldRenderRecordPath))) return { references: record?.credits ?? [] };
  return { references: [], todo: `${worldRenderRecordPath} cannot be read, so the credits of its set worlds are unknown (run world render again)` };
}

/** The references of every set a shot names a rendered plate of (`refs.plate`), from the canon or the project. */
function plateReferences(project: SetWorldProject): Recorded[] {
  const named = new Set((project.storyboard?.shots ?? []).flatMap((shot) => shot.refs.plate ?? []));
  const setsRoot = dirname(project.paths.sets ?? join(project.paths.root, 'sets.yaml'));
  const setIds = [...new Set([...named].map((plate) => plate.split('/')[0]!))].sort();
  return setIds.map((setId) => {
    const record = readWorldPlatesRecord(setsRoot, setId);
    const path = worldPlatesRecordPath(setId);
    if (!record && existsSync(join(setsRoot, path))) {
      return { references: [], todo: `${path} cannot be read, so the credits of its set world are unknown (run world plates again)` };
    }
    // A plate the record does not hold was not rendered from the set world: it shows none of its media.
    return { references: record?.plates.some((plate) => named.has(`${setId}/${plate.id}`)) ? record.credits : [] };
  });
}

/**
 * The credit texts of the set worlds the storyboard uses – of the world render when it has a world shot, then of the
 * sets whose rendered plates its shots name – and the TODOs of records that cannot be read.
 */
export function usedSetWorldCredits(project: SetWorldProject): { credits: string[]; todos: string[] } {
  const recorded = [worldShotReferences(project), ...plateReferences(project)];
  return {
    credits: recorded.flatMap(({ references }) => references.flatMap((reference) => reference.credit ?? [])),
    todos: recorded.flatMap(({ todo }) => todo ?? []),
  };
}
