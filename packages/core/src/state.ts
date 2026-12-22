import { BudgetError, ValidationError } from './errors.js';
import { isMusicVideoKind, kindProfile } from './kind-profile.js';
import {
  EPISODE_STAGES,
  MEME_MAX_SECONDS,
  MEME_STAGES,
  MUSIC_VIDEO_STAGES,
  STAGES,
  stageOf,
  type StageDefinition,
} from './stages.js';
import type { ProjectConfig, ProjectKind, State, StageState, StageStatus } from './schema.js';

// The stage lists live in stages.ts so that kind-profile.ts needs no import of this file.
export { EPISODE_STAGES, MEME_MAX_SECONDS, MEME_STAGES, MUSIC_VIDEO_STAGES, STAGES, type StageDefinition };


/** A music video's post-credits scene lasts at most this many seconds (ADR 0063). */
export const POST_CREDITS_MAX_SECONDS = 30;

/**
 * The two stages a music video has only while it has a post-credits scene
 * (ADR 0063): the scene's takes as for a meme, then its own track after the song.
 */
export const POST_CREDITS_STAGES: StageDefinition[] = [
  { ...stageOf(EPISODE_STAGES, 'voice-track'), label: 'Post-credits takes & ambience' },
  {
    id: 'post-credits-track',
    label: 'Post-credits track',
    skills: ['post-credits-track'],
    outputs: ['audio/post-credits.wav'],
    mechanical: true,
    interactive: false,
  },
];

/** The stages of a music video with a post-credits scene: the scene's two stages come between style-character and storyboard. */
export const MUSIC_VIDEO_POST_CREDITS_STAGES: StageDefinition[] = MUSIC_VIDEO_STAGES.flatMap((stage) =>
  stage.id === 'style-character' ? [stage, ...POST_CREDITS_STAGES] : [stage],
);

/**
 * The state.json artifact that records the accepted post-credits scene: the
 * hash of its parsed script.yaml. While it is there, the project has the
 * scene's two stages. Its writers, besides the CLI's `stage-*`: the hook
 * (`validate-file` on a music video's script.yaml), `post-credits remove`,
 * the release status write that saves a scene deleted by hand (ADR 0063), and
 * `migrate-spoken-text`, which carries the record over the key rename (ADR 0064).
 */
export const POST_CREDITS_SCENE_ARTIFACT = 'post-credits-scene:hash';

/**
 * A stage's outputs for a project: `{master}` becomes the master format ID
 * (`renders/16x9.mp4` for a 16:9 master) and `{slug}` the project slug.
 */
export function stageOutputs(
  stage: StageDefinition,
  config: Pick<ProjectConfig, 'slug' | 'formats'>,
): string[] {
  const master = config.formats.master.aspect.replace(':', 'x');
  return stage.outputs.map((output) => output.replaceAll('{master}', master).replaceAll('{slug}', config.slug));
}

/**
 * The stage list of a project kind. A missing kind means `music-video`; a
 * music video with a post-credits scene has the scene's two stages as well.
 */
export function stagesFor(kind: ProjectKind | undefined, options: { postCredits?: boolean } = {}): StageDefinition[] {
  const profile = kindProfile(kind);
  // Open point: the post-credits scene is an optional feature of the music video, not a profile property.
  if (options.postCredits && isMusicVideoKind(kind)) return MUSIC_VIDEO_POST_CREDITS_STAGES;
  return profile.stages;
}

/** Whether a project's state records an accepted post-credits scene; only a music video has one. */
export function hasPostCreditsScene(state: Pick<State, 'kind' | 'artifacts'>): boolean {
  return isMusicVideoKind(state.kind) && state.artifacts[POST_CREDITS_SCENE_ARTIFACT] !== undefined;
}

/** The stage list of one project: its kind's, with the post-credits stages while it has a scene. */
export function projectStages(state: Pick<State, 'kind' | 'artifacts'>): StageDefinition[] {
  return stagesFor(state.kind, { postCredits: hasPostCreditsScene(state) });
}

export const STAGE_IDS = STAGES.map((stage) => stage.id);

export function stageDefinition(id: string, kind?: ProjectKind): StageDefinition | undefined {
  return stagesFor(kind).find((stage) => stage.id === id);
}

export function createInitialState(config: ProjectConfig, workflowVersion: string): State {
  const now = new Date().toISOString();
  const list = stagesFor(config.kind);
  const stages: Record<string, StageState> = {};
  for (const stage of list) {
    stages[stage.id] = {
      status: 'pending',
      outputs: [],
      attempts: 0,
    };
  }
  return {
    version: 1,
    project: config.slug,
    kind: config.kind,
    workflowVersion,
    stage: list[0]!.id,
    status: 'pending',
    stages,
    budget: {
      totalUsd: config.budget_usd,
      spentUsd: 0,
      reservedUsd: 0,
    },
    artifacts: {},
    errors: [],
    updatedAt: now,
  };
}

