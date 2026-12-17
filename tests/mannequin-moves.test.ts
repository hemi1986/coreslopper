import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MANNEQUIN_MOVES, mannequinMove } from '../packages/core/src/index.ts';
import * as browser from '../packages/core/src/browser.ts';

const MANNEQUIN_DIR = join(process.cwd(), 'packages/remotion/public/mannequin');

const REQUIRED_MOVES = [
  { name: 'walk', glb: 'mannequin/UAL1_Standard.glb', clip: 'Walk_Loop', seconds: 1.333, loops: true },
  { name: 'run', glb: 'mannequin/UAL1_Standard.glb', clip: 'Jog_Fwd_Loop', seconds: 0.933, loops: true },
  { name: 'sprint', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sprint_Loop', seconds: 0.667, loops: true },
  { name: 'idle', glb: 'mannequin/UAL1_Standard.glb', clip: 'Idle_Loop', seconds: 2.5, loops: true },
  { name: 'talk', glb: 'mannequin/UAL1_Standard.glb', clip: 'Idle_Talking_Loop', seconds: 2.933, loops: true },
  { name: 'sit-down', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Enter', seconds: 1.3, loops: false },
  { name: 'sit', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Idle_Loop', seconds: 1.667, loops: true },
  { name: 'stand-up', glb: 'mannequin/UAL1_Standard.glb', clip: 'Sitting_Exit', seconds: 1.033, loops: false },
  { name: 'point', glb: 'mannequin/UAL1_Standard.glb', clip: 'Interact', seconds: 2, loops: false },
  { name: 'fall', glb: 'mannequin/UAL1_Standard.glb', clip: 'Death01', seconds: 2.4, loops: false },
  { name: 'punch', glb: 'mannequin/UAL1_Standard.glb', clip: 'Punch_Cross', seconds: 1, loops: false },
  { name: 'dance', glb: 'mannequin/UAL1_Standard.glb', clip: 'Dance_Loop', seconds: 1, loops: true },
  { name: 'carry', glb: 'mannequin/UAL2_Standard.glb', clip: 'Walk_Carry_Loop', seconds: 2, loops: true },
  { name: 'fold-arms', glb: 'mannequin/UAL2_Standard.glb', clip: 'Idle_FoldArms_Loop', seconds: 2.5, loops: true },
  { name: 'phone', glb: 'mannequin/UAL2_Standard.glb', clip: 'Idle_TalkingPhone_Loop', seconds: 2.933, loops: true },
  { name: 'knocked-back', glb: 'mannequin/UAL2_Standard.glb', clip: 'Hit_Knockback', seconds: 0.833, loops: false },
];

const MANNEQUIN_FILES = [
  'UAL1_Standard.glb',
  'UAL1_License.txt',
  'UAL2_Standard.glb',
  'UAL2_License.txt',
  'Female Mannequin/Unreal-Godot/Mannequin_F.glb',
];

function filesUnder(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...filesUnder(path));
    else if (entry.isFile()) files.push(relative(MANNEQUIN_DIR, path).split('\\').join('/'));
  }
  return files;
}

describe('the vendored mannequin library', () => {
  it('ships the in-place GLBs and the female mesh with each pack licence beside it', () => {
    for (const file of MANNEQUIN_FILES) {
      expect(existsSync(join(MANNEQUIN_DIR, file)), file).toBe(true);
    }
    for (const [pack, file] of [
      ['UAL1', 'UAL1_License.txt'],
      ['UAL2', 'UAL2_License.txt'],
    ] as const) {
      const text = readFileSync(join(MANNEQUIN_DIR, file), 'utf8');
      expect(text, `${pack} licence`).toContain('CC0 1.0 Universal');
      expect(text, `${pack} licence`).toContain('Quaternius');
      expect(statSync(join(MANNEQUIN_DIR, pack === 'UAL1' ? 'UAL1_Standard.glb' : 'UAL2_Standard.glb')).size).toBeGreaterThan(1_000_000);
    }
    expect(statSync(join(MANNEQUIN_DIR, 'Female Mannequin/Unreal-Godot/Mannequin_F.glb')).size).toBeGreaterThan(1_000_000);
    expect(filesUnder(MANNEQUIN_DIR).filter((file) => /_RM\.glb$/i.test(file))).toEqual([]);
  });

  it('names both Quaternius packs, the Standard tier, CC0 and the download date in the third-party notices', () => {
    const notices = readFileSync('docs/THIRD_PARTY.md', 'utf8');
    expect(notices).toContain('https://quaternius.itch.io/universal-animation-library');
    expect(notices).toContain('https://quaternius.itch.io/universal-animation-library-2');
    expect(notices).toContain('Universal Animation Library 2');
    expect(notices).toMatch(/Standard \(free\)/);
    expect(notices).toContain('CC0 1.0 Universal');
    expect(notices).toContain('2026-12-17');
  });

  it('adds at most 20 MB of files to the npm package', () => {
    const bytes = filesUnder(MANNEQUIN_DIR).reduce((sum, file) => sum + statSync(join(MANNEQUIN_DIR, file)).size, 0);
    expect(bytes).toBeLessThanOrEqual(20 * 1024 * 1024);
  });

  it('catalogues the required moves with their GLB file, clip name, length and loop flag', () => {
    expect(MANNEQUIN_MOVES.length).toBeGreaterThanOrEqual(REQUIRED_MOVES.length);
    expect(new Set(MANNEQUIN_MOVES.map((move) => move.name)).size).toBe(MANNEQUIN_MOVES.length);
    for (const required of REQUIRED_MOVES) {
      expect(mannequinMove(required.name), required.name).toEqual(required);
      expect(MANNEQUIN_MOVES.find((move) => move.name === required.name), required.name).toEqual(required);
    }
    expect(mannequinMove('moonwalk')).toBeUndefined();
  });

  it('exports the catalog to browser code and to core', () => {
    expect(MANNEQUIN_MOVES.length).toBeGreaterThanOrEqual(REQUIRED_MOVES.length);
    expect(browser.MANNEQUIN_MOVES).toBe(MANNEQUIN_MOVES);
    expect(browser.mannequinMove).toBe(mannequinMove);
  });
});

describe('the mannequin move clips', () => {
  const loading = new Map<string, Promise<Map<string, { duration: number }>>>();

  function clips(file: string): Promise<Map<string, { duration: number }>> {
    let pending = loading.get(file);
    if (!pending) {
      const glb = join(process.cwd(), 'packages/remotion/public', file);
      const buffer = readFileSync(glb);
      const array = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
      pending = new Promise((resolve, reject) => {
        new GLTFLoader().parse(
          array,
          '',
          (gltf) => resolve(new Map(gltf.animations.map((clip) => [clip.name, { duration: clip.duration }]))),
          reject,
        );
      });
      loading.set(file, pending);
    }
    return pending;
  }

  it('has every catalog clip in its GLB with a length within one frame', async () => {
    for (const move of MANNEQUIN_MOVES) {
      const loaded = await clips(move.glb);
      const clip = loaded.get(move.clip);
      expect(clip, `${move.name}: no clip ${move.clip} in ${move.glb}`).toBeDefined();
      const frames = Math.abs(clip!.duration - move.seconds) * 24;
      expect(
        frames,
        `${move.name}: ${move.clip} is ${clip!.duration.toFixed(4)} s in ${move.glb}, catalog says ${move.seconds} s`,
      ).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('marks looping clips as looping', async () => {
    for (const move of MANNEQUIN_MOVES) {
      const loaded = await clips(move.glb);
      const loopName = /_Loop$/i.test(move.clip);
      expect(move.loops, `${move.name} (${move.clip})`).toBe(loopName);
      expect(loaded.has(move.clip), `${move.name}: ${move.clip}`).toBe(true);
    }
  });
});
