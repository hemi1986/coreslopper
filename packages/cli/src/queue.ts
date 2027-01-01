import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { copyFile, readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  BlockoutRenderRecordSchema,
  BlockoutSchema,
  BudgetError,
  ConfigError,
  ValidationError,
  blockoutFramesForShot,
  cameraShot,
  effectiveShotChoice,
  ensureDir,
  generationTimeoutSeconds,
  hashFile,
  loadModelsConfig,
  loadProject,
  modelCatalog,
  ModelsConfigSchema,
  findCatalogModel,
  repoRoot,
  resolveAnchor,
  resolveModel,
  type Blockout,
  type ModelsConfig,
  type LoadedProject,
  type ProviderKind,
  type ResolvedGuideFrame,
  type Shot,
  type SoundCues,
  type Storyboard,
} from '@coreslopper/core';
import { clipAssetCount, clipAssetMessages, clipAssetProblems, clipAssetReport, isOwnClip, projectArgument, type ClipAssetReport } from './clip-assets.js';
import { comfyRestart, comfyRestartCommand } from './comfy.js';
import { BatchItemSchema, SHOT_ID, itemModelParams, itemProvider, projectTarget, resolveOut, runBatch, shotModelChoices, type BatchItem } from './generate.js';
import { endKeyframeImage, guideFrameImage, guideFrameSecond } from './guide-frames.js';
import { CLIP_CHECKS_AT_ONCE, checkClip, clipCheckProblem, needsClipCheck, type ClipCheck } from './clip-check.js';
import { clipFrame, mediaInfo } from './image-ops.js';
import { reviewImage, type ImageVerdict } from './review-image.js';
import { projectSoundCues } from './script-canon.js';
import { clipAssetLines, writeClipAssets, type ClipAssetWrite, type FiledClip } from './storyboard-edit.js';
import { validateProject } from './validate.js';

/**
 * The generation queue of a project: `assets/queue.json`. One `queue run`
 * process generates the items one after the other (one GPU), reviews every
 * result in the background, files passed results at their `out` path, and puts
 * a failed image back with the reviewer's fix prompt. Clips and exhausted
 * images wait as `needs-fix` for the stage runner.
 */

export const QUEUE_STATUSES = ['pending', 'generating', 'reviewing', 'passed', 'needs-fix', 'error'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

const ReviewTargetSchema = z
  .object({ shot: z.string().optional(), ref: z.string().optional() })
  .refine((value) => Boolean(value.shot) !== Boolean(value.ref), { message: 'review needs either "shot" or "ref".' });

const AttemptSchema = z.object({
  n: z.number().int().positive(),
  /** The attempt's file, relative to the project. */
  file: z.string(),
  seed: z.number().int().optional(),
  provider: z.string().optional(),
  verdict: z.enum(['pass', 'fail']).optional(),
  score: z.number().optional(),
  issues: z.array(z.string()).optional(),
  fix_prompt: z.string().optional(),
});

const EntrySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['image', 'clip', 'audio']),
  /** The batch item as `generate` takes it (without the queue keys). */
  item: z.record(z.string(), z.unknown()),
  /** Where the approved result is filed, relative to the project. */
  out: z.string().min(1),
  review: ReviewTargetSchema.optional(),
  /** Ids that must have passed first. An id that is not in the queue counts as done. */
  after: z.array(z.string()).default([]),
  /** A clip whose last frame becomes this item's first reference (frame chaining). */
  chainFrom: z.string().optional(),
  /** Provider for the next attempt only (the cloud fallback); cleared after it ran. */
  provider: z.string().optional(),
  status: z.enum(QUEUE_STATUSES).default('pending'),
  /** Number of the attempt that runs next, or of the last one. */
  attempt: z.number().int().positive().default(1),
  /** Position in the queue; a requeued item gets a new, higher one. */
  order: z.number().int().default(0),
  /** What the next review checks first: the blocking issues of the last attempt. */
  focus: z.string().optional(),
  attempts: z.array(AttemptSchema).default([]),
  note: z.string().optional(),
  error: z.string().optional(),
  /**
   * The Clip Check before the next attempt (ADR 0079): `failed` when it held the item back, `skip` with the user's
   * reason to generate this content without it.
   */
  check: z.object({ failed: z.literal(true).optional(), skip: z.string().optional() }).optional(),
});

const QueueSchema = z.object({ version: z.literal(1).default(1), items: z.array(EntrySchema).default([]) });

export type QueueEntry = z.infer<typeof EntrySchema>;
export type QueueAttempt = z.infer<typeof AttemptSchema>;
export type Queue = z.infer<typeof QueueSchema>;

/** A batch item with the queue keys, as `queue add --batch` reads it. */
const QueueItemInputSchema = z
  .object({
    id: z.string().min(1),
    out: z.string().min(1),
    review: ReviewTargetSchema.optional(),
    after: z.array(z.string()).default([]),
    chainFrom: z.string().optional(),
  })
  .passthrough();

export type QueueItemInput = z.input<typeof QueueItemInputSchema>;

/** A queue id a shot's item carries by convention: `<kind>:shot-NNN`, optionally with a suffix (`:guide-1`, `:end`). */
const SHOT_ITEM_ID = /^(?:keyframe|clip|lipsync|guide):(shot-[0-9]{3})(?::|$)/;

/**
 * The shot a queue item belongs to: the item's own `shot`, else its review target's, else the shot its id names
 * (`clip:shot-007`). An item added without a review target still counts for its shot (assets-plan, ST-154).
 */
export function entryShot(entry: Pick<QueueEntry, 'id' | 'item' | 'review'>): string | undefined {
  if (typeof entry.item.shot === 'string') return entry.item.shot;
  if (entry.review?.shot) return entry.review.shot;
  return SHOT_ITEM_ID.exec(entry.id)?.[1];
}

/**
 * The clip an item files for its shot: a clip item of a shot (`clip:<shot>`, a lip-sync item) whose `out` is the
 * shot's own clip, `assets/clips/<shot>.mp4`. A clip filed elsewhere (a layer's extra clip, a variant to compare) is
 * not the one the shot plays by convention, so the storyboard names it by hand.
 */
export function shotClip(entry: Pick<QueueEntry, 'id' | 'kind' | 'item' | 'review' | 'out'>): FiledClip | undefined {
  if (entry.kind !== 'clip') return undefined;
  const shot = entryShot(entry);
  return shot !== undefined && isOwnClip(shot, entry.out) ? { shot, asset: entry.out } : undefined;
}

/** The clips the queue has filed: of every passed (or accepted) item that files its shot's clip, while the file exists. */
export function filedClips(queue: Pick<Queue, 'items'>, exists: (path: string) => boolean): FiledClip[] {
  return queue.items.flatMap((entry) => {
    const clip = entry.status === 'passed' ? shotClip(entry) : undefined;
    return clip && exists(clip.asset) ? [clip] : [];
  });
}

const IMAGE_OPERATIONS = new Set(['generateImage', 'editImage']);

export function queuePath(assetsDir: string): string {
  return join(assetsDir, 'queue.json');
}

export function loadQueue(assetsDir: string): Queue {
  const path = queuePath(assetsDir);
  if (!existsSync(path)) return { version: 1, items: [] };
  return QueueSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}

/**
 * Read, change, and write the queue in one synchronous step, so `queue add`,
 * `retry`, and `accept` can change it while `queue run` works on it.
 */
export function updateQueue<T>(assetsDir: string, change: (queue: Queue) => T): T {
  const queue = loadQueue(assetsDir);
  const result = change(queue);
  const path = queuePath(assetsDir);
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(queue, null, 2)}\n`);
  renameSync(temporary, path);
  return result;
}

function entryOf(queue: Queue, id: string): QueueEntry {
  const entry = queue.items.find((item) => item.id === id) ?? queue.items.find((item) => item.id.endsWith(`:${id}`) && queue.items.filter((other) => other.id.endsWith(`:${id}`)).length === 1);
  if (!entry) throw new ValidationError(`No queue item "${id}". Run \`queue status\` for the ids.`);
  return entry;
}

function nextOrder(queue: Queue): number {
  return Math.max(0, ...queue.items.map((item) => item.order)) + 1;
}

function kindOf(operation: unknown): QueueEntry['kind'] {
  if (operation === 'generateAudio') return 'audio';
  return IMAGE_OPERATIONS.has(String(operation)) ? 'image' : 'clip';
}

