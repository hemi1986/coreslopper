import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { isAbsolute, join } from 'node:path';
import {
  ConfigError,
  ValidationError,
  asErrorMessage,
  loadModelsConfig,
  projectPaths,
  providerForRole,
  resolveModelRole,
  rolePick,
  type ModelPurpose,
  type ModelsConfig,
  type ProjectConfig,
  type ResolvedShot,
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
import { assetGeneration, manifestLines, type ManifestLine, type UsedModel } from './board-manifest.js';
import { shotDraftCounts, shotRounds } from './board-shot-notes-file.js';
import type { RoundView } from './board-review.js';
import { StoryboardValidationError, validateProject } from './validate.js';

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
  /** The keyframe, relative to the project, served through the project file route. */
  keyframe?: { path: string; modified: string };
  /** The still of a motion, mixed or footage shot (ST-082): `review/stills/<shot>.png`, once a stills run wrote it. */
  still?: { path: string; modified: string };
  /** Why the shot's last still failed, until a run renders it: the first line, paths relative to the project. */
  stillError?: string;
  /**
   * The provider and model of each purpose the shot generates with (ADR 0060), resolved as a run resolves them
   * without `--provider`: keyframe and clip for an `ai-clip` or `mixed` shot, keyframe and lip-sync for a lip-sync
   * shot, none for motion and footage. `override`: the value is the shot's own `model_choice`.
   */
  models?: Partial<Record<ModelPurpose, CardModel>>;
  /**
   * The provider and model that made a purpose's asset (ST-093): the latest `assets/manifest.jsonl` line for the
   * shot's keyframe, or for its clip (clip and lip-sync). Only for the purposes in `models` whose asset exists and has
   * a line; the others show what `models` plans.
   */
  used?: Partial<Record<ModelPurpose, UsedModel>>;
  /** The shot's draft notes (ST-084), when it has any. */
  drafts?: number;
}

