// ST-253: a set names its set world and a plate its plate view – the set bible checks the path and the keys.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SetBibleSchema, ValidationError } from '../packages/core/src/index.ts';
import { isMeridianName, isSetWorldPath, plateViewProblems } from '../packages/core/src/set-world.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

interface PlateInput {
  id: string;
  angle: string;
  view?: unknown;
}

function setBible(set: { id?: string; world?: string; plates?: PlateInput[] }): unknown {
  return {
    version: 1,
    sets: [
      {
        id: set.id ?? 'hangar',
        name: 'Hangar',
        description: 'A hangar with a door.',
        prompt: 'hangar, door',
        ...(set.world === undefined ? {} : { world: set.world }),
        plates: set.plates ?? [],
      },
    ],
  };
}

/** The set bible written as sets.yaml of a series canon and checked as the artifacts hook checks it. */
async function check(bible: unknown): Promise<string | undefined> {
  const root = mkdtempSync(join(tmpdir(), 'set-world-'));
  roots.push(root);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'series.yaml'), 'version: 1\n');
  const file = join(root, 'sets.yaml');
  writeFileSync(file, JSON.stringify(bible));
  return validateChangedFile(file);
}

async function refusal(bible: unknown): Promise<string> {
  const error = await check(bible).then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).details.join('\n');
}

const WORLD = 'sets/hangar/world/venue.yaml';
const plate = (view: unknown): PlateInput => ({ id: 'door-wide', angle: 'door, wide', view });

describe('set world and plate view in the set bible', () => {
  it('ST-253: A set with a set world and a plate view is accepted', async () => {
    const bible = setBible({ world: WORLD, plates: [plate({ target: 'door', yaw: 20 })] });
    expect(SetBibleSchema.parse(bible).sets[0]?.plates[0]?.view).toEqual({ target: 'door', yaw: 20 });
    expect(await check(bible)).toBe('sets');
  });

  it("ST-253: A world outside the set's world folder is refused", async () => {
    const details = await refusal(setBible({ world: 'sets/bridge/world/venue.yaml' }));
    expect(details).toContain('set hangar: world is a YAML file in sets/hangar/world/');
  });

  it('ST-253: A plate view without a set world is refused', async () => {
    const details = await refusal(setBible({ plates: [plate({ target: 'door' })] }));
    expect(details).toContain('set hangar, plate door-wide: a plate view needs a set world');
  });

  it('ST-253: A plate view with a camera move is refused', async () => {
    const details = await refusal(setBible({ world: WORLD, plates: [plate({ target: 'door', mode: 'orbit' })] }));
    expect(details).toContain('set hangar, plate door-wide: a plate view is a held camera and has no mode');
  });
});

describe('the set world path', () => {
  it('is a YAML file directly in the set\'s world folder', () => {
    expect(isSetWorldPath('hangar', 'sets/hangar/world/venue.yaml')).toBe(true);
    expect(isSetWorldPath('hangar', 'sets/hangar/world/venue.yml')).toBe(true);
    for (const world of [
      'sets/hangar/world/venue.json',
      'sets/hangar/world/sub/venue.yaml',
      'sets/hangar/world/../venue.yaml',
      'sets/hangar/world/.yaml',
      'sets/hangar/world/',
      'sets/hangar/plates/venue.yaml',
      'sets/hangar-2/world/venue.yaml',
      '/sets/hangar/world/venue.yaml',
      'sets\\hangar\\world\\venue.yaml',
    ]) {
      expect(isSetWorldPath('hangar', world), world).toBe(false);
    }
  });

  it('is refused in the file check when it leaves the folder', async () => {
    for (const world of ['sets/hangar/world/../../bridge/world/venue.yaml', 'sets/hangar/world/a/venue.yaml', 'venue.yaml']) {
      expect(await refusal(setBible({ world })), world).toContain('world is a YAML file in sets/hangar/world/');
    }
  });

  it('is not looked for on disk by the file check', async () => {
    expect(await check(setBible({ world: WORLD }))).toBe('sets');
  });
});

