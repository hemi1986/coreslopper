/**
 * The world render of a production (ADR 0075 decisions 3, 5 and 6, ST-260): what `world render` hands Meridian for one
 * world shot, the record of what it rendered, the hash that says whether that is still current and the state a world
 * render is in (ST-261). This module only shapes and checks data – it never looks at the file system and never starts Meridian.
 */
import { z } from 'zod';
import { AnchorSchema } from './anchor-schema.js';
import { canonicalJson, sha256 } from './hash.js';
import type { Timing } from './schema.js';
import { WorldPlateCreditSchema } from './set-world.js';
import { resolveAnchor } from './timing.js';
import type { WorldDirectionEffect, WorldDirectionSwitch } from './world-direction.js';

/** Where a production's world render lies, relative to the project. */
export const WORLD_RENDER_FOLDER = 'assets/worlds';
/** The record of what the last run rendered (AGG-WorldRender). */
export const worldRenderRecordPath = `${WORLD_RENDER_FOLDER}/render.json`;
/** Meridian's stage record of the last run, kept as Meridian wrote it: the world state a later episode continues from. */
export const worldStageRecordPath = `${WORLD_RENDER_FOLDER}/stage.json`;
/** The plan viewer Meridian wrote for the last run it staged, relative to the project. */
export const WORLD_PLAN_VIEWER = 'review/worlds/shots.html';

/** The two orientations Meridian renders (`docs/research/meridian-studio.md` F5, F12). */
export const WORLD_CLIP_ORIENTATIONS = ['16x9', '9x16'] as const;
export type WorldClipOrientation = (typeof WORLD_CLIP_ORIENTATIONS)[number];

/** Where a world shot's clip of one orientation lies, relative to the project. */
export const worldClipPath = (shot: string, orientation: WorldClipOrientation): string =>
  `${WORLD_RENDER_FOLDER}/${shot}.${orientation}.mp4`;

/** The most characters of a take's `note` (`docs/research/meridian-studio.md` F5). */
export const WORLD_NOTE_MAX = 600;

/** The shot name Meridian gets for the world shot at this position (from 0) of the storyboard: `s001`, `s002`, … */
export const meridianShotName = (index: number): string => `s${String(index + 1).padStart(3, '0')}`;

/** The shot a Meridian name stands for: the id at that position of `shots`, or undefined when the name is no `sNNN` of them. */
export function storyboardShotOf(name: string, shots: readonly string[]): string | undefined {
  const match = /^s(\d{3,})$/.exec(name);
  return match ? shots[Number(match[1]) - 1] : undefined;
}

/** What a project's formats say about the clips: the 16:9 clip when one is not taller than wide, the 9:16 clip when one is. */
export function worldClipOrientations(formats: readonly { width: number; height: number }[]): WorldClipOrientation[] {
  const orientations: WorldClipOrientation[] = [];
  if (formats.some((format) => format.height <= format.width)) orientations.push('16x9');
  if (formats.some((format) => format.height > format.width)) orientations.push('9x16');
  return orientations;
}

/**
 * The clip of a world shot a format plays (ADR 0075 decision 6): the one of the format's orientation, else the other
 * one when it is the only one there; undefined without a clip.
 */
export function playedWorldClip(
  shot: string,
  format: { width: number; height: number },
  hasClip: (file: string) => boolean,
): string | undefined {
  return [...worldClipOrientations([format]), ...WORLD_CLIP_ORIENTATIONS]
    .map((orientation) => worldClipPath(shot, orientation))
    .find(hasClip);
}

/** The text of a take's `note`: the direction's own, else the shot's description, cut to what Meridian takes. */
export function worldNote(direction: Record<string, unknown>, description: string): string {
  const own = typeof direction.note === 'string' && direction.note.trim() ? direction.note : description;
  return [...own.trim()].slice(0, WORLD_NOTE_MAX).join('');
}

const isMapping = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface WorldTakeInput {
  /** The name Meridian knows the shot by (`meridianShotName`). */
  name: string;
  /** The set, which is the take's `world`. */
  set: string;
  /** The shot's frames at the master's frame rate. */
  frames: number;
  /** The storyboard's description, the note when the direction has none. */
  description: string;
  /** The parsed world direction, already checked. */
  direction: Record<string, unknown>;
  /** The resolved times of its actions, effects and switches, in order, from `checkWorldDirection`. */
  actions: { start?: number; end?: number }[];
  effects: WorldDirectionEffect[];
  switches: Partial<WorldDirectionSwitch>[];
}

