import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BlockoutSchema } from '@coreslopper/core';

const fixture = {
  seconds: 4,
  mannequins: [
    {
      character: 'mara',
      body: 'female',
      moves: [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 2 },
      ],
      path: [
        { at: 0, x: -2, z: 1 },
        { at: 2, x: 0, z: 1 },
      ],
      facing: 90,
    },
    { extra: true, moves: [{ move: 'walk', at: 0 }], path: [{ at: 0, x: 2, z: -1 }] },
  ],
  props: [
    { kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1], rotation: [0, 45, 0] },
    { kind: 'cylinder', position: [1, 0.6, 0], size: [0.4, 1.2, 0.4] },
    { kind: 'sphere', position: [2, 0.5, 0], size: [1, 1, 1] },
    { kind: 'plane', position: [0, 0, -3], size: [5, 3, 0], rotation: [-90, 0, 0] },
    { kind: 'stairs', position: [-2, 0.5, 0], size: [1, 1, 2] },
  ],
  camera: [
    { at: 0, position: [0, 1.5, 6], target: [0, 1, 0], focalLength: 35 },
    { at: 4, position: [0, 1.2, 4], target: [0, 1, 0], focalLength: 50 },
  ],
  control: { type: 'pose', strength: 1.2 },
};

describe('the blockout schema', () => {
  it('parses mannequins, props, camera keys, control and seconds', () => {
    const parsed = BlockoutSchema.parse(fixture);

    expect(parsed.seconds).toBe(4);
    expect(parsed.mannequins).toHaveLength(2);
    expect(parsed.mannequins[0]).toMatchObject({
      character: 'mara',
      body: 'female',
      moves: [
        { move: 'walk', at: 0 },
        { move: 'idle', at: 2 },
      ],
      path: [
        { at: 0, x: -2, z: 1 },
        { at: 2, x: 0, z: 1 },
      ],
      facing: 90,
    });
    expect(parsed.mannequins[1]).toMatchObject({ extra: true });
    expect(parsed.props.map((prop) => prop.kind)).toEqual(['box', 'cylinder', 'sphere', 'plane', 'stairs']);
    expect(parsed.camera).toHaveLength(2);
    expect(parsed.camera[1]?.focalLength).toBe(50);
    expect(parsed.control).toEqual({ type: 'pose', strength: 1.2 });
  });

  it('defaults to the Mannequin mesh, an idle move at the origin, no rotation and strength 1', () => {
    const parsed = BlockoutSchema.parse({
      seconds: 1,
      mannequins: [{ extra: true }],
      props: [{ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1] }],
      camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 35 }],
      control: { type: 'depth' },
    });

    expect(parsed.mannequins[0]).toMatchObject({
      body: 'male',
      moves: [{ move: 'idle', at: 0 }],
      path: [{ at: 0, x: 0, z: 0 }],
      facing: 0,
    });
    expect(parsed.props[0]?.rotation).toEqual([0, 0, 0]);
    expect(parsed.control).toEqual({ type: 'depth', strength: 1 });
  });

  it('accepts a blockout without mannequins or props and defaults control to depth strength 1', () => {
    const parsed = BlockoutSchema.parse({
      seconds: 2,
      camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 24 }],
      control: { type: 'depth', strength: 0 },
    });
    expect(parsed.mannequins).toEqual([]);
    expect(parsed.props).toEqual([]);
    expect(parsed.control).toEqual({ type: 'depth', strength: 0 });

    const implicit = BlockoutSchema.parse({
      seconds: 2,
      camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 24 }],
    });
    expect(implicit.control).toEqual({ type: 'depth', strength: 1 });
  });

  it('refuses a mannequin that is both a character and an extra, or neither', () => {
    const base = {
      seconds: 1,
      camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 35 }],
      control: { type: 'depth', strength: 1 },
    };
    expect(() =>
      BlockoutSchema.parse({ ...base, mannequins: [{ character: 'mara', extra: true }] }),
    ).toThrow(/names a character or is extra/);
    expect(() => BlockoutSchema.parse({ ...base, mannequins: [{}] })).toThrow(/names a character or is extra/);
  });

  it('refuses an unknown prop kind or control type', () => {
    const base = {
      seconds: 1,
      mannequins: [],
      camera: [{ at: 0, position: [0, 1, 4], target: [0, 1, 0], focalLength: 35 }],
    };
    expect(() =>
      BlockoutSchema.parse({ ...base, props: [{ kind: 'cone', position: [0, 0, 0], size: [1, 1, 1] }], control: { type: 'depth', strength: 1 } }),
    ).toThrow();
    expect(() => BlockoutSchema.parse({ ...base, control: { type: 'both', strength: 1 } })).toThrow();
  });

  it('matches the generated JSON Schema file', () => {
    const generated = JSON.parse(readFileSync(join(process.cwd(), 'schema/blockout.schema.json'), 'utf8'));
    expect(generated).toEqual(
      z.toJSONSchema(BlockoutSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }),
    );
  });
});