/** Stages that existed before the song became a mandatory import. */
const RETIRED_STAGES = ['lyrics', 'song'];

/**
 * Bring a state file written by an older workflow up to the current stage
 * list: record the project kind when the file has none, add missing stages as
 * pending, drop retired ones, and treat a finished `song` stage as a finished
 * `setup`. A kind that is already recorded is never changed; `validate`
 * reports a mismatch with project.yaml.
 */
export function migrateState(state: State, config?: Pick<ProjectConfig, 'kind'>): State {
  if (state.kind === undefined && config) state.kind = config.kind;
  const list = projectStages(state);
  const songDone = state.stages.song?.status === 'done' || state.stages.song?.status === 'skipped';
  for (const stage of list) {
    if (state.stages[stage.id]) continue;
    state.stages[stage.id] =
      stage.id === 'setup' && songDone
        ? { status: 'done', outputs: state.stages.song?.outputs ?? [], attempts: 0 }
        : { status: 'pending', outputs: [], attempts: 0 };
  }
  for (const id of RETIRED_STAGES) delete state.stages[id];
  if (!list.some((stage) => stage.id === state.stage)) {
    state.stage = nextStage(state)?.id ?? list[list.length - 1]!.id;
  }
  return state;
}

export function nextStage(state: State): StageDefinition | undefined {
  return projectStages(state).find((stage) => {
    const status = state.stages[stage.id]?.status ?? 'pending';
    return status === 'pending' || status === 'failed';
  });
}

export function overallStatus(state: State): StageStatus {
  const statuses = projectStages(state).map((stage) => state.stages[stage.id]?.status ?? 'pending');
  if (statuses.some((status) => status === 'failed')) return 'failed';
  if (statuses.some((status) => status === 'running')) return 'running';
  if (statuses.every((status) => status === 'done' || status === 'skipped')) return 'done';
  return 'pending';
}

export function setStageRunning(state: State, stageId: string): State {
  const stage = state.stages[stageId];
  if (!stage) throw new Error(`Unknown stage "${stageId}".`);
  const now = new Date().toISOString();
  stage.status = 'running';
  stage.startedAt = now;
  stage.attempts += 1;
  state.stage = stageId;
  state.status = 'running';
  state.updatedAt = now;
  return state;
}

export function setStageDone(
  state: State,
  stageId: string,
  outputs: string[],
  inputHash?: string,
): State {
  const stage = state.stages[stageId];
  if (!stage) throw new Error(`Unknown stage "${stageId}".`);
  const now = new Date().toISOString();
  stage.status = 'done';
  stage.outputs = outputs;
  stage.finishedAt = now;
  if (inputHash) stage.inputHash = inputHash;
  delete stage.lastError;
  const next = nextStage(state);
  state.stage = next?.id ?? stageId;
  state.status = overallStatus(state);
  state.updatedAt = now;
  return state;
}

export function setStageFailed(state: State, stageId: string, error: string): State {
  const stage = state.stages[stageId];
  if (!stage) throw new Error(`Unknown stage "${stageId}".`);
  const now = new Date().toISOString();
  stage.status = 'failed';
  stage.lastError = error;
  stage.finishedAt = now;
  state.stage = stageId;
  state.status = 'failed';
  state.errors.push(error);
  state.updatedAt = now;
  return state;
}

export function setStageSkipped(state: State, stageId: string, reason?: string): State {
  const stage = state.stages[stageId];
  if (!stage) throw new Error(`Unknown stage "${stageId}".`);
  stage.status = 'skipped';
  if (reason) stage.lastError = reason;
  const next = nextStage(state);
  state.stage = next?.id ?? stageId;
  state.status = overallStatus(state);
  state.updatedAt = new Date().toISOString();
  return state;
}

export function resetStage(state: State, stageId: string): State {
  const stage = state.stages[stageId];
  if (!stage) throw new Error(`Unknown stage "${stageId}".`);
  stage.status = 'pending';
  stage.outputs = [];
  stage.attempts = 0;
  delete stage.inputHash;
  delete stage.lastError;
  delete stage.startedAt;
  delete stage.finishedAt;
  state.stage = stageId;
  state.status = overallStatus(state);
  state.updatedAt = new Date().toISOString();
  return state;
}

/** EVT-PostCreditsSceneRefused for a kind other than a music video: only a music video has a post-credits scene. */
export function assertMusicVideo(state: Pick<State, 'kind'>): void {
  const kind = state.kind ?? 'music-video';
  if (kind !== 'music-video') {
    throw new ValidationError(`Only a music video has a post-credits scene; this project is a ${kind}.`);
  }
}

/**
 * Return every stage from storyboard on to pending – a running one too – then
 * point the project at its next open stage. A stage the user skipped stays
 * skipped (user, 2026-11-30).
 */
