// A workspace with a music video for `world render` (ST-260): a storyboard of AI clips and world shots in the set
// "hangar", at 30 fps. By default "shot-003" (4 s, 120 frames) and "shot-007" (3 s, 90 frames) are world shots, each
// with a world direction, and Meridian is installed; the song has downbeats at 0, 5, 8 and 15 s.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { meridianPythonPath } from '../../packages/core/src/index.ts';
import { localMotionWorkspace, type KitWorkspace } from './local-motion-workspace.ts';
import { CHARACTERS, STYLE, TIMING } from './world-direction-project.ts';

const cut = { type: 'cut', duration: 0 };

export interface WorldRenderWorkspace extends KitWorkspace {
  file: (path: string) => string;
  /** Writes `assets/worlds/<shot>.yaml`. */
  direction: (shot: string, content: Record<string, unknown> | string) => Promise<void>;
}

export interface WorldRenderOptions {
  /** Which of the shots are world shots; default both. An empty list makes every shot an AI clip. */
  worldShots?: string[];
  /** The world directions to write, by shot; a shot of `worldShots` without an entry gets none. Default: both a simple one. */
  directions?: Record<string, Record<string, unknown> | string>;
  /** `master` and the derivative sizes, as `[width, height]`; default 1920x1080 and 1080x1920. */
  formats?: { master: [number, number]; derivatives?: [number, number][] };
  /** Whether Meridian is there; default true. */
  installed?: boolean;
}

export const SIMPLE_DIRECTION = { target: 'door', note: 'The door rises.' };

const ai = (id: string, from: number, to: number) => ({
  id,
  section: 'scene',
  start: { type: 'time', seconds: from },
  end: { type: 'time', seconds: to },
  source: 'ai-clip',
  description: 'A theatrical moment.',
  prompts: { keyframe: `assets/keyframes/${id}.png`, video: 'A slow camera move.' },
  refs: { style: [], characters: ['mara'] },
});

const world = (id: string, from: number, to: number) => ({
  id,
  section: 'scene',
  start: { type: 'time', seconds: from },
  end: { type: 'time', seconds: to },
  source: 'world',
  description: `The hangar door rises in ${id}.`,
  transition: cut,
  refs: { style: [], characters: [], sets: ['hangar'] },
});

export async function worldRenderWorkspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const worldShots = options.worldShots ?? ['shot-003', 'shot-007'];
  const directions = options.directions ?? Object.fromEntries(worldShots.map((id) => [id, SIMPLE_DIRECTION]));
  const target = await localMotionWorkspace();
  const dir = target.projectDir;
  const file = (path: string) => join(dir, path);

  await writeFile(file('timing.json'), `${JSON.stringify({ ...TIMING, downbeats: [0, 5, 8, 15] }, null, 2)}\n`);
  await writeFile(file('style.yaml'), stringify(STYLE));
  await writeFile(file('characters.yaml'), stringify(CHARACTERS));
  await writeFile(
    file('sets.yaml'),
    stringify({
      version: 1,
      sets: [{ id: 'hangar', name: 'Hangar', description: 'A hangar.', prompt: 'Hangar.', world: 'sets/hangar/world/venue.yaml' }],
    }),
  );
  await mkdir(file('sets/hangar/world/studio'), { recursive: true });
  await writeFile(file('sets/hangar/world/venue.yaml'), 'version: 1\nenvironment: {sun: [0, 1, 0]}\n');
  await writeFile(file('sets/hangar/world/studio/prefabs.yaml'), 'prefabs: {}\n');

  const pieces: [string, number, number][] = [
    ['shot-001', 0, 6],
    ['shot-003', 6, 10],
    ['shot-005', 10, 15],
    ['shot-007', 15, 18],
    ['shot-009', 18, 20],
  ];
  const shots = pieces.map(([id, from, to]) => (worldShots.includes(id) ? world(id, from, to) : ai(id, from, to)));
  await writeFile(file('storyboard.yaml'), stringify({ version: 1, shots }));

  const config = parse(await readFile(file('project.yaml'), 'utf8')) as Record<string, unknown>;
  if (options.formats) {
    const [width, height] = options.formats.master;
    const format = (w: number, h: number) => ({ aspect: w > h ? '16:9' : '9:16', width: w, height: h, fps: 30 });
    config.formats = { master: format(width, height), derivatives: (options.formats.derivatives ?? []).map(([w, h]) => format(w, h)) };
  } else {
    config.formats = { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 }, derivatives: [{ aspect: '9:16', width: 1080, height: 1920, fps: 30 }] };
  }
  await writeFile(file('project.yaml'), stringify(config));

  await mkdir(file('assets/worlds'), { recursive: true });
  const direction = async (shot: string, content: Record<string, unknown> | string) =>
    writeFile(file(`assets/worlds/${shot}.yaml`), typeof content === 'string' ? content : stringify(content));
  for (const [shot, content] of Object.entries(directions)) await direction(shot, content);

  if (options.installed !== false) {
    await mkdir(join(target.root, '.tools', 'meridian'), { recursive: true });
    await writeFile(join(target.root, '.tools', 'meridian', 'studio.py'), '');
    const python = join(target.root, '.tools', 'meridian', ...meridianPythonPath('linux').split('/'));
    await mkdir(join(python, '..'), { recursive: true });
    await writeFile(python, '');
  }
  return { ...target, file, direction };
}
