/**
 * ST-224: the invariants of AGG-Blockout checked by `blockout <project> <shot>` and the workspace hook: limits,
 * overlaps, keys inside the length and control strength.
 */
import { describe, expect, it } from 'vitest';
import {
  BlockoutSchema,
  blockoutFramesForShot,
  blockoutProblems,
  blockoutSize,
  type Blockout,
} from '@coreslopper/core';
import { blockoutCompositionMetadata } from '../packages/remotion/src/lib/blockout.ts';
import { BLOCKOUT } from './helpers/blockout-project.ts';

function blockout(mutator: (value: Record<string, any>) => void = () => undefined): Blockout {
  const value = JSON.parse(JSON.stringify(BLOCKOUT)) as Record<string, any>;
  mutator(value);
  return BlockoutSchema.parse(value);
}

function problems(value: Blockout, charactersOnScreen: readonly string[] = ['mara', 'teo'], lengthSeconds = 73 / 24): string[] {
  return blockoutProblems({ shotId: 'shot-004', charactersOnScreen, blockout: value, lengthSeconds });
}

const extra = (id: string) => ({ extra: true as const, moves: [{ move: 'idle', at: 0 }], path: [{ at: 0, x: 0, z: 0 }] });

describe('the blockout render size and length', () => {
  it('renders at the first format aspect near 0.4 MP, both sides multiples of 32', () => {
    expect(blockoutSize({ width: 1920, height: 1080 })).toEqual({ width: 864, height: 480 });
    expect(blockoutSize({ width: 1080, height: 1920 })).toEqual({ width: 480, height: 864 });
    expect(blockoutSize({ width: 1080, height: 1080 })).toEqual({ width: 640, height: 640 });
    for (const format of [
      { width: 1920, height: 1080 },
      { width: 1080, height: 1920 },
      { width: 1080, height: 1080 },
      { width: 1080, height: 1350 },
    ]) {
      const size = blockoutSize(format);
      expect(size.width % 32, `${format.width}x${format.height} width`).toBe(0);
      expect(size.height % 32, `${format.width}x${format.height} height`).toBe(0);
      const aspect = format.width / format.height;
      expect(Math.abs(size.width / size.height - aspect) / aspect).toBeLessThan(0.05);
      expect(Math.abs(size.width * size.height - 400_000) / 400_000).toBeLessThan(0.15);
    }
  });

  it('rounds the shot length up to 17n+5 frames at 24 fps', () => {
    expect(blockoutFramesForShot(3)).toBe(73);
    expect(blockoutFramesForShot(5)).toBe(124);
    expect(blockoutFramesForShot(124 / 24)).toBe(124);
    expect(blockoutFramesForShot(0.01)).toBe(5);
    expect(blockoutFramesForShot(56.5 / 24)).toBe(56);
    for (const seconds of [0.01, 1, 3, 5, 10]) expect(blockoutFramesForShot(seconds) % 17).toBe(5);
  });

  it('lets the command frame size and length override the Blockout composition metadata', () => {
    const value = BlockoutSchema.parse(BLOCKOUT);
    expect(blockoutCompositionMetadata({ blockout: value, width: 864, height: 480, durationInFrames: 73 })).toEqual({
      durationInFrames: 73,
      fps: 24,
      width: 864,
      height: 480,
    });
    // Without the command's overrides the composition keeps the blockout file's own length, which states the
    // rendered frame count (3.0417 s = 73 frames, ST-231).
    expect(blockoutCompositionMetadata({ blockout: value })).toEqual({
      durationInFrames: 73,
      fps: 24,
      width: 864,
      height: 480,
    });
  });
});

