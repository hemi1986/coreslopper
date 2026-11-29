import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ConfigError,
  ValidationError,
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
import { StoryboardValidationError, validateProject } from './validate.js';

// The board's contact sheet (RM-ContactSheet, G-70): one card per shot of the
// resolved storyboard, in playing order, with the shot's keyframe from
// assets/keyframes/<shot>.png once it is filed. Built on every request, so a
// new keyframe shows after the user's refresh without a contact-sheet run.
// Read-only: validation runs without writing timing.effective.json.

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
  /**
   * The provider and model of each purpose the shot generates with (ADR 0060), resolved as a run resolves them
   * without `--provider`: keyframe and clip for an `ai-clip` or `mixed` shot, keyframe and lip-sync for a lip-sync
   * shot, none for motion and footage. `override`: the value is the shot's own `model_choice`.
   */
  models?: Partial<Record<ModelPurpose, CardModel>>;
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
  | { status: 'ok'; durationSeconds: number; cards: ContactSheetCard[] };

/** The keyframe a shot's card shows: `assets/keyframes/<shot>.png`, when it is a file. */
async function keyframe(projectDir: string, shot: string): Promise<ContactSheetCard['keyframe']> {
  const path = `assets/keyframes/${shot}.png`;
  const info = await stat(join(projectDir, path)).catch(() => undefined);
  return info?.isFile() ? { path, modified: info.mtime.toISOString() } : undefined;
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

function cardModels(shot: ResolvedShot, config: ProjectConfig, models: ModelsConfig): ContactSheetCard['models'] {
  const purposes = shotPurposes(shot);
  if (!purposes.length) return undefined;
  return Object.fromEntries(purposes.map((purpose) => [purpose, cardModel(purpose, shot, config, models)]));
}

export async function contactSheet(projectDir: string): Promise<ContactSheet> {
  const storyboardPath = projectPaths(projectDir).storyboard;
  if (!existsSync(storyboardPath)) return { status: 'none' };
  let shots: ResolvedShot[];
  let durationSeconds: number;
  let config: ProjectConfig;
  let models: ModelsConfig;
  try {
    const { project, resolved } = await validateProject(projectDir, { write: false });
    shots = resolved.shots;
    durationSeconds = resolved.durationSeconds;
    config = project.config;
    // validateProject has read config/models.yaml already, so it parses here.
    models = await loadModelsConfig();
  } catch (error) {
    const details = error instanceof ValidationError ? error.details : [];
    const message = (error as Error).message;
    // The storyboard's own checks, or storyboard.yaml that does not parse; anything else is the project around it.
    const scope = error instanceof StoryboardValidationError || message.includes(storyboardPath) ? 'storyboard' : 'project';
    return { status: 'invalid', scope, error: message, details };
  }
  const cards = await Promise.all(
    shots.map(async (shot): Promise<ContactSheetCard> => {
      const image = await keyframe(projectDir, shot.id);
      const named = cardModels(shot, config, models);
      return {
        id: shot.id,
        source: shot.source,
        section: shot.section,
        startSeconds: shot.startSeconds,
        endSeconds: shot.endSeconds,
        description: shot.description,
        ...(shot.text ? { text: shot.text } : {}),
        ...(image ? { keyframe: image } : {}),
        ...(named ? { models: named } : {}),
      };
    }),
  );
  return { status: 'ok', durationSeconds, cards };
}
