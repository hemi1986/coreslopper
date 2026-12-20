import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { isAbsolute, join } from 'node:path';
import {
  BLOCKOUT_FPS,
  BlockoutRenderRecordSchema,
  BlockoutSchema,
  ConfigError,
  ValidationError,
  WORLD_PLAN_VIEWER,
  asErrorMessage,
  effectiveShotChoice,
  boardServesFile,
  cameraShot as cameraShotBySlug,
  findCatalogModel,
  loadModelsConfig,
  modelCatalog,
  playedWorldClip,
  projectPaths,
  repoRoot,
  resolveOperation,
  resolvedModel,
  sha256,
  worldRenderState,
  type Blockout,
  type BlockoutRenderRecord,
  type ModelOperation,
  type ModelsConfig,
  type ProjectConfig,
  type ResolvedShot,
  type WorldRenderState,
} from '@coreslopper/core';
import { json } from './board-http.js';
import {
  cardError,
  getsStill,
  renderStills,
  stillCurrent,
  stillErrorPath,
  stillPath,
  stillShots,
  type StillsDeps,
} from './contact-sheet-stills.js';
import { blockoutPaths } from './blockout.js';
import { assetGeneration, manifestLines, type ManifestLine, type UsedModel } from './board-manifest.js';
import { shotDraftCounts, shotRounds } from './board-shot-notes-file.js';
import type { RoundView } from './board-review.js';
import { StoryboardValidationError, validateProject } from './validate.js';
import { gatherWorldRender, readWorldRenderRecord } from './world-render.js';

// The board's contact sheet (RM-ContactSheet, G-70): one card per shot of the
// resolved storyboard, in playing order, with the shot's keyframe from
// assets/keyframes/<shot>.png once it is filed, and a motion, mixed or footage
// shot's still from review/stills/<shot>.png once a stills run wrote it (ST-082).
// Built on every request, so a new keyframe or still shows after the user's
// refresh without a contact-sheet run. Read-only: validation runs without
// writing timing.effective.json.

export interface ContactSheetCard {
  id: string;
  source: ResolvedShot['source'];
  section: string;
  startSeconds: number;
  endSeconds: number;
  description: string;
  text?: string;
  /** The shot's camera shot of the shot library by name (ADR 0072), when it names one. */
  cameraShot?: string;
  /** A hard shot (on the project's hard pick), with its reason when the storyboard gives one. */
  hard?: { reason?: string };
  /** The keyframe, relative to the project, served through the project file route. */
  keyframe?: { path: string; modified: string };
  /** The shot's guide frames (ST-238) in storyboard order, only when the shot has any. */
  guideFrames?: CardGuideFrame[];
  /** The still of a motion, mixed or footage shot (ST-082): `review/stills/<shot>.png`, once a stills run wrote it. */
  still?: { path: string; modified: string };
  /** Why the shot's last still failed, until a run renders it: the first line, paths relative to the project. */
  stillError?: string;
  /**
   * The provider and model of each group the shot generates with (ADR 0062), resolved as a run resolves them
   * without `--provider`: image (its keyframe: an edit when the shot has references) and video for an `ai-clip` or
   * `mixed` shot, image and lip-sync for a lip-sync shot, none for motion and footage. `override`: the shot's own
   * `model_choice` decided it.
   */
  models?: Partial<Record<CardGroup, CardModel>>;
  /**
   * The provider and model that made a group's asset (ST-093): the latest `assets/manifest.jsonl` line for the
   * shot's keyframe, or for its clip (video and lip-sync). Only for the groups in `models` whose asset exists and has
   * a line; the others show what `models` plans.
   */
  used?: Partial<Record<CardGroup, UsedModel>>;
  /** The shot's draft notes (ST-084), when it has any. */
  drafts?: number;
  /** The shot plays in a section of the music video's post-credits scene (ADR 0063): the sheet groups it under its heading. */
  postCredits?: true;
  /** The shot is a Short opener (`shortOpener: true`, ADR 0066): its tile carries the mark "Short opener". */
  shortOpener?: true;
  /** The shot's blockout (ST-228), only when the shot plans one (`blockout: true`). */
  blockout?: CardBlockout;
  /** Only on a world shot (ST-269). */
  world?: CardWorld;
}

