import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { SetBibleSchema, readYamlFile, worldPlatesRecordPath, worldRenderRecordPath, type LoadedProject, type WorldPlateCredit } from '@coreslopper/core';
import { readWorldPlatesRecord } from './world-plates.js';
import { readWorldRenderRecord } from './world-render.js';

// The outside media of the set worlds a storyboard uses (ST-273): Meridian reports a credit per reference;
// `world render` records them with the world render, `world plates` with each set's rendered plates.

type SetWorldProject = Pick<LoadedProject, 'paths'> & Partial<Pick<LoadedProject, 'storyboard'>>;

/** What one record credits, and the TODOs for credits it does not tell. */
interface Recorded {
  references: WorldPlateCredit[];
  todos: string[];
}

/** The world render's references when a shot is a world shot. The record lists them for the whole run, not per set. */
function worldShotReferences(project: SetWorldProject): Recorded {
  if (!project.storyboard?.shots.some((shot) => shot.source === 'world')) return { references: [], todos: [] };
  const record = readWorldRenderRecord(project.paths.root);
  if (record) return { references: record.credits, todos: [] };
  const [state, run] = existsSync(join(project.paths.root, worldRenderRecordPath))
    ? ['cannot be read', 'run world render again']
    : ['is missing', 'run world render'];
  return { references: [], todos: [`${worldRenderRecordPath} ${state}, so the credits of its set worlds are unknown (${run})`] };
}

/** The references of every set a shot names a rendered plate of (`refs.plate`), from the canon or the project. */
async function plateReferences(project: SetWorldProject): Promise<Recorded[]> {
  const named = new Set((project.storyboard?.shots ?? []).flatMap((shot) => shot.refs.plate ?? []));
  const bibleFile = project.paths.sets ?? join(project.paths.root, 'sets.yaml');
  const bible = named.size && existsSync(bibleFile) ? await readYamlFile(bibleFile, SetBibleSchema) : undefined;
  const setsRoot = dirname(bibleFile);
  const setIds = [...new Set([...named].map((plate) => plate.split('/')[0]!))].sort();
  return setIds.map((setId) => {
    const record = readWorldPlatesRecord(setsRoot, setId);
    const path = worldPlatesRecordPath(setId);
    if (!record && existsSync(join(setsRoot, path))) {
      return { references: [], todos: [`${path} cannot be read, so the credits of its set world are unknown (run world plates again)`] };
    }
    const recorded = new Set(record?.plates.map((plate) => plate.id));
    // A plate with a view and an image was rendered from the set world, whether or not a record says so: `set use`
    // copies it without one. A plate without a view shows none of the set world's media.
    const unrecorded = (bible?.sets.find((set) => set.id === setId)?.plates ?? []).filter(
      (plate) => plate.view && plate.ref && named.has(`${setId}/${plate.id}`) && !recorded.has(plate.id),
    );
    return {
      references: record?.plates.some((plate) => named.has(`${setId}/${plate.id}`)) ? record.credits : [],
      todos: unrecorded.map((plate) => `${path} does not record plate ${plate.id}, so the credits of its set world are unknown (run world plates)`),
    };
  });
}

/**
 * The credit texts of the set worlds the storyboard uses – of the world render when it has a world shot, then of the
 * sets whose rendered plates its shots name – and the TODOs for credits no record tells.
 */
export async function usedSetWorldCredits(project: SetWorldProject): Promise<{ credits: string[]; todos: string[] }> {
  const recorded = [worldShotReferences(project), ...(await plateReferences(project))];
  return {
    credits: recorded.flatMap(({ references }) => references.flatMap((reference) => reference.credit ?? [])),
    todos: recorded.flatMap(({ todos }) => todos),
  };
}