/**
 * One world shot as Meridian's stage input takes it (F5): the direction's keys with its times as frames of the shot,
 * and what the storyboard owns – the shot's name, its world and its length. No label: Meridian's ids are its own names, never a storyboard id.
 */
export function worldTake(input: WorldTakeInput): Record<string, unknown> {
  const { direction, actions, effects, switches } = input;
  const { actions: ownActions, effects: ownEffects, switches: ownSwitches, note: _note, ...keys } = direction;
  void _note;
  const take: Record<string, unknown> = {
    ...keys,
    shot: input.name,
    world: input.set,
    frames: input.frames,
    note: worldNote(direction, input.description),
  };
  if (Array.isArray(ownActions)) {
    take.actions = ownActions.map((entry, index) => {
      const times = actions[index] ?? {};
      return {
        ...(isMapping(entry) ? entry : {}),
        ...(times.start !== undefined ? { start: times.start } : {}),
        ...(times.end !== undefined ? { end: times.end } : {}),
      };
    });
  }
  if (Array.isArray(ownEffects)) {
    take.effects = ownEffects.map((entry, index) => {
      const times = effects[index] ?? {};
      return {
        ...(isMapping(entry) ? entry : {}),
        ...(times.start !== undefined ? { start: times.start } : {}),
        ...(times.stop !== undefined ? { stop: times.stop } : {}),
      };
    });
  }
  if (Array.isArray(ownSwitches)) {
    take.switches = ownSwitches.map((entry, index) => ({ ...(isMapping(entry) ? entry : {}), ...switches[index] }));
  }
  return take;
}

/** A moment of the timing inside a world shot, which its world direction can move on (RM-WorldShots). */
export interface WorldShotAnchor {
  /** Seconds in the film. */
  time: number;
  /** The frame of the shot, from 0. */
  frame: number;
  /** What a world direction writes as the time of an action, an effect or a switch. */
  anchor: { type: 'section' | 'line'; id: string; edge: 'start' } | { type: 'beat' | 'downbeat'; index: number };
}

/**
 * Every section start, lyric line start, downbeat and beat inside a shot, by time; at one time in that order. Each
 * resolves to its frame as a world direction's check resolves it (`checkWorldDirection`), so the last frame of a shot
 * is inside it and the next shot's first frame is not.
 */
export function worldShotAnchors(
  timing: Timing,
  shot: { startFrame: number; durationInFrames: number },
  fps: number,
): WorldShotAnchor[] {
  const anchors: WorldShotAnchor['anchor'][] = [
    ...timing.sections.map(({ id }) => ({ type: 'section' as const, id, edge: 'start' as const })),
    ...timing.lines.map(({ id }) => ({ type: 'line' as const, id, edge: 'start' as const })),
    ...timing.downbeats.map((_, index) => ({ type: 'downbeat' as const, index })),
    ...timing.beats.map((_, index) => ({ type: 'beat' as const, index })),
  ];
  return anchors
    .map((anchor) => {
      const time = resolveAnchor(AnchorSchema.parse(anchor), timing);
      return { time, frame: Math.round(time * fps) - shot.startFrame, anchor };
    })
    .filter(({ frame }) => frame >= 0 && frame < shot.durationInFrames)
    .sort((a, b) => a.time - b.time);
}

/** What Meridian's draft profile renders with (`docs/research/meridian-studio.md` F12, its crf F10): 640x360. */
export const WORLD_DRAFT_SETTINGS = { shortSide: 360, samples: 2, rays: 64, crf: 15 } as const;

/** One orientation's clip of a world shot. */
export const WorldRenderClipSchema = z.object({
  orientation: z.enum(WORLD_CLIP_ORIENTATIONS),
  /** The file relative to the project: `assets/worlds/<shot>.<orientation>.mp4`. */
  file: z.string().min(1),
});
export type WorldRenderClip = z.infer<typeof WorldRenderClipSchema>;

/**
 * `assets/worlds/render.json`: what one run of `world render` rendered, all from that run (AGG-WorldRender, "World
 * render record"). A world render is current only while `inputHash` equals the hash of the inputs now.
 */