/** A world shot on its card: which set world it comes from, and whether what is shown is the final picture. */
export interface CardWorld {
  /** The set's name. */
  setName: string;
  /** The state of the production's world render (`worldRenderState`, ST-261): the same on every world shot. */
  state: WorldRenderState;
  /** The clip the master format plays (`playedWorldClip`), when there is one. */
  clip?: { path: string; modified: string };
}

/** What the cards of a production's world shots share. */
export interface WorldSheet {
  state: WorldRenderState;
  /** The sets' names by id. */
  setNames: ReadonlyMap<string, string>;
}

/** A guide frame on its card (ST-238); `image` is missing until it is filed. */
export interface CardGuideFrame {
  /** Seconds after the shot's start. */
  afterStartSeconds: number;
  image?: { path: string; modified: string };
}

/** A shot's blockout on its card (ST-228): from its render record, current while file hash and cast match. */
export type CardBlockout =
  | { status: 'not-rendered' }
  | { status: 'changed' }
  | {
      status: 'current';
      preview: { path: string; modified: string };
      control: { path: string; modified: string };
      controlType: Blockout['control']['type'];
      /** The preview's middle frame, in seconds. */
      middleSeconds: number;
    };

/** The groups a card names a model for: the keyframe's, the clip's, the lip-sync's. */
export type CardGroup = 'image' | 'video' | 'lipsync';

/**
 * One group's model on a card: the provider, the catalog model's id and label, and the operation it runs. `model`
 * is missing when nothing in config/models.yaml can run it there; the run would stop on the same ConfigError.
 */
export interface CardModel {
  provider: string;
  model?: string;
  /** The model's preset the shot runs with, for a model that has presets. */
  preset?: string;
  label?: string;
  operation: ModelOperation;
  override: boolean;
}

export type ContactSheet =
  | { status: 'none' }
  /** `scope`: whether the storyboard itself failed, or the project around it (project.yaml, timing, bibles, config). */
  | { status: 'invalid'; scope: 'storyboard' | 'project'; error: string; details: string[] }
  | {
      status: 'ok';
      durationSeconds: number;
      cards: ContactSheetCard[];
      /** Every draft shot note on a shot of the storyboard (ST-085): what "Send to agent" sends. */
      drafts: number;
      /** The contact sheet's review rounds with their replies, oldest first; `roundsError` when a round file is broken. */
      rounds: RoundView[];
      roundsError?: string;
      /** The shots' plan viewer is there (`review/worlds/shots.html`): the tab links it (HS-309). */
      worldPlan?: true;
    };

/**
 * A project file with its modification time, when it is a file inside the project: a path that is absolute or has a
 * `..` or dot segment is left out, as the board's file route refuses it.
 */
export async function fileStamp(projectDir: string, path: string): Promise<{ path: string; modified: string } | undefined> {
  if (isAbsolute(path) || path.split(/[\\/]/).some((part) => part === '..' || part.startsWith('.'))) return undefined;
  const info = await stat(join(projectDir, path)).catch(() => undefined);
  return info?.isFile() ? { path, modified: info.mtime.toISOString() } : undefined;
}

/** The keyframe a shot's card shows: `assets/keyframes/<shot>.png`, when it is a file. */
const keyframe = (projectDir: string, shot: string) => fileStamp(projectDir, `assets/keyframes/${shot}.png`);

/** A shot's guide frames, each with `assets/keyframes/<shot>.guide-<n>.png` (numbered from 1) once that is a file. */
async function cardGuideFrames(projectDir: string, shot: ResolvedShot): Promise<CardGuideFrame[] | undefined> {
  if (!shot.guideFrames) return undefined;
  return Promise.all(
    shot.guideFrames.map(async ({ afterStartSeconds }, index) => {
      const image = await fileStamp(projectDir, `assets/keyframes/${shot.id}.guide-${index + 1}.png`);
      return { afterStartSeconds, ...(image ? { image } : {}) };
    }),
  );
}

/**
 * A shot's blockout state (ST-228) from `assets/blockouts/<shot>.render.json`: no (valid) record is not rendered; a
 * blockout file whose hash or characters differ from the record is changed; otherwise current, with the preview and
 * the control video of the blockout's type (depth the depth video, pose the preview, ADR 0074).
 */