describe('the id of a set with a set world', () => {
  it('is a name Meridian takes', () => {
    expect(isMeridianName('hangar')).toBe(true);
    expect(isMeridianName('a' + 'b'.repeat(47))).toBe(true);
    for (const id of ['a' + 'b'.repeat(48), '1hangar', '_hangar', 'Hangar', 'han gar']) expect(isMeridianName(id), id).toBe(false);
  });

  it('is not a reserved device name', async () => {
    for (const id of ['con', 'nul', 'aux', 'prn', 'com0', 'com1', 'com9', 'lpt0', 'lpt9']) expect(isMeridianName(id), id).toBe(false);
    for (const id of ['com10', 'console', 'aux1', 'lpt', 'com']) expect(isMeridianName(id), id).toBe(true);
    const details = await refusal(setBible({ id: 'aux', world: 'sets/aux/world/venue.yaml' }));
    expect(details).toContain('set aux: a set with a set world has an id of');
    expect(details).toContain('not a device name such as con or com1');
    expect(await check(setBible({ id: 'aux' }))).toBe('sets');
  });

  it('is refused with that rule when the set names a world', async () => {
    const id = '2nd-hangar';
    const details = await refusal(setBible({ id, world: `sets/${id}/world/venue.yaml` }));
    expect(details).toContain(`set ${id}: a set with a set world has an id of a lowercase letter, then at most 47 lowercase letters, digits, - or _, and not a device name such as con or com1`);
  });

  it('is not restricted for a set without a world', async () => {
    expect(await check(setBible({ id: '2nd-hangar' }))).toBe('sets');
  });
});

describe('the keys of a plate view', () => {
  it('accepts every key of a held camera', () => {
    const view = Object.fromEntries(
      ['target', 'include', 'must_see', 'left_of', 'front_deg', 'safe_margin', 'min_transmission', 'fill', 'yaw', 'pitch', 'roll', 'fov', 'radius', 'bias', 'iris_mm', 'focus', 'portrait', 'refs'].map((key) => [key, 1]),
    );
    expect(plateViewProblems(view)).toEqual([]);
  });

  it('refuses a move, actions, effects and what coreslopper sets', () => {
    for (const key of ['mode', 'sweep', 'travel', 'arc', 'pitch_arc', 'window', 'lock_eye_at', 'actions', 'effects', 'switches']) {
      expect(plateViewProblems({ target: 'door', [key]: 1 }), key).toEqual([`a plate view is a held camera and has no ${key}`]);
    }
    for (const key of ['shot', 'world', 'frames', 'note', 'label', 'layer']) {
      expect(plateViewProblems({ target: 'door', [key]: 1 }), key).toEqual([`a plate view has no ${key}: coreslopper sets it`]);
    }
  });

  it('refuses an unknown key and a view without a target', () => {
    expect(plateViewProblems({ target: 'door', zoom: 2 })).toHaveLength(1);
    expect(plateViewProblems({ yaw: 20 })).toEqual(['a plate view needs a target']);
    expect(plateViewProblems({ target: null })).toEqual(['a plate view needs a target']);
    expect(plateViewProblems({ target: ' ' })).toEqual(['a plate view needs a target']);
    expect(plateViewProblems({})).toEqual(['a plate view needs a target']);
  });

  it('is a mapping', () => {
    for (const view of ['door', ['door'], 3, null]) {
      expect(() => SetBibleSchema.parse(setBible({ world: WORLD, plates: [plate(view)] })), String(view)).toThrow();
    }
  });

  it('is not required on a plate and sets without a world stay as they were', () => {
    const bible = setBible({ plates: [{ id: 'door-wide', angle: 'door, wide' }] });
    expect(SetBibleSchema.parse(bible).sets[0]?.world).toBeUndefined();
  });
});