/** `assets/keyframes/shot-008.png` + 2 → `assets/keyframes/attempts/shot-008-a2.png`. */
export function attemptPath(out: string, attempt: number, extension = extname(out)): string {
  return join(dirname(out), 'attempts', `${basename(out, extname(out))}-a${attempt}${extension}`);
}

/** A stable seed for an item without one, so a rerun hits the cache. */
function stableSeed(id: string): number {
  let hash = 7;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) % 900_000;
  return 1000 + hash;
}

// ---------------------------------------------------------------------------
// Adding items
// ---------------------------------------------------------------------------

export interface AddResult {
  added: string[];
  replaced: string[];
  skipped: string[];
}

/**
 * The items without their review target, so the queue files each result as it comes (`queue add --no-review`). An item
 * keeps the shot its review named: its model choice and its asset package hang on it.
 */
export function withoutReview(items: QueueItemInput[]): QueueItemInput[] {
  return items.map(({ review, ...item }) =>
    review?.shot && SHOT_ID.test(review.shot) && item.shot === undefined ? { ...item, shot: review.shot } : item,
  );
}

/** Add items to the queue. An id that is already queued is skipped, or reset with `replace`. */
export function addToQueue(project: LoadedProject, inputs: QueueItemInput[], options: { replace?: boolean } = {}): AddResult {
  const parsed = inputs.map((input) => QueueItemInputSchema.parse(input));
  for (const input of parsed) {
    resolveOut(project.paths.root, input.out, project.paths.series);
    const { id: _id, out: _out, review: _review, after: _after, chainFrom: _chain, ...item } = input;
    // Fail on a malformed item now, not in the middle of a run.
    BatchItemSchema.parse(item);
    if (input.chainFrom && !(item.references as unknown[] | undefined)?.length) {
      throw new ValidationError(`${input.id}: chainFrom needs the chain start frame as the first reference.`);
    }
  }
  const result: AddResult = { added: [], replaced: [], skipped: [] };
  updateQueue(project.paths.assets, (queue) => {
    for (const input of parsed) {
      const { id, out, review, after, chainFrom, ...rest } = input;
      // The item keeps its shot, so the shot's model_choice applies and assets-plan counts it without a review target.
      const shot = entryShot({ id, item: rest, review });
      const item = shot !== undefined && SHOT_ID.test(shot) && rest.shot === undefined ? { ...rest, shot } : rest;
      const existing = queue.items.find((entry) => entry.id === id);
      if (existing && !options.replace) {
        result.skipped.push(id);
        continue;
      }
      if (existing && (existing.status === 'generating' || existing.status === 'reviewing')) {
        throw new ValidationError(`${id} is ${existing.status}; wait for it before replacing it.`);
      }
      const entry: QueueEntry = EntrySchema.parse({
        id,
        kind: kindOf(item.operation),
        item,
        out,
        ...(review ? { review } : {}),
        after: [...new Set([...after, ...(chainFrom ? [chainFrom] : [])])],
        ...(chainFrom ? { chainFrom } : {}),
        order: nextOrder(queue),
        // A replaced item keeps counting its attempts, so files and verdicts stay apart.
        attempt: existing ? Math.max(existing.attempt, ...existing.attempts.map((attempt) => attempt.n)) + 1 : 1,
        attempts: existing?.attempts ?? [],
      });
      if (existing) {
        queue.items[queue.items.indexOf(existing)] = entry;
        result.replaced.push(id);
      } else {
        queue.items.push(entry);
        result.added.push(id);
      }
    }
  });
  return result;
}

export interface ShotItemOptions {
  kind: 'keyframe' | 'clip';
  /** Shot ids; default every shot that has the prompt. `001`, `shot-001`, and ranges `003-007` work. */
  shots?: string[];
  role?: string;
  /** Per-item changes, keyed by item id or shot id; merged over the built item. */
  overrides?: Record<string, Record<string, unknown>>;
}

export interface ShotItems {
  items: QueueItemInput[];
  /** Shots left out, with the reason. */
  skipped: { shot: string; reason: string }[];
}

/** Expand `001`, `shot-004`, `003-007` to shot ids. */
export function expandShotIds(values: string[]): string[] {
  const ids: string[] = [];
  const pad = (n: number) => `shot-${String(n).padStart(3, '0')}`;
  for (const value of values) {
    const text = value.replace(/shot-/g, '');
    const range = /^(\d+)-(\d+)$/.exec(text);
    if (range) {
      for (let n = Number(range[1]); n <= Number(range[2]); n += 1) ids.push(pad(n));
    } else if (/^\d+$/.test(text)) {
      ids.push(pad(Number(text)));
    } else {
      throw new ValidationError(`"${value}" is not a shot id or range (001, shot-004, 003-007).`);
    }
  }
  return [...new Set(ids)];
}

/**
 * The reference images of a shot in the fixed order of the keyframe prompt:
 * the plate (image 1), then per character its state reference (its sheet when
 * the shot names no state), then the props. Paths are relative to the project.
 */
export function shotReferences(project: LoadedProject, shot: Shot, options: { includePlate?: boolean } = {}): string[] {
  const canon = project.paths.series ?? project.paths.root;
  const missing: string[] = [];
  const references: string[] = [];
  const add = (label: string, ref: string | undefined) => {
    if (!ref) return void missing.push(`${label} has no reference image`);
    const path = join(canon, ref);
    if (!existsSync(path)) return void missing.push(`${label}: ${relative(project.paths.root, path)} does not exist`);
    references.push(relative(project.paths.root, path));
  };
  if (options.includePlate !== false && shot.refs.plate) {
    const [setId, plateId] = shot.refs.plate.split('/');
    const plate = project.sets?.sets.find((set) => set.id === setId)?.plates.find((entry) => entry.id === plateId);
    if (!plate) missing.push(`plate ${shot.refs.plate} is not in sets.yaml`);
    else add(`plate ${shot.refs.plate}`, plate.ref);
  }
  for (const characterId of new Set([...shot.refs.characters, ...Object.keys(shot.refs.states)])) {
    const character = project.characters?.characters.find((entry) => entry.id === characterId);
    if (!character) {
      missing.push(`character ${characterId} is not in characters.yaml`);
      continue;
    }
    const stateId = shot.refs.states[characterId];
    if (stateId) {
      const state = character.states.find((entry) => entry.id === stateId);
      if (!state) missing.push(`state ${characterId}/${stateId} is not in characters.yaml`);
      else add(`state ${characterId}/${stateId}`, state.ref);
    } else {
      add(`character ${characterId}`, character.sheet ?? character.refs[0]);
    }
  }
  for (const propId of shot.refs.props) {
    const prop = project.sets?.props.find((entry) => entry.id === propId);
    if (!prop) missing.push(`prop ${propId} is not in sets.yaml`);
    else add(`prop ${propId}`, prop.refs[0]);
  }
  if (missing.length > 0) {
    throw new ValidationError(`${shot.id}: create these references first (character-bible, style-bible).`, missing);
  }
  return references;
}

function clipSeconds(project: LoadedProject, shot: Shot, cues?: SoundCues): number {
  const planned = Number(shot.motion?.props.clipSeconds);
  if (Number.isFinite(planned) && planned > 0) return planned;
  if (!project.effectiveTiming) throw new ValidationError(`${shot.id}: set motion.props.clipSeconds, or run the timing stage first.`);
  const seconds = resolveAnchor(shot.end, project.effectiveTiming, cues) - resolveAnchor(shot.start, project.effectiveTiming, cues);
  return Math.min(10, Math.max(2, Math.ceil(seconds)));
}

/**
 * The clip length of a blockout shot: the shot's length converted by `blockoutFramesForShot` to the blockout's
 * 17n+5 frames at 24 fps, as `blockout <project> <shot>` rendered it.
 */
function blockoutShotFrames(project: LoadedProject, shot: Shot, cues?: SoundCues): number {
  if (!project.effectiveTiming) throw new ValidationError(`${shot.id}: run the timing stage first.`);
  const seconds = resolveAnchor(shot.end, project.effectiveTiming, cues) - resolveAnchor(shot.start, project.effectiveTiming, cues);
  return blockoutFramesForShot(seconds);
}

/**
 * A shot's rendered blockout while its render is current: the render record belongs to the shot, the blockout file's
 * hash and the shot's characters on screen equal the record, and the control video exists. Refuses a blockout never
 * rendered or changed since.
 */