async function shotBlockout(projectDir: string, shot: ResolvedShot): Promise<CardBlockout | undefined> {
  if (shot.blockout !== true) return undefined;
  const paths = blockoutPaths(projectDir, shot.id);
  const rawRecord = await readFile(paths.record, 'utf8').catch(() => undefined);
  if (rawRecord === undefined) return { status: 'not-rendered' };
  let record: BlockoutRenderRecord;
  try {
    record = BlockoutRenderRecordSchema.parse(JSON.parse(rawRecord));
  } catch {
    return { status: 'not-rendered' };
  }
  if (record.shot !== shot.id || !boardServesFile('project', record.preview) || !boardServesFile('project', record.depth)) {
    return { status: 'not-rendered' };
  }
  const rawBlockout = await readFile(paths.file).catch(() => undefined);
  if (rawBlockout === undefined || sha256(rawBlockout) !== record.blockoutHash) return { status: 'changed' };
  const characters = [...new Set(shot.refs.characters)];
  if (characters.length !== record.characters.length || characters.some((character, index) => character !== record.characters[index])) {
    return { status: 'changed' };
  }
  let blockout: Blockout;
  try {
    blockout = BlockoutSchema.parse(JSON.parse(rawBlockout.toString('utf8')));
  } catch {
    return { status: 'changed' };
  }
  const preview = await fileStamp(projectDir, record.preview);
  const control = await fileStamp(projectDir, blockout.control.type === 'pose' ? record.preview : record.depth);
  if (!preview || !control) return { status: 'not-rendered' };
  return {
    status: 'current',
    preview,
    control,
    controlType: blockout.control.type,
    middleSeconds: Math.floor(record.frames / 2) / BLOCKOUT_FPS,
  };
}

/** A motion, mixed or footage shot's still and the error of its last failed run. */
async function still(projectDir: string, shot: ResolvedShot): Promise<Pick<ContactSheetCard, 'still' | 'stillError'>> {
  if (!getsStill(shot.source)) return {};
  const image = await fileStamp(projectDir, stillPath(shot.id));
  // A current still outranks a leftover error of an earlier run.
  const current = image ? await stillCurrent(projectDir, shot) : false;
  const error = current ? '' : cardError(await readFile(join(projectDir, stillErrorPath(shot.id)), 'utf8').catch(() => ''), projectDir);
  return { ...(image ? { still: image } : {}), ...(error ? { stillError: error } : {}) };
}

/** Whether a shot's keyframe is an edit: it starts from a plate or carries character, state, or prop images (`shotReferences`). */
function keyframeEdits(shot: ResolvedShot): boolean {
  const refs = shot.refs;
  return Boolean(refs.plate) || refs.characters.length + refs.props.length + Object.keys(refs.states).length > 0;
}

/** The operation a card group runs for a shot. */
function groupOperation(group: CardGroup, shot: ResolvedShot): ModelOperation {
  if (group === 'image') return keyframeEdits(shot) ? 'image_edit' : 'text_to_image';
  return group === 'video' ? 'image_to_video' : 'lipsync';
}

/** The groups a shot generates with, in the order the card names them. */
function shotGroups(shot: ResolvedShot): CardGroup[] {
  if (shot.source !== 'ai-clip' && shot.source !== 'mixed') return [];
  return shot.lipSync ? ['image', 'lipsync'] : ['image', 'video'];
}

/** A group's model for a shot, as a run resolves it (ADR 0062). */
function cardModel(group: CardGroup, shot: ResolvedShot, config: ProjectConfig, models: ModelsConfig): CardModel {
  const operation = groupOperation(group, shot);
  try {
    const resolution = resolveOperation(modelCatalog(models), { operation, config, shot: { id: shot.id, choice: effectiveShotChoice(shot, config.model_choice) } });
    return {
      provider: resolution.provider,
      model: resolution.model.id,
      ...(resolution.preset ? { preset: resolution.preset } : {}),
      label: resolvedModel(resolution).label,
      operation,
      override: resolution.shot !== undefined,
    };
  } catch (error) {
    if (error instanceof ConfigError) return { provider: config.providers[group === 'lipsync' ? 'video' : group], operation, override: false };
    throw error;
  }
}

/** The asset a group's generation is filed at: the keyframe, or the shot's clip (its `asset`, else the queue's `out`). */
const groupAsset = (group: CardGroup, shot: ResolvedShot): string =>
  group === 'image' ? `assets/keyframes/${shot.id}.png` : shot.asset ?? `assets/clips/${shot.id}.mp4`;

