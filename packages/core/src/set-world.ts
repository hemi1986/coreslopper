/**
 * The set bible's two Meridian fields (ADR 0075 decision 4, ST-253): a set's `world`, the venue file of its set world,
 * and a plate's `view`, the held camera its plate is rendered with. This module checks the keys and the path only –
 * Meridian checks the values when the plates are planned – and it never looks at the file system: whether the venue
 * file exists is `world plates`' to say.
 */

/** The keys of a held camera a plate view may carry (`docs/research/meridian-studio.md`); `target` is required. */
export const PLATE_VIEW_KEYS = [
  'target',
  'include',
  'must_see',
  'left_of',
  'front_deg',
  'safe_margin',
  'min_transmission',
  'fill',
  'yaw',
  'pitch',
  'roll',
  'fov',
  'radius',
  'bias',
  'iris_mm',
  'refs',
] as const;

/** Keys that make a camera move: a plate view is one fixed camera. */
const CAMERA_MOVE_KEYS = ['mode', 'sweep', 'travel', 'arc'] as const;
/** Keys of what happens in the world: a plate is an empty frame. */
const WORLD_EVENT_KEYS = ['actions', 'effects'] as const;
/** Keys coreslopper sets itself when it writes Meridian's stage input. */
const OWNED_KEYS = ['shot', 'world', 'frames', 'note', 'label', 'layer'] as const;

/** A set id Meridian takes as a name (`docs/research/meridian-studio.md` F5). */
const MERIDIAN_NAME = /^[a-z][a-z0-9_-]{0,47}$/;
/** Names Meridian refuses for a set whatever their shape: the reserved device names (`docs/research/meridian-studio.md` F5). */
const RESERVED_DEVICE_NAME = /^(con|nul|aux|prn|com[0-9]|lpt[0-9])$/;
const VENUE_FILE = /^[^/\\\u0000-\u001f]+\.ya?ml$/;

/** One problem with where it is: a path inside the set. */
export interface SetWorldProblem {
  path: (string | number)[];
  message: string;
}

/** The set a check reads: its id, its `world`, and its plates' ids and views. */
export interface SetWorldInput {
  id: string;
  world?: string | undefined;
  plates: { id: string; view?: Record<string, unknown> | undefined }[];
}

/** Whether a set's `world` is a YAML file directly in its own `sets/<set>/world/`. */
export function isSetWorldPath(setId: string, world: string): boolean {
  const prefix = `sets/${setId}/world/`;
  return world.startsWith(prefix) && VENUE_FILE.test(world.slice(prefix.length));
}

/**
 * Whether an id is one Meridian takes as a name: a lowercase letter, then at most 47 lowercase letters, digits, `-` or
 * `_`, and not a reserved device name (`con`, `nul`, `aux`, `prn`, `com0`-`com9`, `lpt0`-`lpt9`).
 */
export function isMeridianName(id: string): boolean {
  return MERIDIAN_NAME.test(id) && !RESERVED_DEVICE_NAME.test(id);
}

/** What is wrong with one plate view's keys; one line per problem. */
export function plateViewProblems(view: Record<string, unknown>): string[] {
  const problems: string[] = [];
  const allowed: readonly string[] = PLATE_VIEW_KEYS;
  for (const key of Object.keys(view)) {
    if ((CAMERA_MOVE_KEYS as readonly string[]).includes(key) || (WORLD_EVENT_KEYS as readonly string[]).includes(key)) {
      problems.push(`a plate view is a held camera and has no ${key}`);
    } else if ((OWNED_KEYS as readonly string[]).includes(key)) {
      problems.push(`a plate view has no ${key}: coreslopper sets it`);
    } else if (!allowed.includes(key)) {
      problems.push(`a plate view has no key "${key}" (it has ${allowed.join(', ')})`);
    }
  }
  const target = view.target;
  if (target === undefined || target === null || (typeof target === 'string' && target.trim() === '')) {
    problems.push('a plate view needs a target');
  }
  return problems;
}

/** Every problem of one set's `world` and its plates' `view`s; empty when the set is fine. */
export function setWorldProblems(set: SetWorldInput): SetWorldProblem[] {
  const problems: SetWorldProblem[] = [];
  if (set.world !== undefined) {
    if (!isSetWorldPath(set.id, set.world)) {
      problems.push({ path: ['world'], message: `set ${set.id}: world is a YAML file in sets/${set.id}/world/` });
    }
    if (!isMeridianName(set.id)) {
      problems.push({
        path: ['id'],
        message: `set ${set.id}: a set with a set world has an id of a lowercase letter, then at most 47 lowercase letters, digits, - or _, and not a device name such as con or com1`,
      });
    }
  }
  for (const [index, plate] of set.plates.entries()) {
    if (plate.view === undefined) continue;
    const where = `set ${set.id}, plate ${plate.id}`;
    if (set.world === undefined) {
      problems.push({ path: ['plates', index, 'view'], message: `${where}: a plate view needs a set world` });
      continue;
    }
    for (const message of plateViewProblems(plate.view)) {
      problems.push({ path: ['plates', index, 'view'], message: `${where}: ${message}` });
    }
  }
  return problems;
}