async function currentBlockout(
  project: LoadedProject,
  shot: Shot,
  frames: number,
): Promise<{ blockout: Blockout; video: string; frames: number }> {
  const dir = join(project.paths.root, 'assets', 'blockouts');
  const recordPath = join(dir, `${shot.id}.render.json`);
  const blockoutPath = join(dir, `${shot.id}.json`);
  const renderFirst = () => new ValidationError(`${shot.id}: render the blockout first (blockout <project> ${shot.id})`);
  const changed = () => new ValidationError(`${shot.id}: the blockout changed since its render (blockout <project> ${shot.id})`);
  if (!existsSync(recordPath)) throw renderFirst();
  let record: z.infer<typeof BlockoutRenderRecordSchema>;
  try {
    record = BlockoutRenderRecordSchema.parse(JSON.parse(readFileSync(recordPath, 'utf8')));
  } catch {
    throw renderFirst();
  }
  if (!existsSync(blockoutPath)) throw changed();
  const blockoutHash = await hashFile(blockoutPath);
  const characters = [...new Set(shot.refs.characters)];
  if (
    record.shot !== shot.id ||
    blockoutHash !== record.blockoutHash ||
    characters.length !== record.characters.length ||
    characters.some((character, index) => record.characters[index] !== character)
  ) {
    throw changed();
  }
  const blockout = BlockoutSchema.parse(JSON.parse(readFileSync(blockoutPath, 'utf8')));
  const video = blockout.control.type === 'depth' ? record.depth : record.preview;
  if (!existsSync(join(project.paths.root, video))) throw renderFirst();
  return { blockout, video, frames };
}

/** The clip length of a camera shot: the library's 124 or 192 frames at 24 fps, unless the shot plans a longer one. */
function cameraClipSeconds(shot: Shot, slug: string, frames: 124 | 192): number {
  const librarySeconds = Math.round((frames / 24) * 100) / 100;
  const planned = Number(shot.motion?.props.clipSeconds);
  if (Number.isFinite(planned) && planned > 0) {
    if (planned < librarySeconds) {
      throw new ValidationError(`${shot.id}: the camera shot ${slug} needs a clip of at least ${librarySeconds} s`);
    }
    return planned;
  }
  return librarySeconds;
}

/**
 * `queue add --workflow` and `patch --workflow` are gone (ADR 0061, 0062): the model of every operation is the shot's
 * `model_choice`, else the project's, else the catalog default. A passed flag fails with that hint.
 */
export function rejectWorkflowFlag(command: 'queue add' | 'patch', workflow: string | undefined, group: 'image' | 'video' = 'video'): void {
  if (workflow === undefined) return;
  // Name the catalog model that runs this workflow, so the hint can be copied as it is.
  let model = '<catalog model id>';
  try {
    const models = ModelsConfigSchema.parse(parseYaml(readFileSync(join(repoRoot(), 'config', 'models.yaml'), 'utf8')));
    model = findCatalogModel(modelCatalog(models), 'comfyui', workflow)?.id ?? model;
  } catch {
    // The hint stays generic; the command fails either way.
  }
  throw new ValidationError(
    `${command} no longer takes --workflow (ADR 0062). The model comes from the shot's model_choice in storyboard.yaml, ` +
      `else from model_choice in project.yaml, else from the catalog default of the provider (config/models.yaml): ` +
      `set model_choice on the shot, e.g. model_choice: { ${group}: { provider: comfyui, model: ${model} } }.`,
  );
}

/**
 * Whether a clip from a keyframe gets the Pika FL2VA prompt: on the Max graph while its speed is a Pika LoRA and the
 * clip starts on its keyframe (Multiframe takes the reference form, Extend has no keyframe).
 */
function clipIsFl2va(
  project: LoadedProject,
  shot: Shot,
  models: ModelsConfig | undefined,
  operation: 'image_to_video' | 'first_last_frame' = 'image_to_video',
  fromKeyframe = true,
): boolean {
  if (!models) return false;
  const resolved = resolveModel(modelCatalog(models), {
    operation,
    config: project.config,
    shot: { id: shot.id, choice: effectiveShotChoice(shot, project.config.model_choice) },
  });
  if (resolved.provider !== 'comfyui' || resolved.h3Max !== true) return false;
  return fromKeyframe && /^pika\b/i.test(String(resolved.params.speed ?? ''));
}

/**
 * A plain clip prompt as a Pika FL2VA prompt: one shot that starts on the
 * keyframe, with the sentences after "Sound:" as the soundscape. A shot that
 * needs time marks or several beats gets a hand-written `fl2va` override.
 */
export function fl2vaFromPlain(prompt: string, options: { endFrame?: boolean } = {}): { shots: string[]; soundscape: string } {
  const text = prompt.trim();
  const sound = /\bSound:\s*([\s\S]+)$/i.exec(text);
  const action = (sound ? text.slice(0, sound.index) : text).trim();
  if (/\[Shot \d+\]|^[a-z_]+:/m.test(action) || /<(Picture|Subject) \d+>/.test(action)) {
    throw new ValidationError('The clip prompt already carries a Pika schema; pass it as an "fl2va" or "flex" override instead.');
  }
  return {
    shots: [`The shot begins exactly on Picture 1. ${action}${options.endFrame ? ' The shot ends exactly on Picture 2.' : ''}`],
    soundscape: sound ? sound[1]!.trim() : 'Natural ambient sound of the scene. Nobody speaks.',
  };
}

/**
 * The guide frames of the wanted shots by shot id, from the validated storyboard: in order, with their seconds after
 * the shot's start. Nothing is validated while no wanted shot names one.
 */
async function validatedGuideFrames(
  project: LoadedProject,
  storyboard: Storyboard,
  wanted: string[] | undefined,
): Promise<Map<string, ResolvedGuideFrame[]>> {
  if (!storyboard.shots.some((shot) => shot.guideFrames && (!wanted || wanted.includes(shot.id)))) return new Map();
  const { resolved } = await validateProject(project.paths.root, { write: false, storyboard });
  return new Map(resolved.shots.flatMap((shot) => (shot.guideFrames ? [[shot.id, shot.guideFrames] as const] : [])));
}

/** The queue item of a shot's guide frame `n` (from 1). */
function guideItemId(shot: string, n: number): string {
  return `keyframe:${shot}:guide-${n}`;
}

/** The queue item of a shot's end keyframe. */
function endKeyframeItemId(shot: string): string {
  return `keyframe:${shot}:end`;
}

/** An item with the override keyed by its id, else by `shot`, merged over it. */
function overridden(item: QueueItemInput, overrides: ShotItemOptions['overrides'], shot?: string): QueueItemInput {
  const override = overrides?.[item.id] ?? (shot !== undefined ? overrides?.[shot] : undefined);
  if (!override) return item;
  const { params, ...rest } = override;
  const merged = { ...item, ...rest } as QueueItemInput;
  if (params && typeof params === 'object') merged.params = { ...((merged.params as object) ?? {}), ...params };
  // A structured prompt replaces the storyboard's plain one.
  if (rest.flex !== undefined || rest.fl2va !== undefined || rest.h3 !== undefined) delete (merged as Record<string, unknown>).prompt;
  return merged;
}

/**
 * Build queue items for shots straight from `storyboard.yaml`: a keyframe from
 * `prompts.keyframe` and the shot's references, with one edit of it per guide
 * frame, or a clip from `prompts.video` and the keyframe. What the storyboard cannot say (a structured Pika prompt,
 * an end frame, another seed) comes in through `overrides`.
 */