async function usedModels(
  projectDir: string,
  shot: ResolvedShot,
  manifest: ManifestLine[],
  models: ModelsConfig,
): Promise<ContactSheetCard['used']> {
  const catalog = modelCatalog(models);
  const found = await Promise.all(
    shotGroups(shot).map(async (group) => [group, await assetGeneration(projectDir, groupAsset(group, shot), manifest)] as const),
  );
  const used = found
    .filter((entry): entry is readonly [CardGroup, UsedModel] => entry[1] !== undefined)
    .map(([group, line]) => {
      // The manifest records the slug or workflow; the card names the catalog model it belongs to.
      const model = findCatalogModel(catalog, line.provider, line.model);
      return [group, model ? { ...line, label: model.label } : line] as const;
    });
  return used.length ? Object.fromEntries(used) : undefined;
}

function cardModels(shot: ResolvedShot, config: ProjectConfig, models: ModelsConfig): ContactSheetCard['models'] {
  const groups = shotGroups(shot);
  if (!groups.length) return undefined;
  return Object.fromEntries(groups.map((group) => [group, cardModel(group, shot, config, models)]));
}

/** A validated project's shots with what their cards need, or why it has no grid. */
export type SheetSource =
  | Exclude<ContactSheet, { status: 'ok' }>
  | {
      status: 'ok';
      durationSeconds: number;
      shots: ResolvedShot[];
      config: ProjectConfig;
      models: ModelsConfig;
      /** The section ids of a music video's built post-credits track; empty without one. */
      sceneSections: ReadonlySet<string>;
      /** The sets' names by id. */
      setNames: ReadonlyMap<string, string>;
    };

/** Validate the project without writing, as the contact sheet and a shot's details read it. */
export async function sheetSource(projectDir: string): Promise<SheetSource> {
  const storyboardPath = projectPaths(projectDir).storyboard;
  if (!existsSync(storyboardPath)) return { status: 'none' };
  try {
    const { project, resolved } = await validateProject(projectDir, { write: false });
    // validateProject has read config/models.yaml already, so it parses here.
    const models = await loadModelsConfig();
    const sceneSections = new Set(project.postCreditsTiming?.sections.map((section) => section.id) ?? []);
    const setNames = new Map(project.sets?.sets.map((set) => [set.id, set.name]) ?? []);
    return { status: 'ok', durationSeconds: resolved.durationSeconds, shots: resolved.shots, config: project.config, models, sceneSections, setNames };
  } catch (error) {
    const details = error instanceof ValidationError ? error.details : [];
    const message = (error as Error).message;
    // The storyboard's own checks, or storyboard.yaml that does not parse; anything else is the project around it.
    const scope = error instanceof StoryboardValidationError || message.includes(storyboardPath) ? 'storyboard' : 'project';
    return { status: 'invalid', scope, error: message, details };
  }
}

/**
 * What a production's world shots share, or nothing when `shots` holds none. The state is that of ST-261's function;
 * when what a world render would be rendered from cannot be read, the function is asked without it, as for inputs that
 * do not check. `root`: the workspace whose final quality counts, default the one around the working directory.
 */
export async function worldSheet(
  projectDir: string,
  source: Pick<Extract<SheetSource, { status: 'ok' }>, 'shots' | 'setNames'>,
  root?: string,
): Promise<WorldSheet | undefined> {
  if (!source.shots.some((shot) => shot.source === 'world')) return undefined;
  const inputs = await Promise.resolve()
    .then(() => gatherWorldRender(root ?? repoRoot(), projectDir))
    .then(
      (gathered) => gathered.inputs,
      () => undefined,
    );
  const hasClip = (file: string) => existsSync(join(projectDir, file));
  return { state: worldRenderState(readWorldRenderRecord(projectDir), inputs, hasClip), setNames: source.setNames };
}

/** A world shot's part of its card. */
async function cardWorld(projectDir: string, shot: ResolvedShot, config: ProjectConfig, world: WorldSheet): Promise<CardWorld> {
  const set = shot.refs.sets[0] ?? '';
  const played = playedWorldClip(shot.id, config.formats.master, (file) => existsSync(join(projectDir, file)));
  const clip = played ? await fileStamp(projectDir, played) : undefined;
  return { setName: world.setNames.get(set) ?? set, state: world.state, ...(clip ? { clip } : {}) };
}