/** One purpose's model on a card; `model` is missing when config/models.yaml has none for the provider. */
export interface CardModel {
  provider: string;
  model?: string;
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

/** A motion, mixed or footage shot's still and the error of its last failed run. */
async function still(projectDir: string, shot: ResolvedShot): Promise<Pick<ContactSheetCard, 'still' | 'stillError'>> {
  if (!getsStill(shot.source)) return {};
  const image = await fileStamp(projectDir, stillPath(shot.id));
  // A current still outranks a leftover error of an earlier run.
  const current = image ? await stillCurrent(projectDir, shot) : false;
  const error = current ? '' : cardError(await readFile(join(projectDir, stillErrorPath(shot.id)), 'utf8').catch(() => ''), projectDir);
  return { ...(image ? { still: image } : {}), ...(error ? { stillError: error } : {}) };
}

/** The role a purpose resolves through when neither the shot nor the project picks it: the clip's tier is `quality`. */
const PURPOSE_ROLE: Record<ModelPurpose, string> = {
  keyframe: 'image.keyframe',
  clip: 'video.image_to_video.quality',
  lipsync: 'video.lipsync',
};

/** The purposes a shot generates with, in the order the card names them. */
function shotPurposes(shot: ResolvedShot): ModelPurpose[] {
  if (shot.source !== 'ai-clip' && shot.source !== 'mixed') return [];
  return shot.lipSync ? ['keyframe', 'lipsync'] : ['keyframe', 'clip'];
}

/** A purpose's model for a shot: the shot's override, else the project's choice, else the role at the project's provider. */
function cardModel(purpose: ModelPurpose, shot: ResolvedShot, config: ProjectConfig, models: ModelsConfig): CardModel {
  const role = PURPOSE_ROLE[purpose];
  const picked = rolePick(role, config.model_choice, { id: shot.id, choice: shot.model_choice });
  if (picked) return { provider: picked.pick.provider, model: picked.pick.model, override: picked.shot !== undefined };
  const provider = providerForRole(config, role);
  const base = models.roles[role];
  if (!base) return { provider, override: false };
  const value = config.models[role];
  const override = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  try {
    return { provider, model: resolveModelRole(base, provider, override, role).model, override: false };
  } catch (error) {
    // The role names no model for this provider; the run would stop on the same ConfigError.
    if (error instanceof ConfigError) return { provider, override: false };
    throw error;
  }
}

/** The asset a purpose's generation is filed at: the keyframe, or the shot's clip (its `asset`, else the queue's `out`). */
const purposeAsset = (purpose: ModelPurpose, shot: ResolvedShot): string =>
  purpose === 'keyframe' ? `assets/keyframes/${shot.id}.png` : shot.asset ?? `assets/clips/${shot.id}.mp4`;

async function usedModels(projectDir: string, shot: ResolvedShot, manifest: ManifestLine[]): Promise<ContactSheetCard['used']> {
  const found = await Promise.all(
    shotPurposes(shot).map(async (purpose) => [purpose, await assetGeneration(projectDir, purposeAsset(purpose, shot), manifest)] as const),
  );
  const used = found.filter((entry): entry is readonly [ModelPurpose, UsedModel] => entry[1] !== undefined);
  return used.length ? Object.fromEntries(used) : undefined;
}

function cardModels(shot: ResolvedShot, config: ProjectConfig, models: ModelsConfig): ContactSheetCard['models'] {
  const purposes = shotPurposes(shot);
  if (!purposes.length) return undefined;
  return Object.fromEntries(purposes.map((purpose) => [purpose, cardModel(purpose, shot, config, models)]));
}

/** A validated project's shots with what their cards need, or why it has no grid. */
export type SheetSource =
  | Exclude<ContactSheet, { status: 'ok' }>
  | { status: 'ok'; durationSeconds: number; shots: ResolvedShot[]; config: ProjectConfig; models: ModelsConfig };

/** Validate the project without writing, as the contact sheet and a shot's details read it. */
export async function sheetSource(projectDir: string): Promise<SheetSource> {
  const storyboardPath = projectPaths(projectDir).storyboard;
  if (!existsSync(storyboardPath)) return { status: 'none' };
  try {
    const { project, resolved } = await validateProject(projectDir, { write: false });
    // validateProject has read config/models.yaml already, so it parses here.
    const models = await loadModelsConfig();
    return { status: 'ok', durationSeconds: resolved.durationSeconds, shots: resolved.shots, config: project.config, models };
  } catch (error) {
    const details = error instanceof ValidationError ? error.details : [];
    const message = (error as Error).message;
    // The storyboard's own checks, or storyboard.yaml that does not parse; anything else is the project around it.
    const scope = error instanceof StoryboardValidationError || message.includes(storyboardPath) ? 'storyboard' : 'project';
    return { status: 'invalid', scope, error: message, details };
  }
}

/** One shot's card; `manifest`: the project's manifest lines, read here when the caller has none. */
export async function shotCard(
  projectDir: string,
  shot: ResolvedShot,
  config: ProjectConfig,
  models: ModelsConfig,
  manifest?: ManifestLine[],
): Promise<ContactSheetCard> {
  const image = await keyframe(projectDir, shot.id);
  const stills = await still(projectDir, shot);
  const named = cardModels(shot, config, models);
  const used = named ? await usedModels(projectDir, shot, manifest ?? (await manifestLines(projectDir))) : undefined;
  return {
    id: shot.id,
    source: shot.source,
    section: shot.section,
    startSeconds: shot.startSeconds,
    endSeconds: shot.endSeconds,
    description: shot.description,
    ...(shot.text ? { text: shot.text } : {}),
    ...(image ? { keyframe: image } : {}),
    ...stills,
    ...(named ? { models: named } : {}),
    ...(used ? { used } : {}),
  };
}

export async function contactSheet(projectDir: string): Promise<ContactSheet> {
  const source = await sheetSource(projectDir);
  if (source.status !== 'ok') return source;
  const drafts = await shotDraftCounts(projectDir);
  const manifest = await manifestLines(projectDir);
  const cards = await Promise.all(
    source.shots.map(async (shot) => {
      const card = await shotCard(projectDir, shot, source.config, source.models, manifest);
      return drafts[shot.id] ? { ...card, drafts: drafts[shot.id] } : card;
    }),
  );
  const { rounds, error } = await shotRounds(projectDir);
  // Only drafts on shots of the storyboard can be sent.
  const total = source.shots.reduce((sum, shot) => sum + (drafts[shot.id] ?? 0), 0);
  return { status: 'ok', durationSeconds: source.durationSeconds, cards, drafts: total, rounds, ...(error ? { roundsError: error } : {}) };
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
