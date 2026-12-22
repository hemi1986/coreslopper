/**
 * A world direction (ADR 0075 decision 3, ST-259): `assets/worlds/<shot>.yaml`, what Meridian takes for one take of
 * one world shot. This module checks its keys and its times only – the values are Meridian's to check (`world render
 * --plan`) – and resolves every anchor to a frame of the shot, with the code every anchor uses (`resolveAnchor`) at
 * the master's frame rate. It never looks at the file system.
 */
import { AnchorSchema } from './anchor-schema.js';
import { ValidationError, formatZodError } from './errors.js';
import { resolveAnchor, type SoundCues } from './timing.js';
import type { Timing } from './schema.js';

/** The keys of a world direction: a take of Meridian 0.6.0 (`schema stage`); `target` is required. */
export const WORLD_DIRECTION_KEYS = [
  'target',
  'note',
  'mode',
  'include',
  'must_see',
  'left_of',
  'front_deg',
  'safe_margin',
  'min_transmission',
  'fill',
  'yaw',
  'pitch',
  'sweep',
  'roll',
  'fov',
  'travel',
  'arc',
  'pitch_arc',
  'radius',
  'bias',
  'iris_mm',
  'focus',
  'window',
  'lock_eye_at',
  'portrait',
  'reflector',
  'refs',
  'actions',
  'effects',
  'switches',
] as const;

/** What the storyboard owns: a world direction never sets it. */
export const WORLD_DIRECTION_OWNED_KEYS = ['shot', 'world', 'frames', 'label', 'layer'] as const;

/** Where a shot's world direction lies, relative to the project. */
export const worldDirectionPath = (shot: string): string => `assets/worlds/${shot}.yaml`;

/** The part of a resolved storyboard shot a world direction is checked against. */
export interface WorldDirectionShot {
  source: string;
  /** The shot's first frame in the film. */
  startFrame: number;
  /** The shot's frames. */
  durationInFrames: number;
}

/** An action or an effect with its times as frames of the shot. */
export interface WorldDirectionAction {
  start: number;
  end: number;
}
export interface WorldDirectionEffect {
  start?: number;
  stop?: number;
}

/** A light switch of the shot (Meridian 0.6.0): a circuit of the set world takes a level at a frame. */
export interface WorldDirectionSwitch {
  frame: number;
}

export interface WorldDirectionCheck {
  /** One line per problem; empty when the world direction is accepted. */
  problems: string[];
  /** Every action's times in frames of the shot (an action's start is 0 when missing); a time that is refused is left out. */
  actions: Partial<WorldDirectionAction>[];
  /** Every effect's times in frames of the shot. */
  effects: WorldDirectionEffect[];
  /** Every switch's time as a frame of the shot; a time that is refused is left out. */
  switches: Partial<WorldDirectionSwitch>[];
}

export interface WorldDirectionInput {
  /** The id of the shot the file is named after. */
  shotId: string;
  /** The shot in the validated storyboard; none when the storyboard has no such shot. */
  shot: WorldDirectionShot | undefined;
  /** The parsed file. */
  data: unknown;
  timing: Timing;
  /** The master's frame rate. */
  fps: number;
  cues?: SoundCues | undefined;
}

const isMapping = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What is wrong with a world direction: the file against the storyboard's shot, the keys, and every time of an action,
 * an effect and a switch. Problems about the file's keys name the file, the others the shot.
 */