export async function buildShotItems(project: LoadedProject, options: ShotItemOptions): Promise<ShotItems> {
  const storyboard = project.storyboard;
  if (!storyboard) throw new ValidationError(`storyboard.yaml is missing in ${project.paths.root}.`);
  const cues = await projectSoundCues(project);
  const models = options.kind === 'clip' ? await loadModelsConfig() : undefined;
  const wanted = options.shots?.length ? expandShotIds(options.shots) : undefined;
  for (const id of wanted ?? []) {
    if (!storyboard.shots.some((shot) => shot.id === id)) throw new ValidationError(`Shot ${id} is not in storyboard.yaml.`);
  }
  const guideFrames = await validatedGuideFrames(project, storyboard, wanted);
  const items: QueueItemInput[] = [];
  const skipped: ShotItems['skipped'] = [];
  for (const shot of storyboard.shots) {
    if (wanted && !wanted.includes(shot.id)) continue;
    const number = Number(shot.id.slice(5));
    const skip = (reason: string) => {
      if (wanted) skipped.push({ shot: shot.id, reason });
    };
    // A world shot is no AI shot (ST-258): Meridian renders it, so it gets no keyframe and no clip item.
    if (shot.source === 'world') {
      skip('world shot: Meridian renders it from the set world (world render)');
      continue;
    }
    const chained = shot.chaining?.enabled && shot.chaining.from ? shot.chaining.from : undefined;
    let item: QueueItemInput;
    if (options.kind === 'keyframe') {
      if (!shot.prompts?.keyframe) {
        skip('no prompts.keyframe');
        continue;
      }
      if (chained) {
        skip(`chained: its start frame is the last frame of the ${chained} clip`);
        continue;
      }
      const references = shotReferences(project, shot);
      item = {
        id: `keyframe:${shot.id}`,
        out: `assets/keyframes/${shot.id}.png`,
        review: { shot: shot.id },
        operation: references.length > 0 ? 'editImage' : 'generateImage',
        role: options.role ?? (references.length > 0 ? 'image.edit' : 'image.keyframe'),
        prompt: shot.prompts.keyframe,
        references,
        seed: 1000 + number,
      };
    } else {
      if (shot.lipSync) {
        skip('lip-sync shot: build its item by hand (ai-clips, lip-sync step)');
        continue;
      }
      if (!shot.prompts?.video) {
        skip('no prompts.video');
        continue;
      }
      if (shot.asset && !isOwnClip(shot.id, shot.asset)) {
        skip(`its asset is ${shot.asset}: a still or another shot's clip, nothing to generate`);
        continue;
      }
      const chosenCamera = shot.cameraShot !== undefined ? cameraShot(shot.cameraShot) : undefined;
      if (shot.cameraShot !== undefined && !chosenCamera) {
        throw new ValidationError(`${shot.id}: unknown camera shot ${shot.cameraShot}`);
      }
      // A camera shot is built from its keyframe like any AI clip (ADR 0076); `cameraRoute: reference` opts into the
      // keyframe-less reference-to-video of ADR 0072.
      if (chosenCamera && shot.cameraRoute === 'reference') {
        const references = shotReferences(project, shot, { includePlate: false });
        const operation = references.length > 0 ? 'referenceToVideo' : 'textToVideo';
        item = {
          id: `clip:${shot.id}`,
          out: `assets/clips/${shot.id}.mp4`,
          review: { shot: shot.id },
          after: [],
          operation,
          role: options.role ?? (references.length > 0 ? 'video.reference_to_video' : 'video.text_to_video'),
          cameraShot: chosenCamera.slug,
          prompt: shot.prompts.video,
          references,
          durationSeconds: cameraClipSeconds(shot, chosenCamera.slug, chosenCamera.frames),
          seed: 2000 + number,
        };
      } else if (shot.blockout) {
        const references = shotReferences(project, shot, { includePlate: false });
        const blockoutFrames = blockoutShotFrames(project, shot, cues);
        const { blockout, video, frames } = await currentBlockout(project, shot, blockoutFrames);
        item = {
          id: `clip:${shot.id}`,
          out: `assets/clips/${shot.id}.mp4`,
          review: { shot: shot.id },
          after: [],
          operation: references.length > 0 ? 'referenceToVideo' : 'textToVideo',
          role: options.role ?? (references.length > 0 ? 'video.reference_to_video' : 'video.text_to_video'),
          prompt: shot.prompts.video,
          references,
          control: { video, type: blockout.control.type, strength: blockout.control.strength },
          durationSeconds: frames / 24,
          seed: 2000 + number,
        };
      } else {
        const start = chained ? `assets/keyframes/chain/${shot.id}-start.png` : `assets/keyframes/${shot.id}.png`;
        // A shot with an end keyframe runs first-and-last-frame from its keyframe to it.
        const end = shot.prompts.endKeyframe !== undefined && !chained ? endKeyframeImage(shot.id) : undefined;
        const role = options.role ?? (end ? 'video.first_last_frame' : 'video.image_to_video.quality');
        const guides = guideFrames.get(shot.id) ?? [];
        const fl2va = clipIsFl2va(project, shot, models, end ? 'first_last_frame' : 'image_to_video', guides.length === 0 && !chained);
        const clipGuides = guides.map((frame, index) => ({
          image: guideFrameImage(shot.id, index + 1),
          atSeconds: guideFrameSecond(shot, frame),
        }));
        item = {
          id: `clip:${shot.id}`,
          out: `assets/clips/${shot.id}.mp4`,
          review: { shot: shot.id },
          after: chained
            ? []
            : [
                `keyframe:${shot.id}`,
                ...guides.map((_, index) => guideItemId(shot.id, index + 1)),
                ...(end ? [endKeyframeItemId(shot.id)] : []),
              ],
          ...(clipGuides.length > 0 ? { guideFrames: clipGuides } : {}),
          ...(chained ? { chainFrom: `clip:${chained}` } : {}),
          operation: end ? 'firstLastFrameToVideo' : 'imageToVideo',
          role,
          ...(fl2va ? { fl2va: fl2vaFromPlain(shot.prompts.video, { endFrame: end !== undefined }) } : { prompt: shot.prompts.video }),
          references: end ? [start, end] : [start],
          ...(chosenCamera ? { cameraShot: chosenCamera.slug } : {}),
          durationSeconds: chosenCamera
            ? cameraClipSeconds(shot, chosenCamera.slug, chosenCamera.frames)
            : clipSeconds(project, shot, cues),
          seed: 2000 + number,
        };
      }
    }
    items.push(overridden(item, options.overrides, shot.id));
    if (options.kind !== 'keyframe') continue;
    for (const [index, frame] of (guideFrames.get(shot.id) ?? []).entries()) {
      const guide: QueueItemInput = {
        id: guideItemId(shot.id, index + 1),
        out: guideFrameImage(shot.id, index + 1),
        review: { shot: shot.id },
        after: [`keyframe:${shot.id}`],
        operation: 'editImage',
        role: options.role ?? 'image.edit',
        prompt: frame.prompt,
        references: [`assets/keyframes/${shot.id}.png`, ...shotReferences(project, shot, { includePlate: false })],
        seed: 1000 + number,
      };
      // By its item id only: an override keyed by the shot would replace the guide frame's own prompt.
      items.push(overridden(guide, options.overrides));
    }
    if (shot.prompts?.endKeyframe !== undefined) {
      const end: QueueItemInput = {
        id: endKeyframeItemId(shot.id),
        out: endKeyframeImage(shot.id),
        review: { shot: shot.id },
        after: [`keyframe:${shot.id}`],
        operation: 'editImage',
        role: options.role ?? 'image.edit',
        prompt: shot.prompts.endKeyframe,
        references: [`assets/keyframes/${shot.id}.png`, ...shotReferences(project, shot, { includePlate: false })],
        seed: 1000 + number,
      };
      // By its item id only, as a guide frame's.
      items.push(overridden(end, options.overrides));
    }
  }
  return { items, skipped };
}

export async function readJsonOrYaml(path: string): Promise<unknown> {
  const raw = await readFile(resolve(path), 'utf8');
  try {
    return JSON.parse(raw);
  } catch {
    return parseYaml(raw);
  }
}

// ---------------------------------------------------------------------------
// Retry, accept, drop
// ---------------------------------------------------------------------------

export interface RetryOptions {
  /** New prompt for the next attempt. */
  prompt?: string;
  /** Item fields to merge in (e.g. a rewritten `fl2va`, other references), from a JSON file. */
  item?: Record<string, unknown>;
  /** Provider for this one attempt, e.g. the cloud fallback. */
  provider?: ProviderKind;
  seed?: number;
  /** The user's reason to generate the item as it is without the Clip Check; recorded with the item's content. */
  skipCheck?: string;
}

/**
 * Put an item back into the queue. Without changes, an attempt that was never
 * reviewed is only reviewed again; otherwise the next attempt is generated, with
 * a new seed and the last blocking issues as the review focus.
 */
