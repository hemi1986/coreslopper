// A workspace with a music video whose storyboard has two world shots and an AI clip (ST-259): "shot-003" runs from
// frame 300 to frame 420 at 30 fps, the song has downbeats at 0, 5, 11.5 and 15 s, and "shot-005" is an AI clip.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { localMotionWorkspace, type KitWorkspace } from './local-motion-workspace.ts';

export const TIMING = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 20, sampleRate: 48_000 },
  bpm: 120,
  beats: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  downbeats: [0, 5, 11.5, 15],
  onsets: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  energy: { hop: 512, fps: 10, values: [0.5] },
  sections: [{ id: 'scene', label: 'Scene', start: 0, end: 20, confidence: 1, sources: ['fixture'] }],
  lines: [],
  meta: { generator: 'test' },
};

export const STYLE = {
  version: 1,
  name: 'World direction test',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
};

export const CHARACTERS = { version: 1, characters: [{ id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' }] };

const SETS = {
  version: 1,
  sets: [{ id: 'hangar', name: 'Hangar', description: 'A hangar.', prompt: 'Hangar.', world: 'sets/hangar/world/venue.yaml' }],
};

/** The direction scenario 1 accepts: its one action ends on the third downbeat (11.5 s = frame 345 of the film). */
export const WORLD_DIRECTION = {
  target: 'door',
  actions: [{ object: 'door', end: { type: 'downbeat', index: 2 } }],
};

export interface WorldDirectionWorkspace extends KitWorkspace {
  directionPath: (shot?: string) => string;
}

const cut = { type: 'cut', duration: 0 };

/** The workspace; `direction` is written as `assets/worlds/<shot>.yaml` (`shot-003` by default) unless it is null. */
export async function worldDirectionWorkspace(
  options: { shot?: string; direction?: Record<string, unknown> | string | null } = {},
): Promise<WorldDirectionWorkspace> {
  const { shot = 'shot-003', direction = WORLD_DIRECTION } = options;
  const target = await localMotionWorkspace();
  const dir = target.projectDir;
  await writeFile(join(dir, 'timing.json'), `${JSON.stringify(TIMING, null, 2)}\n`);
  await writeFile(join(dir, 'style.yaml'), stringify(STYLE));
  await writeFile(join(dir, 'characters.yaml'), stringify(CHARACTERS));
  await writeFile(join(dir, 'sets.yaml'), stringify(SETS));
  const world = (id: string, from: number, to: number) => ({
    id,
    section: 'scene',
    start: { type: 'time', seconds: from },
    end: { type: 'time', seconds: to },
    source: 'world',
    description: 'The hangar door rises.',
    transition: cut,
    refs: { style: [], characters: [], sets: ['hangar'] },
  });
  await writeFile(
    join(dir, 'storyboard.yaml'),
    stringify({
      version: 1,
      shots: [
        world('shot-001', 0, 10),
        world('shot-003', 10, 14),
        {
          id: 'shot-005',
          section: 'scene',
          start: { type: 'time', seconds: 14 },
          end: { type: 'time', seconds: 20 },
          source: 'ai-clip',
          description: 'A theatrical moment.',
          prompts: { keyframe: 'assets/keyframes/shot-005.png', video: 'A slow camera move.' },
          refs: { style: [], characters: ['mara'] },
        },
      ],
    }),
  );
  await mkdir(join(dir, 'assets', 'worlds'), { recursive: true });
  const directionPath = (id = shot) => join(dir, 'assets', 'worlds', `${id}.yaml`);
  if (direction !== null) await writeFile(directionPath(), typeof direction === 'string' ? direction : stringify(direction));
  return { ...target, directionPath };
}