/**
 * One shot's card; `manifest`: the project's manifest lines, read here when the caller has none. `world`: what a world
 * shot's card says about its world (`worldSheet`); without it the card has no `world`.
 */
export async function shotCard(
  projectDir: string,
  shot: ResolvedShot,
  config: ProjectConfig,
  models: ModelsConfig,
  manifest?: ManifestLine[],
  world?: WorldSheet,
): Promise<ContactSheetCard> {
  // A world shot has no keyframe: one left from the source it had before is not its picture.
  const image = shot.source === 'world' ? undefined : await keyframe(projectDir, shot.id);
  const guideFrames = await cardGuideFrames(projectDir, shot);
  const blockout = await shotBlockout(projectDir, shot);
  const stills = await still(projectDir, shot);
  const named = cardModels(shot, config, models);
  const used = named ? await usedModels(projectDir, shot, manifest ?? (await manifestLines(projectDir)), models) : undefined;
  const camera = shot.cameraShot === undefined ? undefined : cameraShotBySlug(shot.cameraShot);
  return {
    id: shot.id,
    source: shot.source,
    section: shot.section,
    startSeconds: shot.startSeconds,
    endSeconds: shot.endSeconds,
    description: shot.description,
    ...(shot.text ? { text: shot.text } : {}),
    ...(camera ? { cameraShot: camera.name } : {}),
    ...(shot.hard ? { hard: shot.hard_reason ? { reason: shot.hard_reason } : {} } : {}),
    ...(image ? { keyframe: image } : {}),
    ...(guideFrames ? { guideFrames } : {}),
    ...stills,
    ...(blockout ? { blockout } : {}),
    ...(named ? { models: named } : {}),
    ...(used ? { used } : {}),
    ...(shot.source === 'world' && world ? { world: await cardWorld(projectDir, shot, config, world) } : {}),
  };
}

export async function contactSheet(projectDir: string, root?: string): Promise<ContactSheet> {
  const source = await sheetSource(projectDir);
  if (source.status !== 'ok') return source;
  const drafts = await shotDraftCounts(projectDir);
  const manifest = await manifestLines(projectDir);
  const world = await worldSheet(projectDir, source, root);
  const cards = await Promise.all(
    source.shots.map(async (shot) => {
      const card = await shotCard(projectDir, shot, source.config, source.models, manifest, world);
      return {
        ...card,
        ...(drafts[shot.id] ? { drafts: drafts[shot.id] } : {}),
        ...(shot.shortOpener ? { shortOpener: true as const } : {}),
        ...(source.sceneSections.has(shot.section) ? { postCredits: true as const } : {}),
      };
    }),
  );
  const { rounds, error } = await shotRounds(projectDir);
  // Only drafts on shots of the storyboard can be sent.
  const total = source.shots.reduce((sum, shot) => sum + (drafts[shot.id] ?? 0), 0);
  const worldPlan = await fileStamp(projectDir, WORLD_PLAN_VIEWER);
  return {
    status: 'ok',
    durationSeconds: source.durationSeconds,
    cards,
    drafts: total,
    rounds,
    ...(error ? { roundsError: error } : {}),
    ...(worldPlan ? { worldPlan: true as const } : {}),
  };
}

/**
 * POST /api/production/projects/<slug>/contact-sheet/stills (ST-082): render the missing and outdated stills, the
 * progress streaming as the answer, one JSON object per line – `{"shot","status","error"?}` per shot, then
 * `{"done":{rendered,current,failed}}`, or a last `{"error"}` line. An invalid project is refused with a 400 before
 * the stream starts; a run already going for the project is a 200 stream whose only line is that `{"error"}`. The user
 * refreshes to see the stills (ADR 0049).
 */
export async function stillsRoute(res: ServerResponse, projectDir: string, root: string, deps?: StillsDeps): Promise<void> {
  let shots: ResolvedShot[];
  try {
    shots = await stillShots(projectDir);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    json(res, { error: asErrorMessage(error) }, 400);
    return;
  }
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
  const line = (value: object) => res.write(`${JSON.stringify(value)}\n`);
  try {
    const done = await renderStills(projectDir, { shots, root, ...(deps ? { deps } : {}), progress: line });
    line({ done });
  } catch (error) {
    line({ error: cardError(asErrorMessage(error), projectDir) });
  }
  res.end();
}