export function retryItem(assetsDir: string, id: string, options: RetryOptions = {}): QueueEntry {
  return updateQueue(assetsDir, (queue) => {
    const entry = entryOf(queue, id);
    if (entry.status === 'generating' || entry.status === 'reviewing') {
      throw new ValidationError(`${entry.id} is ${entry.status}; wait for it.`);
    }
    const last = entry.attempts.at(-1);
    const changed = options.prompt !== undefined || options.item !== undefined || options.provider !== undefined || options.seed !== undefined;
    // An attempt the Clip Check held back was never generated: it keeps its number and its seed.
    const held = entry.check?.failed === true || options.skipCheck !== undefined;
    entry.check = options.skipCheck !== undefined ? { skip: options.skipCheck } : undefined;
    entry.error = undefined;
    entry.note = undefined;
    if (!changed && last && last.verdict === undefined && entry.review) {
      entry.status = 'reviewing';
      return entry;
    }
    if (options.item) {
      const { params, ...rest } = options.item;
      Object.assign(entry.item, rest);
      if (params && typeof params === 'object') entry.item.params = { ...((entry.item.params as object) ?? {}), ...params };
      if (rest.flex !== undefined || rest.fl2va !== undefined || rest.h3 !== undefined) delete entry.item.prompt;
    }
    if (options.prompt !== undefined) {
      entry.item.prompt = options.prompt;
      delete entry.item.flex;
      delete entry.item.fl2va;
      delete entry.item.h3;
    }
    BatchItemSchema.parse(entry.item);
    if (last && !(held && entry.attempt > last.n)) {
      entry.attempt = Math.max(entry.attempt, last.n) + 1;
      entry.item.seed = options.seed ?? Number(entry.item.seed ?? last.seed ?? stableSeed(entry.id)) + 1;
      const blocking = (last.issues ?? []).filter((issue) => !/^\W*note\b/i.test(issue));
      entry.focus = blocking.length > 0 ? blocking.join('; ') : entry.focus;
    } else if (options.seed !== undefined) {
      entry.item.seed = options.seed;
    }
    if (options.provider) entry.provider = options.provider;
    entry.status = 'pending';
    entry.order = nextOrder(queue);
    return entry;
  });
}

/** The attempt to keep when none passed: the best score, the later one on a tie. */
export function bestAttempt(entry: QueueEntry): QueueAttempt | undefined {
  return [...entry.attempts].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.n - a.n)[0];
}

/**
 * Approve an item by hand (the user's eye overrides the reviewer): file the
 * given attempt, or the best one, at `out` and unlock what derives from it.
 */
export async function acceptItem(
  project: LoadedProject,
  id: string,
  attempt?: number,
  note?: string,
  /** Told what the accept wrote to storyboard.yaml, or why it could not (`writeFiledClipAsset`). */
  log: (line: string) => void = () => undefined,
): Promise<QueueEntry> {
  const queue = loadQueue(project.paths.assets);
  const current = entryOf(queue, id);
  const chosen = attempt === undefined ? bestAttempt(current) : current.attempts.find((entry) => entry.n === attempt);
  if (!chosen) throw new ValidationError(`${current.id} has no attempt${attempt === undefined ? '' : ` ${attempt}`} to accept.`);
  const source = join(project.paths.root, chosen.file);
  if (!existsSync(source)) throw new ValidationError(`Missing attempt file: ${source}`);
  const out = resolveOut(project.paths.root, current.out, project.paths.series);
  await ensureDir(dirname(out));
  await copyFile(source, out);
  const accepted = updateQueue(project.paths.assets, (fresh) => {
    const entry = entryOf(fresh, current.id);
    entry.status = 'passed';
    entry.error = undefined;
    entry.note = `accepted attempt ${chosen.n}${note ? `: ${note}` : ''}`;
    return entry;
  });
  for (const line of clipAssetLines(await writeFiledClipAsset(project.paths.root, accepted), { kept: true })) log(line);
  return accepted;
}

// ---------------------------------------------------------------------------
// The asset path of a filed clip
// ---------------------------------------------------------------------------

/**
 * A clip was filed just now (a pass verdict, an accept, an item without a review target): storyboard.yaml names it as
 * what its shot plays. Nothing is written for an item that files no shot's clip. A storyboard that cannot take the
 * path never undoes the filing: the result says why, and `writeFiledClipAssets` writes it later.
 */
export async function writeFiledClipAsset(projectDir: string, entry: Pick<QueueEntry, 'id' | 'kind' | 'item' | 'review' | 'out'>): Promise<ClipAssetWrite[]> {
  const clip = shotClip(entry);
  return clip ? writeClipAssets(projectDir, [clip], { replace: true }) : [];
}

/**
 * Write the asset path of every clip the queue has filed and the storyboard does not name yet (`queue assets`, and
 * the end of every `queue run`): the repair of a project whose clips were filed without their paths. Only an empty
 * field is written, so a path set on purpose stays. `shots` limits it to the items of those shots.
 */
export async function writeFiledClipAssets(projectDir: string, options: { shots?: readonly string[] } = {}): Promise<ClipAssetWrite[]> {
  const project = await loadProject(projectDir);
  const scope = options.shots ? new Set(options.shots) : undefined;
  const clips = filedClips(loadQueue(project.paths.assets), (path) => existsSync(join(project.paths.root, path)));
  return writeClipAssets(
    project.paths.root,
    clips.filter((clip) => !scope || scope.has(clip.shot)),
  );
}

/**
 * A project's AI shots that would render the placeholder, sorted by what repairs them: the clip is filed but the
 * storyboard does not name it, no asset and no filed clip, or an asset that names a missing file.
 */
export function projectClipAssets(project: Pick<LoadedProject, 'storyboard' | 'paths'>): ClipAssetReport {
  const exists = (path: string) => existsSync(resolve(project.paths.root, path));
  let filed: FiledClip[] = [];
  try {
    filed = filedClips(loadQueue(project.paths.assets), exists);
  } catch {
    // A queue that cannot be read files nothing; the shots count as without a filed clip.
  }
  return clipAssetReport(clipAssetProblems(project.storyboard?.shots ?? [], exists), new Set(filed.map((clip) => clip.shot)));
}

/**
 * `validate`'s check of what the AI shots play. Once the assets stage is done, a shot that would render the
 * placeholder is refused, each message naming its shots and the step that repairs them. Before that only a filed
 * clip the storyboard does not name is worth a warning – the other AI shots have no clip yet – and it is returned.
 */
export function checkClipAssets(project: Pick<LoadedProject, 'storyboard' | 'paths' | 'state'>, cwd = process.cwd()): string[] {
  const report = projectClipAssets(project);
  const name = projectArgument(project.paths.root, cwd);
  if (project.state.stages.assets?.status !== 'done') return clipAssetMessages({ ...report, noAsset: [], missingFile: [] }, name);
  const count = clipAssetCount(report);
  if (count > 0) {
    throw new ValidationError(`The assets stage is done, but ${count} AI clip${count === 1 ? ' has' : 's have'} no file to play.`, clipAssetMessages(report, name));
  }
  return [];
}