describe('the blockout invariants', () => {
  it('refuses a named mannequin whose character is not on screen', () => {
    const value = blockout((raw) => {
      raw.mannequins.push({
        character: 'ana',
        moves: [{ move: 'idle', at: 0 }],
        path: [{ at: 0, x: 0, z: 0 }],
      });
    });
    expect(problems(value)).toEqual(['shot-004: the mannequin ana is not a character on screen in the shot']);
  });

  it('refuses more than 3 named mannequins and more than 6 in all', () => {
    const named = blockout((raw) => {
      raw.mannequins = ['mara', 'teo', 'ana', 'bo'].map((character) => ({
        character,
        moves: [{ move: 'idle', at: 0 }],
        path: [{ at: 0, x: 0, z: 0 }],
      }));
    });
    expect(problems(named, ['mara', 'teo', 'ana', 'bo'])).toEqual([
      'shot-004: a blockout has at most 3 named mannequins, this one has 4',
    ]);

    const many = blockout((raw) => {
      raw.mannequins = Array.from({ length: 7 }, (_, index) => ({
        ...extra(`extra-${index}`),
        character: index === 0 ? 'mara' : undefined,
        extra: index === 0 ? undefined : true,
      }));
      for (const mannequin of raw.mannequins) if (!mannequin.character) mannequin.extra = true;
    });
    expect(problems(many, ['mara'])).toEqual(['shot-004: a blockout has at most 6 mannequins, this one has 7']);
  });

  it('refuses more than 20 props', () => {
    const value = blockout((raw) => {
      raw.props = Array.from({ length: 21 }, () => ({ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1] }));
    });
    expect(problems(value)).toEqual(['shot-004: a blockout has at most 20 props, this one has 21']);
  });

  it('refuses moves of one mannequin that overlap in time', () => {
    const value = blockout((raw) => {
      raw.mannequins[0].moves = [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 1 },
      ];
    });
    const found = problems(value);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^shot-004: the moves walk at 0 s and idle at 1 s of mannequin mara overlap/);
    expect(problems(blockout((raw) => {
      raw.mannequins[0].moves = [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 2 },
      ];
    }))).toEqual([]);
  });

  it('refuses a move, path point or camera key outside the blockout length', () => {
    const value = blockout((raw) => {
      raw.mannequins[0].moves = [{ move: 'walk', at: 4 }];
      raw.mannequins[0].path = [{ at: -1, x: 0, z: 0 }];
      raw.camera[1].at = 4;
    });
    const found = problems(value);
    expect(found).toHaveLength(3);
    expect(found[0]).toMatch(/^shot-004: the move walk at 4 s of mannequin mara is outside the blockout length 3\.04 s/);
    expect(found[1]).toMatch(/^shot-004: the path point at -1 s of mannequin mara is outside the blockout length 3\.04 s/);
    expect(found[2]).toMatch(/^shot-004: the camera key at 4 s is outside the blockout length 3\.04 s/);
    expect(problems(blockout((raw) => {
      raw.camera[1].at = 73 / 24;
    }))).toEqual([]);
  });

  it('refuses a control strength outside 0 to 1.5, and accepts both ends', () => {
    const low = blockout((raw) => {
      raw.control.strength = -0.1;
    });
    expect(problems(low)).toEqual(['shot-004: the control strength -0.1 is outside 0 to 1.5']);
    const high = blockout((raw) => {
      raw.control.strength = 1.6;
    });
    expect(problems(high)).toEqual(['shot-004: the control strength 1.6 is outside 0 to 1.5']);
    for (const strength of [0, 1.5]) {
      expect(problems(blockout((raw) => {
        raw.control.strength = strength;
      }))).toEqual([]);
    }
  });

  it('names every broken rule at once', () => {
    const value = blockout((raw) => {
      raw.mannequins = [
        {
          character: 'mara',
          moves: [
            { move: 'walk', at: 0 },
            { move: 'idle', at: 1 },
            { move: 'moonwalk', at: 0 },
          ],
          path: [{ at: 0, x: 0, z: 0 }],
        },
      ];
      raw.props = Array.from({ length: 21 }, () => ({ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1] }));
      raw.control.strength = 1.6;
    });
    const found = problems(value).join('\n');
    expect(found).toContain('shot-004: the character teo is on screen but has no mannequin');
    expect(found).toContain('shot-004: a blockout has at most 20 props, this one has 21');
    expect(found).toContain('shot-004: unknown mannequin move moonwalk');
    expect(found).toContain('overlap');
    expect(found).toContain('shot-004: the control strength 1.6 is outside 0 to 1.5');
  });
});
