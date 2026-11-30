import { rm } from 'node:fs/promises';
import {
  ValidationError,
  hasPostCreditsScene,
  hashObject,
  loadProject,
  releaseStart,
  removePostCreditsScene as removeSceneStages,
  saveState,
  validateScript,
  writePostCreditsScene as writeSceneStages,
  POST_CREDITS_SCENE_ARTIFACT,
  type LoadedProject,
  type Script,
} from '@coreslopper/core';
import { loadStatus, withReleaseLock } from './release-records.js';
import { scriptCanon } from './script-canon.js';

// CMD-WritePostCreditsScene (ADR 0063): a music video's script.yaml is its
// post-credits scene. The hook validates every edit and records the scene in
// state.json; `post-credits remove` takes it away again.

/** What a post-credits scene is recorded by: its parsed script, so a comment or a reformat changes nothing. */
export function sceneHash(script: Script): string {
  return hashObject(script);
}

function assertMusicVideo(project: LoadedProject): void {
  if (project.config.kind !== 'music-video') {
    throw new ValidationError(`Only a music video has a post-credits scene; ${project.config.slug} is a ${project.config.kind}.`);
  }
}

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
  assertMusicVideo(project);
  if (!project.script) throw new ValidationError(`script.yaml is missing in ${projectDir}.`);
  const hash = sceneHash(project.script);
  if (project.state.artifacts[POST_CREDITS_SCENE_ARTIFACT] === hash) return { written: false };
  await assertReleaseNotStarted(project, hasPostCreditsScene(project.state) ? 'changed' : 'added');
  validateScript(project.script, await scriptCanon(project, project.script));
  writeSceneStages(project.state, hash);
  await saveState(project.paths.state, project.state);
  return { written: true };
}

/**
 * CMD-WritePostCreditsScene, removing: delete a music video's script.yaml and
 * take the scene's two stages out of the project; every stage from storyboard
 * on returns to pending (EVT-PostCreditsSceneRemoved). Refused once the
 * release has started. The scene's takes stay where they are.
 */
export async function removePostCreditsScene(projectDir: string): Promise<{ removed: boolean }> {
  const project = await loadProject(projectDir);
  assertMusicVideo(project);
  if (!project.script && !hasPostCreditsScene(project.state)) {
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
 * `validate`'s check of a music video's recorded post-credits scene: script.yaml
 * is there, is the scene the hook accepted, and still passes the checks of a
 * meme's script. A scene deleted by hand after the release started stays
 * recorded (`loadProject`), so its missing file is named here.
 */
export async function assertRecordedScene(project: LoadedProject): Promise<void> {
  if (project.config.kind !== 'music-video' || !hasPostCreditsScene(project.state)) return;
  if (!project.script) {
    throw new ValidationError(
      `script.yaml is missing in ${project.paths.root}, but the project has a post-credits scene and its release has started, so the scene can no longer be removed. Restore script.yaml.`,
    );
  }
  if (project.state.artifacts[POST_CREDITS_SCENE_ARTIFACT] !== sceneHash(project.script)) {
    throw new ValidationError(
      `script.yaml in ${project.paths.root} is not the post-credits scene the hook accepted. Change it until the hook accepts it, or restore it.`,
    );
  }
  validateScript(project.script, await scriptCanon(project, project.script));
}