export function dropItem(assetsDir: string, id: string): QueueEntry {
  return updateQueue(assetsDir, (queue) => {
    const entry = entryOf(queue, id);
    if (entry.status === 'generating' || entry.status === 'reviewing') throw new ValidationError(`${entry.id} is ${entry.status}; wait for it.`);
    queue.items.splice(queue.items.indexOf(entry), 1);
    return entry;
  });
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** Pending items that can never start: something they wait for needs a fix or failed. */
export function blockedBy(queue: Queue, entry: QueueEntry): string[] {
  return entry.after.filter((id) => {
    const dependency = queue.items.find((item) => item.id === id);
    return dependency !== undefined && (dependency.status === 'needs-fix' || dependency.status === 'error');
  });
}

function ready(queue: Queue, entry: QueueEntry): boolean {
  return entry.after.every((id) => {
    const dependency = queue.items.find((item) => item.id === id);
    return dependency === undefined || dependency.status === 'passed';
  });
}

export function formatQueue(queue: Queue): string {
  if (queue.items.length === 0) return 'The queue is empty.';
  const width = Math.max(...queue.items.map((entry) => entry.id.length));
  const lines = [...queue.items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((entry) => {
      const last = entry.attempts.at(-1);
      const blocked = entry.status === 'pending' ? blockedBy(queue, entry) : [];
      const detail =
        entry.status === 'needs-fix' || entry.status === 'error'
          ? [entry.note, entry.error, ...(last?.verdict === 'fail' ? (last.issues ?? []).filter((issue) => !/^\W*note\b/i.test(issue)) : [])]
              .filter(Boolean)
              .join(' | ')
          : blocked.length > 0
            ? `waits for ${blocked.join(', ')}`
            : (entry.note ?? '');
      const score = last?.score !== undefined ? String(last.score).padStart(2) : ' -';
      return `${entry.id.padEnd(width)}  ${entry.status.padEnd(10)}  a${entry.attempt}  ${score}  ${detail.slice(0, 400)}`.trimEnd();
    });
  const count = (status: QueueStatus) => queue.items.filter((entry) => entry.status === status).length;
  const summary = QUEUE_STATUSES.map((status) => [status, count(status)] as const)
    .filter(([, n]) => n > 0)
    .map(([status, n]) => `${n} ${status}`)
    .join(', ');
  return `${lines.join('\n')}\n${summary}`;
}

// ---------------------------------------------------------------------------
// Lock
// ---------------------------------------------------------------------------

function lockPath(assetsDir: string): string {
  return join(assetsDir, 'queue.lock');
}

/** The pid of a live `queue run` on this project, if any. */
export function runningPid(assetsDir: string): number | undefined {
  const path = lockPath(assetsDir);
  if (!existsSync(path)) return undefined;
  const pid = Number(readFileSync(path, 'utf8').trim());
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    process.kill(pid, 0);
    return pid;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

export interface Generated {
  /** The generated file (absolute). */
  file: string;
  seed?: number;
  provider: string;
  /** Resolution notes worth the queue log, e.g. the settings a camera shot's clip runs on. */
  notes?: string[];
}

export interface QueueDeps {
  /** Generate one item; default `runBatch` (estimate, budget, cache, manifest). */
  generate(project: LoadedProject, entry: QueueEntry): Promise<Generated>;
  /** Check a clip item before it is generated (ADR 0079); default `checkClip`. A check that cannot run throws. */
  check(project: LoadedProject, entry: QueueEntry): Promise<Pick<ClipCheck, 'verdict' | 'issues' | 'fix_prompt'> & { cached?: boolean }>;
  /** Review one attempt; default `reviewImage` (a clip by its frames). */
  review(project: LoadedProject, entry: QueueEntry, file: string, attempt: number): Promise<Pick<ImageVerdict, 'verdict' | 'score' | 'issues' | 'fix_prompt'>>;
  /** Write the last frame of a clip to `output`; default ffmpeg. */
  lastFrame(clip: string, output: string): Promise<unknown>;
  /** Restart the generation backend after a failed or hung generation; undefined when none is configured. */
  restart?: () => Promise<void>;
  /** The picture size of a generated clip; undefined when it cannot be read. Default ffprobe. */
  clipSize(file: string): { width: number; height: number } | undefined;
  log(line: string): void;
}

/** A clip under this share of the pixels its model promises took another route and is not filed. */
const SIZE_FLOOR = 0.6;

/** The output megapixels a model's params promise: `megapixels`, or a `node_inputs` key ending in `.megapixels`. */
export function promisedMegapixels(params: Record<string, unknown>): number | undefined {
  const nodeInputs = params.node_inputs;
  if (nodeInputs && typeof nodeInputs === 'object' && !Array.isArray(nodeInputs)) {
    for (const [key, value] of Object.entries(nodeInputs as Record<string, unknown>)) {
      if (/\.megapixels$/.test(key) && Number(value) > 0) return Number(value);
    }
  }
  const megapixels = Number(params.megapixels);
  return Number.isFinite(megapixels) && megapixels > 0 ? megapixels : undefined;
}

/**
 * Why a generated clip is too small for the model its item resolves to, or undefined when it fits. An item that
 * names its route – a camera shot on the reference route (ADR 0072) or a control video (ADR 0073) – runs another
 * graph on purpose and is not measured.
 */
export function clipSizeProblem(
  item: Record<string, unknown>,
  promised: number | undefined,
  size: { width: number; height: number } | undefined,
): string | undefined {
  if (promised === undefined || size === undefined) return undefined;
  if (item.control !== undefined) return undefined;
  if (item.cameraShot !== undefined && (item.operation === 'referenceToVideo' || item.operation === 'textToVideo')) return undefined;
  const actual = (size.width * size.height) / 1_000_000;
  if (actual >= promised * SIZE_FLOOR) return undefined;
  return (
    `the clip is ${size.width}x${size.height} (${actual.toFixed(2)} MP), but its model promises about ${promised} MP: ` +
    'it took another route; not filed. Check the model and the notes of the generation (`generate --dry-run`).'
  );
}

export interface QueueRunOptions {
  /** Attempts per item before it waits for the runner (the cloud fallback is the runner's call); default 3. */
  maxAttempts?: number;
  /** Reviews that run at once; default 2. */
  reviews?: number;
  /** Tries per generation when the backend fails; default 2. */
  tries?: number;
  /** Seconds after which a generation counts as hung; default 1500. */
  timeoutSeconds?: number;
  /**
   * Only the items of these shots (`entryShot`): the run stops when they are through and leaves every other item as
   * it is, so a runner works one asset package at a time.
   */
  shots?: string[];
  deps?: Partial<QueueDeps>;
}

export interface QueueRunResult {
  passed: string[];
  needsFix: string[];
  errors: string[];
  /** Pending items that wait for an item that needs a fix. */
  blocked: string[];
  /** Filed clips whose asset path could not be written to storyboard.yaml, one line each. */
  unwritten: string[];
}

/**
 * The batch item of a queue entry: its item with the entry's id, and the shot of its review target unless the item
 * names one, so a shot's `model_choice` applies (ADR 0060). A review target that is not a shot id (a hand-written
 * batch may name anything) is left out, and the item generates without a shot override.
 */
export function queueBatchItem(entry: Pick<QueueEntry, 'id' | 'item' | 'review'>): BatchItem {
  const reviewShot = entry.review?.shot;
  const shot = entry.item.shot === undefined && reviewShot && SHOT_ID.test(reviewShot) ? reviewShot : undefined;
  return BatchItemSchema.parse({ ...entry.item, id: entry.id, ...(shot ? { shot } : {}) });
}

/** The filed clip of the item a chained item chains from; an item that is not queued counts by its shot's file. */
function chainSource(project: LoadedProject, chainFrom: string): string {
  const from = loadQueue(project.paths.assets).items.find((item) => item.id === chainFrom);
  return resolveOut(project.paths.root, from?.out ?? `assets/clips/${chainFrom.replace(/^clip:/, '')}.mp4`);
}

/** The batch item of an entry with the clip it continues, when it is chained. */
function chainedItem(project: LoadedProject, entry: QueueEntry): BatchItem {
  return { ...queueBatchItem(entry), ...(entry.chainFrom ? { chainClip: chainSource(project, entry.chainFrom) } : {}) };
}

function defaultDeps(): QueueDeps {
  return {
    async generate(project, entry) {
      const item = chainedItem(project, entry);
      const fresh = await loadProject(project.paths.root);
      const [done] = await runBatch(projectTarget(fresh), [item], {
        ...(entry.provider ? { provider: entry.provider as ProviderKind } : {}),
        log: false,
      });
      const file = done?.upscaled ?? done?.result?.files[0];
      if (!file) throw new ValidationError(`${entry.id}: the generation returned no file.`);
      return {
        file,
        seed: done?.result?.seed,
        provider: done?.resolved.provider ?? 'unknown',
        ...(done?.resolved.notes?.length ? { notes: done.resolved.notes } : {}),
      };
    },
    async check(project, entry) {
      const fresh = await loadProject(project.paths.root);
      return checkClip(fresh, chainedItem(project, entry), { ...(entry.check?.skip ? { skip: entry.check.skip } : {}) });
    },
    review(project, entry, file, attempt) {
      const target = { shot: entry.review?.shot, ref: entry.review?.ref, attempt, focus: entry.focus };
      return reviewImage(project.paths.root, entry.kind === 'clip' ? { ...target, clip: file } : { ...target, images: [file] });
    },
    lastFrame: (clip, output) => clipFrame(clip, 'last', output),
    ...(comfyRestartCommand() ? { restart: () => comfyRestart() } : {}),
    clipSize(file) {
      try {
        const info = mediaInfo(file);
        return info.width && info.height ? { width: info.width, height: info.height } : undefined;
      } catch {
        return undefined;
      }
    },
    log: (line) => console.log(`${new Date().toTimeString().slice(0, 8)} ${line}`),
  };
}

class Timeout extends Error {}

function withTimeout<T>(promise: Promise<T>, seconds: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Timeout(`no result after ${seconds} s`)), seconds * 1000);
  });
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Work the queue until nothing can move: generate ready items in order, review
 * each result in the background, requeue failed images with the fix prompt.
 * Budget and credential problems stop the run; a single broken item does not.
 */
