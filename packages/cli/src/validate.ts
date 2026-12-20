import {
  ValidationError,
  assertTimingMatchesScript,
  loadModelsConfig,
  modelCatalog,
  resolveModel,
  loadProject,
  resolveStoryboard,
  shortOpenerPolicy,
  validateScript,
  writeEffectiveTiming,
  type EpisodeContext,
  type LoadedProject,
  type ResolvedStoryboard,
  type State,
  type Storyboard,
  type ProjectConfig,
  type InkLyricsConfig,
  type TerminalRecording,
  kindProfile,
  isScriptedKind,
} from '@coreslopper/core';
import { existsSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { clipAssetMessages, clipAssetProblems, clipAssetReport, projectArgument } from './clip-assets.js';
import { scriptCanon, projectSoundCues } from './script-canon.js';
import { checkLottieFiles } from './lottie.js';
import { readInkLyrics } from './ink-lyrics.js';
import { checkLocalShotFiles, readLocalData } from './local-files.js';
import { assertRecordedScene } from './post-credits.js';
import { readTerminalRecordings } from './terminal-recordings.js';
import { loadMotionRegistry, type LoadedMotionRegistry } from './local-motion.js';

/** The assets stage has not ended: no entry yet, or pending, running or failed – neither done nor skipped (ST-153). */
function assetsPending(state: Pick<State, 'stages'>): boolean {
  const status = state.stages.assets?.status;
  return status === undefined || status === 'pending' || status === 'running' || status === 'failed';
}

/** state.json and project.yaml must agree on the project kind; a mismatch is an error, not a guess. */
export function assertKindMatches(state: Pick<State, 'kind'>, config: Pick<ProjectConfig, 'kind'>): void {
  const stateKind = state.kind ?? 'music-video';
  if (stateKind !== config.kind) {
    throw new ValidationError(
      `state.json is for a ${stateKind} project, but project.yaml says kind "${config.kind}". Fix project.yaml or recreate state.json.`,
    );
  }
}

/**
 * The episode checks: the canon is complete and belongs to the series named in
 * project.yaml, the script is valid against it, and timing was built from it.
 */
function validateEpisode(project: LoadedProject, lipsyncMaxDuration?: number): EpisodeContext {
  const { config, paths, series, sets, script, characters, effectiveTiming } = project;
  if (series && series.slug !== config.series) {
    throw new ValidationError(
      `${paths.seriesConfig} has slug "${series.slug}", but project.yaml names series "${config.series}".`,
    );
  }
  if (!sets) throw new ValidationError(`sets.yaml is missing in the series canon ${paths.series}.`);
  if (!characters) throw new ValidationError(`characters.yaml is missing in the series canon ${paths.series}.`);
  if (!script) throw new ValidationError(`script.yaml is missing in ${paths.root}. Finish the script stage first.`);
  validateScript(script, { characters, sets, language: config.release?.language });
  if (effectiveTiming) assertTimingMatchesScript(script, effectiveTiming);
  return { script, sets, lipsyncMaxDuration, lipsyncSecondsMax: series?.limits.lipsync_seconds_max };
}

/** A failure of the storyboard's own checks (`resolveStoryboard`), as opposed to the project around it. */
export class StoryboardValidationError extends ValidationError {}

export interface ValidatedProject {
  project: LoadedProject;
  resolved: ResolvedStoryboard;
  /** The prod kit's running lyrics (`ink-lyrics.yaml`), when the project has them. */
  inkLyrics?: InkLyricsConfig;
  /** The motion registry the storyboard was checked against. */
  motion: LoadedMotionRegistry;
  /** The project data files of the local motion kit that the project has, parsed, by key. */
  localData: Readonly<Record<string, unknown>>;
  /** The terminal recordings the Terminal shots play, checked, by their path as entered. */
  terminalRecordings: Readonly<Record<string, TerminalRecording>>;
}

/** `maxDuration` of the project's lip-sync model (ADR 0062), from config/models.yaml. */
async function lipsyncMaxDuration(config: ProjectConfig): Promise<number | undefined> {
  return resolveModel(modelCatalog(await loadModelsConfig()), { operation: 'lipsync', config }).maxDuration;
}

export async function validateProject(
  projectDir: string,
  options: { write?: boolean; /** Check this storyboard in place of storyboard.yaml on disk (a change not written yet). */ storyboard?: Storyboard } = {},
): Promise<ValidatedProject> {
  // First: a motion registry that is refused stops the run before any check.
  const motion = await loadMotionRegistry();
  const loaded = await loadProject(projectDir);
  const project = options.storyboard ? { ...loaded, storyboard: options.storyboard } : loaded;
  const { config, effectiveTiming, storyboard, style, characters, paths } = project;
  const episode = config.kind === 'episode';
  const canon = kindProfile(config.kind).canon === 'series' ? `the series canon ${paths.series}` : paths.root;

  assertKindMatches(project.state, config);
  const episodeContext = episode ? validateEpisode(project, await lipsyncMaxDuration(config)) : undefined;
  // A meme's script against the sound library and, once style-character wrote them, its own bibles (HS-262).
  // After that stage the bibles must exist, so every speaker and set is checked against them (ST-013).
  if (config.kind === 'meme' && project.state.stages['style-character']?.status === 'done') {
    if (!characters) throw new ValidationError(`characters.yaml is missing in ${paths.root}, but the style-character stage is done.`);
    if (!project.sets) throw new ValidationError(`sets.yaml is missing in ${paths.root}, but the style-character stage is done.`);
  }
  if (config.kind === 'meme' && project.script) validateScript(project.script, await scriptCanon(project, project.script));
  // A music video's post-credits scene is the one the hook recorded, checked like a meme's script (ADR 0063).
  await assertRecordedScene(project);
  // A meme's `cue` anchors resolve against the sound lines of its script and the cues in the library.
  const cues = await projectSoundCues(project);

  if (!effectiveTiming) {
    throw new ValidationError(
      `timing.json is missing in ${paths.root}. Run the ${isScriptedKind(config.kind) ? 'episode-track' : 'audio-analysis'} stage before validating the storyboard.`,
    );
  }
  if (!storyboard) throw new ValidationError(`storyboard.yaml is missing in ${paths.root}.`);
  if (!style) throw new ValidationError(`style.yaml is missing in ${canon}.`);
  if (!characters) throw new ValidationError(`characters.yaml is missing in ${canon}.`);

  const expectedSlug = basename(paths.root);
  if (config.slug !== expectedSlug) {
    throw new ValidationError(
      `project.yaml slug "${config.slug}" does not match the project folder "${expectedSlug}".`,
    );
  }

  if (Math.abs(project.state.budget.totalUsd - config.budget_usd) > 1e-9) {
    throw new ValidationError(
      `state.json budget (${project.state.budget.totalUsd}) does not match project.yaml budget_usd (${config.budget_usd}).`,
    );
  }

  let models: Awaited<ReturnType<typeof loadModelsConfig>>;
  try {
    models = await loadModelsConfig();
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new ValidationError('config/models.yaml is invalid', error.details);
    }
    throw error;
  }

  // A project that cuts Shorts and is released publicly marks three Short openers (ST-133).
  const shortOpeners = shortOpenerPolicy(config, effectiveTiming.audio.duration, project.state.stages.storyboard?.status);

  let resolved: ResolvedStoryboard;
  try {
    resolved = resolveStoryboard(
      storyboard,
      effectiveTiming,
      style,
      characters,
      config.formats.master.fps,
      1,
      {
        episode: episodeContext,
        sets: project.sets,
        cues,
        catalog: modelCatalog(models),
        motion: motion.manifest,
        ...(shortOpeners ? { shortOpeners } : {}),
        // A shot may name a planned component until the assets stage ends; a skipped stage has ended too (ST-153).
        ...(assetsPending(project.state) ? { assetsPending: true } : {}),
        // A music video's storyboard covers its post-credits scene too (ADR 0063).
        ...(project.postCreditsTiming && project.timing ? { songSeconds: project.timing.audio.duration } : {}),
      },
    );
  } catch (error) {
    if (error instanceof ValidationError) throw new StoryboardValidationError(error.message, error.details);
    throw error;
  }

  // The storyboard names files the project must hold: a LottieLayer's file and its provenance sidecar (ST-090), the
  // files in a local component's props (ADR 0065), and a Terminal shot's recording.
  let terminalRecordings: Record<string, TerminalRecording>;
  try {
    await checkLottieFiles(project);
    checkLocalShotFiles(paths.root, resolved.shots, motion.manifest);
    terminalRecordings = await readTerminalRecordings(paths.root, resolved);
  } catch (error) {
    if (error instanceof ValidationError) throw new StoryboardValidationError(error.message, error.details);
    throw error;
  }

  // Once the assets stage is done, an AI shot without a file to play is a defect: the render draws a placeholder for
  // it. A warning here, so the hook still takes a fix pass's new shot before its clip is filed; `validate` refuses it.
  if (project.state.stages.assets?.status === 'done') {
    const problems = clipAssetProblems(resolved.shots, (asset) => existsSync(resolve(paths.root, asset)));
    resolved.warnings.push(...clipAssetMessages(clipAssetReport(problems), projectArgument(paths.root)));
  }

  // The prod kit's running lyrics: hidden lines and the shots of `raise` and `shift` must exist.
  const inkLyrics = await readInkLyrics(project, effectiveTiming, resolved);

  const localData = await readLocalData(paths.root, motion.manifest);

  if (options.write !== false) {
    await writeEffectiveTiming(project);
  }

  return { project, resolved, motion, localData, terminalRecordings, ...(inkLyrics ? { inkLyrics } : {}) };
}