export function checkWorldDirection(input: WorldDirectionInput): WorldDirectionCheck {
  const { shotId, shot, data, timing, fps, cues } = input;
  const file = worldDirectionPath(shotId);
  const result: WorldDirectionCheck = { problems: [], actions: [], effects: [], switches: [] };
  if (!shot) {
    result.problems.push(`${file}: ${shotId} is not in the storyboard`);
    return result;
  }
  if (shot.source !== 'world') {
    result.problems.push(`${file}: ${shotId} is not a world shot`);
    return result;
  }
  if (!isMapping(data)) {
    result.problems.push(`${file}: a world direction is a mapping with at least a target`);
    return result;
  }

  const allowed: readonly string[] = WORLD_DIRECTION_KEYS;
  const owned: readonly string[] = WORLD_DIRECTION_OWNED_KEYS;
  for (const key of Object.keys(data)) {
    if (owned.includes(key)) result.problems.push(`${file}: ${key} comes from the storyboard`);
    else if (!allowed.includes(key)) {
      result.problems.push(`${file}: unknown key "${key}" (a world direction has ${WORLD_DIRECTION_KEYS.join(', ')})`);
    }
  }
  const target = data.target;
  if (target === undefined || target === null || (typeof target === 'string' && target.trim() === '')) {
    result.problems.push(`${file}: a world direction needs a target`);
  }

  /** A time as a frame of the shot; a problem is reported and `undefined` returned. */
  const frameOf = (value: unknown, where: string): number | undefined => {
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) return value;
    if (isMapping(value)) {
      const anchor = AnchorSchema.safeParse(value);
      if (!anchor.success) {
        result.problems.push(`${shotId}: ${where} is not an anchor (${formatZodError(anchor.error).join('; ')})`);
        return undefined;
      }
      try {
        return Math.round(resolveAnchor(anchor.data, timing, cues) * fps) - shot.startFrame;
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error;
        result.problems.push(`${shotId}: ${where}: ${error.message}`);
        return undefined;
      }
    }
    result.problems.push(`${shotId}: ${where} is neither a frame of the shot (an integer from 0) nor an anchor`);
    return undefined;
  };

  const frames = shot.durationInFrames;
  const outside = (frame: number, last: number) => frame < 0 || frame > last;
  /** The entries of `actions`, `effects` or `switches`; a key that is not a list of mappings is one problem. */
  const entries = (key: 'actions' | 'effects' | 'switches', singular: string): Record<string, unknown>[] => {
    const value = data[key];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value)) {
      result.problems.push(`${file}: ${key} is a list`);
      return [];
    }
    return value.map((entry, index) => {
      if (isMapping(entry)) return entry;
      result.problems.push(`${shotId}: ${singular} ${index + 1} is a mapping`);
      return {};
    });
  };

  for (const [index, action] of entries('actions', 'action').entries()) {
    const name = `action ${index + 1}`;
    const start = action.start === undefined ? 0 : frameOf(action.start, `${name} start`);
    const end = action.end === undefined ? undefined : frameOf(action.end, `${name} end`);
    if (action.end === undefined) result.problems.push(`${shotId}: ${name} needs an end`);
    const times: Partial<WorldDirectionAction> = {};
    if (start !== undefined) {
      times.start = start;
      if (outside(start, frames - 1)) {
        result.problems.push(`${shotId}: ${name} starts at frame ${start}, outside the shot's ${frames} frames`);
      }
    }
    if (end !== undefined) {
      times.end = end;
      if (outside(end, frames - 1)) {
        result.problems.push(`${shotId}: ${name} ends at frame ${end}, outside the shot's ${frames} frames`);
      }
    }
    if (start !== undefined && end !== undefined && !outside(start, frames - 1) && !outside(end, frames - 1) && start >= end) {
      result.problems.push(`${shotId}: ${name} starts at frame ${start}, not before it ends at frame ${end}`);
    }
    result.actions.push(times);
  }

  for (const [index, effect] of entries('effects', 'effect').entries()) {
    const name = `effect ${index + 1}`;
    const stop = effect.stop === undefined ? undefined : frameOf(effect.stop, `${name} stop`);
    // An effect's start is 0 when missing, as an action's is, so a stop is always ordered after a start; an effect with
    // neither time is Meridian's to read.
    const start =
      effect.start === undefined ? (effect.stop === undefined ? undefined : 0) : frameOf(effect.start, `${name} start`);
    const times: WorldDirectionEffect = {};
    if (start !== undefined) {
      times.start = start;
      if (outside(start, frames - 1)) {
        result.problems.push(`${shotId}: ${name} starts at frame ${start}, outside the shot's ${frames} frames`);
      }
    }
    if (stop !== undefined) {
      times.stop = stop;
      if (outside(stop, frames)) {
        result.problems.push(`${shotId}: ${name} stops at frame ${stop}, outside the shot's ${frames} frames`);
      }
    }
    if (start !== undefined && stop !== undefined && !outside(start, frames - 1) && !outside(stop, frames) && start >= stop) {
      result.problems.push(`${shotId}: ${name} starts at frame ${start}, not before it stops at frame ${stop}`);
    }
    result.effects.push(times);
  }

  for (const [index, entry] of entries('switches', 'switch').entries()) {
    const name = `switch ${index + 1}`;
    if (entry.frame === undefined) result.problems.push(`${shotId}: ${name} needs a frame`);
    const frame = entry.frame === undefined ? undefined : frameOf(entry.frame, `${name} frame`);
    if (frame !== undefined && outside(frame, frames - 1)) {
      result.problems.push(`${shotId}: ${name} is at frame ${frame}, outside the shot's ${frames} frames`);
    }
    result.switches.push(frame === undefined ? {} : { frame });
  }
  return result;
}