export async function runQueue(projectDir: string, options: QueueRunOptions = {}): Promise<QueueRunResult> {
  const project = await loadProject(projectDir);
  const assets = project.paths.assets;
  const deps: QueueDeps = { ...defaultDeps(), ...options.deps };
  const shots = shotModelChoices(project.storyboard, project.config.model_choice);
  const models = await loadModelsConfig();
  const maxAttempts = options.maxAttempts ?? 3;
  const maxReviews = Math.max(1, options.reviews ?? 2);
  const tries = Math.max(1, options.tries ?? 2);
  /**
   * When a generation counts as hung: `--timeout`, else 1500 s for an image and, for a clip, the time its length and
   * size allow (`generationTimeoutSeconds`) plus five minutes, so the provider's own timeout speaks first.
   */
  const timeoutOf = (entry: QueueEntry): number => {
    if (options.timeoutSeconds !== undefined) return options.timeoutSeconds;
    if (entry.kind !== 'clip') return 1500;
    let megapixels: number | undefined;
    try {
      const value = Number(itemModelParams(models, project.config, queueBatchItem(entry), entry.provider as ProviderKind | undefined, shots).megapixels);
      megapixels = Number.isFinite(value) && value > 0 ? value : undefined;
    } catch {
      megapixels = undefined;
    }
    const seconds = Number(entry.item.durationSeconds);
    return generationTimeoutSeconds(Number.isFinite(seconds) ? seconds : undefined, megapixels ?? 2) + 300;
  };
  const scope = options.shots ? new Set(options.shots) : undefined;
  const inScope = (entry: QueueEntry): boolean => {
    if (!scope) return true;
    const shot = entryShot(entry);
    return shot !== undefined && scope.has(shot);
  };

  const other = runningPid(assets);
  if (other && other !== process.pid) throw new ValidationError(`A queue run is already working on this project (pid ${other}). Follow it with \`queue wait\`.`);
  await ensureDir(assets);
  writeFileSync(lockPath(assets), String(process.pid));

  const reviews = new Map<string, Promise<void>>();
  const patch = (id: string, change: (entry: QueueEntry, queue: Queue) => void) =>
    updateQueue(assets, (queue) => {
      const entry = queue.items.find((item) => item.id === id);
      if (entry) change(entry, queue);
    });

  /**
   * The items whose clip this run filed without getting its path into storyboard.yaml; the end of the run tries
   * them again.
   */
  const unfiled = new Map<string, QueueEntry>();
  /**
   * The clip of `entry` is filed and recorded as passed: storyboard.yaml names it as what its shot plays. A storyboard
   * that cannot take the path never undoes the filing; the log says why.
   */
  const fileAsset = async (entry: QueueEntry): Promise<void> => {
    try {
      const written = await writeFiledClipAsset(project.paths.root, entry);
      if (written.some((result) => result.status === 'failed')) unfiled.set(entry.id, entry);
      else unfiled.delete(entry.id);
      for (const line of clipAssetLines(written, { kept: true })) deps.log(`asset ${line}`);
    } catch (error) {
      unfiled.set(entry.id, entry);
      deps.log(`asset ${entry.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const startReview = (entry: QueueEntry, attempt: QueueAttempt) => {
    const file = join(project.paths.root, attempt.file);
    const task = (async () => {
      try {
        const verdict = await deps.review(project, entry, file, attempt.n);
        const blocking = verdict.issues.filter((issue) => !/^\W*note\b/i.test(issue));
        if (verdict.verdict === 'pass') {
          const out = resolveOut(project.paths.root, entry.out, project.paths.series);
          await ensureDir(dirname(out));
          await copyFile(file, out);
        }
        patch(entry.id, (current, queue) => {
          const record = current.attempts.find((item) => item.n === attempt.n);
          if (record) Object.assign(record, { verdict: verdict.verdict, score: verdict.score, issues: verdict.issues, fix_prompt: verdict.fix_prompt });
          if (verdict.verdict === 'pass') {
            current.status = 'passed';
            current.note = undefined;
            deps.log(`pass  ${current.id} a${attempt.n} (${verdict.score}) -> ${current.out}`);
            return;
          }
          const fix = verdict.fix_prompt.trim();
          const canFix = current.kind === 'image' && fix !== '' && fix.toLowerCase() !== 'none';
          if (canFix && current.attempts.length < maxAttempts) {
            current.item.prompt = fix;
            current.item.seed = Number(current.item.seed ?? attempt.seed ?? stableSeed(current.id)) + 1;
            current.attempt = attempt.n + 1;
            current.focus = blocking.join('; ') || undefined;
            current.order = nextOrder(queue);
            current.status = 'pending';
            deps.log(`fail  ${current.id} a${attempt.n} (${verdict.score}): requeued as a${current.attempt} with the fix prompt`);
            return;
          }
          current.status = 'needs-fix';
          current.focus = blocking.join('; ') || undefined;
          current.note =
            current.kind === 'image'
              ? `${current.attempts.length} attempt(s) failed: one cloud attempt (queue retry --provider), a patch, or queue accept`
              : 'rewrite the prompt from the issues, then queue retry';
          deps.log(`fail  ${current.id} a${attempt.n} (${verdict.score}): needs a fix`);
        });
        if (verdict.verdict === 'pass') await fileAsset(entry);
      } catch (error) {
        patch(entry.id, (current) => {
          current.status = 'error';
          current.error = `review: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500);
        });
        deps.log(`error ${entry.id} a${attempt.n}: review failed (queue retry reviews it again)`);
      }
    })().finally(() => reviews.delete(entry.id));
    reviews.set(entry.id, task);
  };

  /** The provider of an item's next attempt; undefined for a malformed item, which its generation refuses. */
  const providerOf = (entry: QueueEntry): ProviderKind | undefined => {
    let item: BatchItem;
    try {
      item = queueBatchItem(entry);
    } catch {
      return undefined;
    }
    return itemProvider(models, project.config, item, entry.provider as ProviderKind | undefined, undefined, shots);
  };

  /** A chained clip starts on the last frame of the clip it chains from, its first reference. */
  const extractStart = async (entry: QueueEntry): Promise<void> => {
    if (!entry.chainFrom) return;
    const clip = chainSource(project, entry.chainFrom);
    if (!existsSync(clip)) throw new ValidationError(`${entry.id}: the clip it chains from is missing: ${relative(project.paths.root, clip)}`);
    const first = (entry.item.references as string[])[0]!;
    await deps.lastFrame(clip, resolve(project.paths.root, first));
  };

  // Clip Checks run beside the generation, so neither the GPU nor another ready item waits for one (ADR 0079).
  const checks = new Map<string, Promise<void>>();
  /** What was checked, by item id: a changed item is checked again. */
  const cleared = new Map<string, string>();
  const content = (entry: QueueEntry) => JSON.stringify([entry.item, entry.chainFrom, entry.provider]);
  const unchecked = (entry: QueueEntry): boolean => {
    if (entry.kind !== 'clip' || cleared.get(entry.id) === content(entry)) return false;
    const provider = providerOf(entry);
    return provider !== undefined && needsClipCheck(entry.item, provider);
  };

  const startCheck = (entry: QueueEntry): void => {
    const task = (async () => {
      deps.log(`check ${entry.id} a${entry.attempt}`);
      // An item changed or taken back while it was checked keeps its state; the run checks it again.
      const held = (change: (current: QueueEntry) => void) =>
        patch(entry.id, (current) => {
          if (current.status === 'pending' && content(current) === content(entry)) change(current);
        });
      try {
        await extractStart(entry);
        const check = await deps.check(project, entry);
        if (check.verdict !== 'fail') {
          cleared.set(entry.id, content(entry));
          deps.log(`check ${entry.id} a${entry.attempt}: ${check.verdict}${check.cached ? ' (unchanged since its last check)' : ''}`);
          return;
        }
        held((current) => {
          current.status = 'needs-fix';
          current.check = { failed: true };
          current.note = `clip check failed, not generated: ${clipCheckProblem(check)} | fix the item, then queue retry; the fix prompt is in clip-checks.jsonl`;
        });
        deps.log(`check ${entry.id} a${entry.attempt}: fail, not generated`);
      } catch (error) {
        held((current) => {
          current.status = 'error';
          current.error = `clip check could not run, not generated (queue retry checks it again): ${error instanceof Error ? error.message : String(error)}`.slice(0, 500);
          // Its attempt was not generated either, so a retry keeps the number.
          current.check = { ...current.check, failed: true };
        });
        deps.log(`error ${entry.id} a${entry.attempt}: clip check could not run, not generated`);
      }
    })().finally(() => {
      checks.delete(entry.id);
      startChecks();
    });
    checks.set(entry.id, task);
  };

  let ending = false;
  const startChecks = (): void => {
    if (ending) return;
    const queue = loadQueue(assets);
    const waiting = queue.items
      .filter((entry) => entry.status === 'pending' && inScope(entry) && ready(queue, entry) && !checks.has(entry.id) && unchecked(entry))
      .sort((a, b) => a.order - b.order);
    for (const entry of waiting.slice(0, CLIP_CHECKS_AT_ONCE - checks.size)) startCheck(entry);
  };

  const generate = async (entry: QueueEntry): Promise<void> => {
    patch(entry.id, (current) => {
      current.status = 'generating';
      current.error = undefined;
      current.check = undefined;
    });
    try {
      await extractStart(entry);
      // The restart command is the local ComfyUI's; the rented GPU has none (ST-075).
      const restart = providerOf(entry) === 'vast' ? undefined : deps.restart;
      let generated: Generated | undefined;
      let failure: unknown;
      for (let attempt = 1; attempt <= tries && !generated; attempt += 1) {
        try {
          deps.log(`gen   ${entry.id} a${entry.attempt}${attempt > 1 ? ` (try ${attempt})` : ''}`);
          generated = await withTimeout(deps.generate(project, entry), timeoutOf(entry));
        } catch (error) {
          if (error instanceof BudgetError || error instanceof ConfigError) throw error;
          // A malformed item fails the same way every time.
          if (error instanceof ValidationError || error instanceof z.ZodError) throw error;
          failure = error;
          deps.log(`      ${entry.id}: ${error instanceof Error ? error.message.slice(0, 300) : String(error)}`);
          if (attempt < tries && restart) await restart();
          else if (error instanceof Timeout && !restart) break;
        }
      }
      if (!generated) throw failure ?? new Error('generation failed');
      if (entry.kind === 'clip') {
        let promised: number | undefined;
        try {
          promised = promisedMegapixels(
            itemModelParams(models, project.config, queueBatchItem(entry), entry.provider as ProviderKind | undefined, shots),
          );
        } catch {
          promised = undefined;
        }
        const problem = clipSizeProblem(entry.item, promised, deps.clipSize(generated.file));
        if (problem) throw new ValidationError(problem);
      }
      for (const note of generated.notes ?? []) {
        // A note that names its item says why the item did not run as planned.
        if (note.startsWith('camera shot ') || note.startsWith('crash-zoom-') || note.startsWith(`${entry.id}: `)) deps.log(note);
      }

      const out = resolveOut(project.paths.root, entry.out, project.paths.series);
      const extension = extname(generated.file) || extname(out);
      // An attempt file the entry does not own – a Ripple's (ST-245) – keeps its verdict: the attempt moves past it.
      while (existsSync(attemptPath(out, entry.attempt, extension)) && !entry.attempts.some((item) => item.n === entry.attempt)) {
        entry.attempt += 1;
      }
      const attemptFile = attemptPath(out, entry.attempt, extension);
      await ensureDir(dirname(attemptFile));
      await copyFile(generated.file, attemptFile);
      const record: QueueAttempt = {
        n: entry.attempt,
        file: relative(project.paths.root, attemptFile),
        ...(generated.seed !== undefined ? { seed: generated.seed } : {}),
        provider: generated.provider,
      };
      if (!entry.review) {
        await ensureDir(dirname(out));
        await copyFile(generated.file, out);
      }
      patch(entry.id, (current) => {
        current.attempt = record.n;
        current.attempts = [...current.attempts.filter((item) => item.n !== record.n), record];
        current.provider = undefined;
        current.status = current.review ? 'reviewing' : 'passed';
      });
      if (entry.review) startReview(entry, record);
      else {
        deps.log(`done  ${entry.id} -> ${entry.out}`);
        await fileAsset(entry);
      }
    } catch (error) {
      if (error instanceof BudgetError || error instanceof ConfigError) {
        patch(entry.id, (current) => {
          current.status = 'pending';
        });
        // What failed underneath, e.g. the request a vanished rental did not answer.
        if (error.cause !== undefined) deps.log(`stop  ${entry.id}: ${error.cause instanceof Error ? error.cause.message.slice(0, 300) : String(error.cause)}`);
        throw error;
      }
      const message = error instanceof z.ZodError ? error.issues.map((issue) => issue.message).join('; ') : error instanceof Error ? error.message : String(error);
      patch(entry.id, (current) => {
        current.status = 'error';
        current.error = message.slice(0, 500);
      });
      deps.log(`error ${entry.id}: ${message.slice(0, 300)}`);
    }
  };

  try {
    // Left over from a killed run: generate again (the cache answers), review again.
    for (const entry of loadQueue(assets).items) {
      if (entry.status === 'generating') patch(entry.id, (current) => void (current.status = 'pending'));
    }
    for (;;) {
      const queue = loadQueue(assets);
      for (const entry of queue.items) {
        if (entry.status !== 'reviewing' || reviews.has(entry.id) || !inScope(entry)) continue;
        const last = entry.attempts.at(-1);
        if (!last) patch(entry.id, (current) => void (current.status = 'pending'));
        else if (reviews.size < maxReviews) startReview(entry, last);
      }
      startChecks();
      const next = queue.items
        .filter((entry) => entry.status === 'pending' && inScope(entry) && ready(queue, entry) && !unchecked(entry))
        .sort((a, b) => a.order - b.order)[0];
      if (next) {
        // Generation never waits for a review, unless too many are open already.
        while (reviews.size >= maxReviews + 2) await Promise.race(reviews.values());
        await generate(next);
        continue;
      }
      if (reviews.size + checks.size > 0) {
        await Promise.race([...reviews.values(), ...checks.values()]);
        continue;
      }
      if (queue.items.some((entry) => entry.status === 'reviewing' && inScope(entry))) continue;
      break;
    }
  } finally {
    ending = true;
    await Promise.allSettled([...reviews.values(), ...checks.values()]);
    rmSync(lockPath(assets), { force: true });
  }

  // Every clip the queue has filed for these shots is named in storyboard.yaml when the run ends: a path that failed
  // above is tried again, and one a run before this one left out is written now, so running a package again repairs it.
  const retried: ClipAssetWrite[] = [];
  for (const entry of unfiled.values()) {
    const current = loadQueue(assets).items.find((item) => item.id === entry.id);
    if (current?.status === 'passed') retried.push(...(await writeFiledClipAsset(project.paths.root, current)));
  }
  const repaired = await writeFiledClipAssets(project.paths.root, scope ? { shots: [...scope] } : {});
  const assetWrites = [...retried, ...repaired.filter((result) => !retried.some((known) => known.shot === result.shot))];
  for (const line of clipAssetLines(assetWrites)) deps.log(`asset ${line}`);

  const final = loadQueue(assets).items.filter(inScope);
  const ids = (status: QueueStatus) => final.filter((entry) => entry.status === status).map((entry) => entry.id);
  return {
    passed: ids('passed'),
    needsFix: ids('needs-fix'),
    errors: ids('error'),
    blocked: ids('pending'),
    unwritten: clipAssetLines(assetWrites.filter((result) => result.status === 'failed')),
  };
}

