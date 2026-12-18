// A workspace with one AI-clip shot and a blockout file (ST-224): shared by the command tests and the render test.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { localMotionWorkspace, type KitWorkspace } from './local-motion-workspace.ts';

/** A 3-second timing of one section "scene". */
const TIMING = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 3, sampleRate: 48_000 },
  bpm: 120,
  beats: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  downbeats: [0, 1, 2, 3],
  onsets: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  energy: { hop: 512, fps: 10, values: [0.5] },
  sections: [{ id: 'scene', label: 'Scene', start: 0, end: 3, confidence: 1, sources: ['fixture'] }],
  lines: [],
  meta: { generator: 'test' },
};

const STYLE = {
  version: 1,
  name: 'Blockout test',
  palette: { background: '#101010', text: '#ffffff' },
  typography: { body: { family: 'Inter', weight: 400 } },
};

const CHARACTERS = {
  version: 1,
  characters: [
    { id: 'mara', name: 'Mara', description: 'A woman in a raincoat.' },
    { id: 'teo', name: 'Teo', description: 'A man with a lantern.' },
  ],
};

/** The blockout accepted by scenario 1: "mara" and "teo", a box and two camera keys; seconds states 73 frames (ST-231). */
export const BLOCKOUT = {
  seconds: 3.0417,
  mannequins: [
    {
      character: 'mara',
      moves: [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 2 },
      ],
      path: [
        { at: 0, x: -1, z: 0 },
        { at: 2, x: 0, z: 0 },
      ],
      facing: 0,
    },
    {
      character: 'teo',
      moves: [{ move: 'idle', at: 0 }],
      path: [{ at: 0, x: 1, z: 0 }],
      facing: 0,
    },
  ],
  props: [{ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1] }],
  camera: [
    { at: 0, position: [0, 1.5, 5], target: [0, 1, 0], focalLength: 35 },
    { at: 3, position: [0, 1.2, 4], target: [0, 1, 0], focalLength: 50 },
  ],
  control: { type: 'depth', strength: 1 },
};

export interface BlockoutWorkspace extends KitWorkspace {
  blockoutPath: (shot?: string) => string;
}

/**
 * The workspace with one AI-clip shot "shot-004" of 3 seconds (or another shot of the same length) and its blockout.
 * `blockout` is written as `assets/blockouts/<shot>.json` unless `write` is false.
 */
export async function blockoutWorkspace(options: {
  shot?: string;
  blockout?: Record<string, unknown> | null;
  write?: boolean;
  chars?: string[];
  plansBlockout?: boolean;
} = {}): Promise<BlockoutWorkspace> {
  const { shot = 'shot-004', blockout = BLOCKOUT, write = true, chars = ['mara', 'teo'], plansBlockout = true } = options;
  const target = await localMotionWorkspace();
  await writeFile(join(target.projectDir, 'timing.json'), `${JSON.stringify(TIMING, null, 2)}\n`);
  await writeFile(join(target.projectDir, 'style.yaml'), stringify(STYLE));
  await writeFile(join(target.projectDir, 'characters.yaml'), stringify(CHARACTERS));
  await writeFile(
    join(target.projectDir, 'storyboard.yaml'),
    stringify({
      version: 1,
      shots: [
        {
          id: shot,
          section: 'scene',
          start: { type: 'time', seconds: 0 },
          end: { type: 'time', seconds: 3 },
          source: 'ai-clip',
          description: 'A theatrical moment.',
          prompts: { keyframe: 'assets/keyframes/shot-004.png', video: 'A slow camera move.' },
          ...(plansBlockout ? { blockout: true } : {}),
          refs: { style: [], characters: chars },
        },
      ],
    }),
  );
  const blockoutDir = join(target.projectDir, 'assets', 'blockouts');
  await mkdir(blockoutDir, { recursive: true });
  if (write && blockout) await writeFile(join(blockoutDir, `${shot}.json`), `${JSON.stringify(blockout, null, 2)}\n`);
  return { ...target, blockoutPath: (id = shot) => join(target.projectDir, 'assets', 'blockouts', `${id}.json`) };
}