function resetFromStoryboard(state: State): void {
  resetStagesFrom(state, 'storyboard');
}

/** Return `first` and every later stage to pending, as `resetFromStoryboard` does from the storyboard on. */
export function resetStagesFrom(state: State, first: string): void {
  const list = projectStages(state);
  const from = list.findIndex((stage) => stage.id === first);
  if (from < 0) throw new Error(`Unknown stage "${first}".`);
  for (const stage of list.slice(from)) {
    state.stages[stage.id] ??= { status: 'pending', outputs: [], attempts: 0 };
    if (state.stages[stage.id]!.status === 'skipped') continue;
    resetStage(state, stage.id);
  }
  state.stage = nextStage(state)?.id ?? list[list.length - 1]!.id;
  state.status = overallStatus(state);
}

/**
 * EVT-PostCreditsSceneWritten: a music video's script.yaml passed validation.
 * The project records the scene's hash and gains the stages voice-track and
 * post-credits-track; every stage from storyboard on returns to pending. A
 * changed scene also returns its own two stages to pending, so its takes and
 * track are made again (the cache keeps unchanged takes cheap). A stage the
 * user skipped stays skipped. The same scene again changes nothing. Returns
 * whether the state changed.
 */
export function writePostCreditsScene(state: State, sceneHash: string): boolean {
  assertMusicVideo(state);
  if (state.artifacts[POST_CREDITS_SCENE_ARTIFACT] === sceneHash) return false;
  state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = sceneHash;
  for (const stage of POST_CREDITS_STAGES) {
    // A skipped stage stays skipped (user, 2026-11-30).
    if (state.stages[stage.id]?.status === 'skipped') continue;
    state.stages[stage.id] = { status: 'pending', outputs: [], attempts: 0 };
  }
  resetFromStoryboard(state);
  return true;
}

/**
 * The recorded post-credits scene keeps being recorded under a new hash:
 * the same scene, hashed again after a rename of its keys (ADR 0064's
 * `text_de` → `text`). The record moves only while it is `from`, and no stage
 * returns to pending – the scene, its takes and its track did not change.
 * Returns whether the state changed.
 */
export function carryPostCreditsScene(state: State, from: string, to: string): boolean {
  if (from === to || state.artifacts[POST_CREDITS_SCENE_ARTIFACT] !== from) return false;
  state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = to;
  return true;
}

/**
 * EVT-PostCreditsSceneRemoved: the music video has no post-credits scene any
 * more. The scene's two stages leave the project, and every stage from
 * storyboard on returns to pending. Returns whether the state changed.
 */
export function removePostCreditsScene(state: State): boolean {
  assertMusicVideo(state);
  if (!hasPostCreditsScene(state)) return false;
  delete state.artifacts[POST_CREDITS_SCENE_ARTIFACT];
  for (const stage of POST_CREDITS_STAGES) delete state.stages[stage.id];
  resetFromStoryboard(state);
  return true;
}

/** The unspent, unreserved and uncommitted part of one budget. */
export function uncommittedBudget(
  totalUsd: number,
  spentUsd: number,
  committedUsd: number,
  reservedUsd = 0,
): number {
  return Math.max(0, Number((totalUsd - spentUsd - reservedUsd - committedUsd).toFixed(6)));
}

/**
 * The budget still free to spend: total minus spend, reservations, and money
 * already committed elsewhere in the same budget (a series' episode budgets).
 */
export function remainingBudget(state: Pick<State, 'budget'>, committedUsd = 0): number {
  return uncommittedBudget(state.budget.totalUsd, state.budget.spentUsd, committedUsd, state.budget.reservedUsd);
}

export function recordSpend<T extends Pick<State, 'budget' | 'updatedAt'>>(state: T, usd: number): T {
  if (usd < 0) throw new BudgetError('Spend must not be negative.');
  const next = state.budget.spentUsd + usd;
  if (next > state.budget.totalUsd + 1e-9) {
    throw new BudgetError(
      `Spend of $${usd.toFixed(2)} would exceed the project budget ($${state.budget.totalUsd.toFixed(2)}).`,
    );
  }
  state.budget.spentUsd = Number(next.toFixed(6));
  state.updatedAt = new Date().toISOString();
  return state;
}

export function stageTable(state: State): string[] {
  const rows = ['Stage                 Status    Attempts  Outputs'];
  for (const stage of projectStages(state)) {
    const current = state.stages[stage.id];
    const status = current?.status ?? 'pending';
    const attempts = current?.attempts ?? 0;
    const outputs = current?.outputs.length ? current.outputs.join(', ') : '-';
    rows.push(`${stage.id.padEnd(21)} ${status.padEnd(9)} ${String(attempts).padEnd(9)} ${outputs}`);
  }
  return rows;
}