export const WorldRenderRecordSchema = z.object({
  version: z.literal(1),
  /** The version of Meridian that rendered. */
  meridianVersion: z.string().min(1),
  quality: z.enum(['draft', 'final']),
  /**
   * The short side, samples, rays and crf the run used: the master's short side with `config/defaults.yaml` `meridian`,
   * or for a draft `WORLD_DRAFT_SETTINGS`.
   */
  settings: z.object({
    shortSide: z.number().int().positive(),
    samples: z.number().int().positive(),
    rays: z.number().int().positive(),
    crf: z.number().int().min(0),
  }),
  inputHash: z.string().regex(/^[0-9a-f]{64}$/),
  /** The master's frame rate. */
  fps: z.number().int().positive(),
  /** The sets the run built, in the order of their first shot. */
  sets: z.array(z.string().min(1)),
  /** Per world shot, in storyboard order. */
  shots: z.array(
    z.object({
      shot: z.string().min(1),
      set: z.string().min(1),
      frames: z.number().int().positive(),
      clips: z.array(WorldRenderClipSchema).min(1),
    }),
  ),
  /** The credits Meridian reports for the sets' references; they reach the platform texts. */
  credits: z.array(WorldPlateCreditSchema).default([]),
  /** The earlier episode whose world state the run started from (an episode's world render). */
  continuedFrom: z.string().min(1).optional(),
  /** The run of an episode was asked to start every part at rest (`--fresh`): no earlier world render dates it. */
  fresh: z.literal(true).optional(),
});
export type WorldRenderRecord = z.infer<typeof WorldRenderRecordSchema>;

export interface WorldRenderHashInput {
  quality: 'draft' | 'final';
  settings: WorldRenderRecord['settings'];
  fps: number;
  /** The orientations the run files. */
  orientations: readonly WorldClipOrientation[];
  /** Every world shot in storyboard order with its set, its frames and the take Meridian gets (the world direction as resolved). */
  shots: { shot: string; set: string; frames: number; take: Record<string, unknown> }[];
  /** The hash of every set world the shots use, by set id. */
  worlds: Record<string, string>;
  /** An episode's: the earlier episode it starts from and the hash of that episode's stage record (ST-262). */
  continuedFrom?: { episode: string; stageHash: string };
}

/**
 * The hash of what a world render is rendered from: the world shots with their sets and frames, the world directions,
 * the set worlds, the frame rate, the sizes, the quality settings and the earlier episode's stage record. Key order
 * does not matter.
 */
export function worldRenderInputHash(input: WorldRenderHashInput): string {
  return sha256(canonicalJson(input));
}

/** What a world render would be rendered from now, whatever its quality. */
export interface WorldRenderInputs extends Omit<WorldRenderHashInput, 'quality' | 'settings'> {
  /** The settings of a final run: the master's short side with the workspace's final quality. */
  final: WorldRenderRecord['settings'];
}

/** The input of a run of this quality. */
export function worldRenderHashInput(inputs: WorldRenderInputs, quality: WorldRenderRecord['quality']): WorldRenderHashInput {
  const { final, fps, orientations, shots, worlds, continuedFrom } = inputs;
  const settings = quality === 'draft' ? { ...WORLD_DRAFT_SETTINGS } : final;
  return { quality, settings, fps, orientations, shots, worlds, ...(continuedFrom ? { continuedFrom } : {}) };
}

export type WorldRenderState = 'not-rendered' | 'changed' | 'draft' | 'current';

/**
 * What a production's world render is – the one place that says so (`world render`, `qa`, the asset packages,
 * `world shots`, the board). `not-rendered`: there is no record, or a clip it names is not there. `changed`: it was
 * rendered from other inputs than those of now, or they cannot be read now (`inputs` undefined: a world direction is
 * missing or does not check). Else `draft` for a draft and `current` for a final world render. A fresh world render
 * continues nothing, so the earlier episode's stage record in `inputs` does not change it.
 */
export function worldRenderState(
  record: WorldRenderRecord | undefined,
  inputs: WorldRenderInputs | undefined,
  hasClip: (file: string) => boolean,
): WorldRenderState {
  if (!record || record.shots.some((shot) => shot.clips.some((clip) => !hasClip(clip.file)))) return 'not-rendered';
  if (!inputs) return 'changed';
  const from = record.fresh ? { ...inputs, continuedFrom: undefined } : inputs;
  if (worldRenderInputHash(worldRenderHashInput(from, record.quality)) !== record.inputHash) return 'changed';
  return record.quality === 'draft' ? 'draft' : 'current';
}
