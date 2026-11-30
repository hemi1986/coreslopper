import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import {
  ValidationError,
  assertMusicVideo,
  hasPostCreditsScene,
  loadProject,
  postCreditsIdClashes,
  postCreditsOverlaps,
  postCreditsSceneHash,
  readJsonFile,
  readSceneFile,
  releaseStart,
  removePostCreditsScene as removeSceneStages,
  saveState,
  validateScript,
  writePostCreditsScene as writeSceneStages,
  POST_CREDITS_SCENE_ARTIFACT,
  TimingSchema,
  type LoadedProject,
  type Timing,
} from '@coreslopper/core';
import { loadStatus, withReleaseLock } from './release-records.js';
import { scriptCanon } from './script-canon.js';

// CMD-WritePostCreditsScene (ADR 0063): a music video's script.yaml is its
// post-credits scene. The hook (`validate-file`) validates every edit and is a
// writer of state.json: it records an accepted scene there. `post-credits
// remove` takes the scene away again. Consumers see the scene as
// `LoadedProject.script` only while script.yaml is the recorded one.

/**
 * EVT-PostCreditsSceneRefused once the release has started – a done mark or a
 * live URL in the release status, read under its lock – for an added, changed
 * and removed scene alike (the rule of the release shape, ST-051).
 */
async function assertReleaseNotStarted(project: LoadedProject, change: string): Promise<void> {
  const status = await withReleaseLock(project.paths.root, () => loadStatus(project.paths.root));
  const start = releaseStart(status);
  if (start) {
    throw new ValidationError(
      `${project.config.slug}: the release has started (${start}), so the post-credits scene can no longer be ${change}. Restore script.yaml as it was.`,
    );
  }
}

/**
 * The hook's half of CMD-WritePostCreditsScene: check a music video's
 * script.yaml like a meme's script, refuse it once the release has started,
 * and record it. A new or changed scene gives the project the stages
 * voice-track and post-credits-track and returns every stage from storyboard
 * on to pending (EVT-PostCreditsSceneWritten); the scene the state already
 * records changes nothing. A refused scene leaves state.json as it was.
 */
export async function writePostCreditsScene(projectDir: string): Promise<{ written: boolean }> {
  const project = await loadProject(projectDir);
  assertMusicVideo(project.state);
  const script = await readSceneFile(project.paths);
  if (!script) throw new ValidationError(`script.yaml is missing in ${projectDir}.`);
  const hash = postCreditsSceneHash(script);
  if (project.state.artifacts[POST_CREDITS_SCENE_ARTIFACT] === hash) return { written: false };
  await assertReleaseNotStarted(project, hasPostCreditsScene(project.state) ? 'changed' : 'added');
  validateScript(script, await scriptCanon(project, script));
  writeSceneStages(project.state, hash);
  await saveState(project.paths.state, project.state);
  return { written: true };
}

/**
 * CMD-WritePostCreditsScene, removing: delete a music video's script.yaml and
 * take the scene's two stages out of the project; every stage from storyboard
 * on returns to pending (EVT-PostCreditsSceneRemoved). Refused once the
 * release has started. It also deletes a script.yaml the hook refused, even one
 * that fails the schema: it is the way out. The scene's takes stay where they are.
 */
export async function removePostCreditsScene(projectDir: string): Promise<{ removed: boolean }> {
  const project = await loadProject(projectDir);
  assertMusicVideo(project.state);
  if (!existsSync(project.paths.script) && !hasPostCreditsScene(project.state)) {
    // Nothing left to remove; a scene deleted by hand that the load noticed is saved now.
    await saveState(project.paths.state, project.state);
    return { removed: false };
  }
  await assertReleaseNotStarted(project, 'removed');
  await rm(project.paths.script, { force: true });
  removeSceneStages(project.state);
  await saveState(project.paths.state, project.state);
  return { removed: true };
}

/**
 * The song and its post-credits scene never overlap in the effective timing
 * (AGG-PostCreditsTrack): no section or line of the scene starts before the
 * song ends, and none of the song ends after it. Refused with the overlaps named.
 */
export function assertNoOverlap(effective: Timing, songDuration: number, scene: Pick<Timing, 'sections' | 'lines'>): void {
  const overlaps = postCreditsOverlaps(effective, songDuration, scene);
  if (overlaps.length > 0) {
    throw new ValidationError(
      'A timing override lets the song and the post-credits scene overlap; the scene starts where the song ends and never overlaps it. Change timing.overrides.json',
      overlaps,
    );
  }
}

/**
 * `validate`'s check of a music video's post-credits scene: a script.yaml on
 * disk is the scene the hook accepted, and a recorded scene has its script.yaml
 * and still passes the checks of a meme's script. A scene deleted by hand
 * after the release started stays recorded (`loadProject`), so its missing
 * file is named here. Overrides of the scene that wait for its next build are
 * named, not refused; an override of an id that is no section or line of the
 * song or of the scene is refused by name (the load leaves it out).
 */
export async function assertRecordedScene(project: LoadedProject): Promise<void> {
  if (project.config.kind !== 'music-video') return;
  if (project.unknownOverrides?.length) {
    throw new ValidationError(
      'timing.overrides.json moves ids that are no section or line of the song or of the post-credits scene; remove those overrides or give them an id of the effective timing',
      project.unknownOverrides.map((id) => `"${id}" is no section or line of the song or of the post-credits scene`),
    );
  }
  if (project.waitingSceneOverrides?.length) {
    console.warn(
      `! timing.overrides.json: overrides for the post-credits scene are not applied until post-credits-track builds its track: ${project.waitingSceneOverrides.join(', ')}`,
    );
  }
  const onDisk = existsSync(project.paths.script);
  if (onDisk && !project.script) {
    throw new ValidationError(
      `script.yaml in ${project.paths.root} is not accepted as the post-credits scene: the hook refused it or never checked it. Change it until the hook accepts it, restore the accepted scene, or run post-credits remove.`,
    );
  }
  if (!hasPostCreditsScene(project.state)) return;
  if (!project.script) {
    throw new ValidationError(
      `script.yaml is missing in ${project.paths.root}, but the project has a post-credits scene and its release has started, so the scene can no longer be removed. Restore script.yaml.`,
    );
  }
  validateScript(project.script, await scriptCanon(project, project.script));
  await assertSceneTiming(project);
}

/**
 * `validate`'s check of the post-credits track in the effective timing: a
 * track built from the recorded scene takes no id of the song's timing, and no
 * timing override lets the song and the scene overlap.
 */
async function assertSceneTiming(project: LoadedProject): Promise<void> {
  const { timing, effectiveTiming, postCreditsTiming, paths, state } = project;
  if (!timing) return;
  if (postCreditsTiming && effectiveTiming) {
    assertNoOverlap(effectiveTiming, timing.audio.duration, postCreditsTiming);
    return;
  }
  if (!existsSync(paths.postCreditsTiming)) return;
  const built = await readJsonFile(paths.postCreditsTiming, TimingSchema);
  if (built.meta.scene !== state.artifacts[POST_CREDITS_SCENE_ARTIFACT]) return;
  const clashes = postCreditsIdClashes(timing, built);
  if (clashes.length > 0) {
    throw new ValidationError(
      "The post-credits track takes ids of the song's timing, so it is no part of the video; give the scene its own ids and build its track again",
      clashes,
    );
  }
}