// ---------------------------------------------------------------------------
// Wait
// ---------------------------------------------------------------------------

export interface WaitResult {
  /** `needs-fix`/`error`: an item wants the runner. `finished`: no run is active. `timeout`: still running. */
  reason: 'needs-fix' | 'finished' | 'timeout';
  changes: string[];
}

/**
 * Block until the queue needs the runner: an item turned `needs-fix` or `error`,
 * the run ended, or the timeout passed. Replaces sleep loops around a background run.
 */
export async function waitForQueue(
  assetsDir: string,
  options: { timeoutSeconds?: number; pollMs?: number } = {},
): Promise<WaitResult> {
  const deadline = Date.now() + (options.timeoutSeconds ?? 540) * 1000;
  const snapshot = new Map(loadQueue(assetsDir).items.map((entry) => [entry.id, `${entry.status} a${entry.attempt}`]));
  const diff = () =>
    loadQueue(assetsDir)
      .items.filter((entry) => snapshot.get(entry.id) !== `${entry.status} a${entry.attempt}`)
      .map((entry) => `${entry.id}: ${snapshot.get(entry.id) ?? 'new'} -> ${entry.status} a${entry.attempt}`);
  const wantsRunner = () =>
    loadQueue(assetsDir).items.some(
      (entry) => (entry.status === 'needs-fix' || entry.status === 'error') && !snapshot.get(entry.id)?.startsWith(entry.status),
    );
  for (;;) {
    if (wantsRunner()) return { reason: 'needs-fix', changes: diff() };
    if (!runningPid(assetsDir)) return { reason: 'finished', changes: diff() };
    if (Date.now() >= deadline) return { reason: 'timeout', changes: diff() };
    await new Promise((resolvePromise) => setTimeout(resolvePromise, options.pollMs ?? 2000));
  }
}
