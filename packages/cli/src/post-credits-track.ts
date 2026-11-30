import { rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  POST_CREDITS_MAX_SECONDS,
  POST_CREDITS_SCENE_ARTIFACT,
  ValidationError,
  assertMusicVideo,
  loadDefaults,
  loadProject,
  mergeSplitOverrides,
  mergeTiming,
  placeLines,
  postCreditsSceneIds,
  projectAudioPath,
  validateScript,
  splitOverrides,
  withPostCredits,
  writeJsonAtomic,
  type Line,
  type Section,
  type Timing,
} from '@coreslopper/core';
import { checkTakes, measureLoudness, mixScriptTrack, type ScriptedProject } from './episode-track.js';
import { assertNoOverlap } from './post-credits.js';
import { projectLibrarySounds, scriptCanon } from './script-canon.js';

const SAMPLE_RATE = 48_000;
const ENERGY_HOP = 512;
/** The post-credits track and the folder of its speaker stems, apart from the song's audio and stems. */
export const POST_CREDITS_WAV = 'audio/post-credits.wav';
export const POST_CREDITS_STEMS = 'audio/stems/post-credits';

/** A loudness reading, or null for silence, which has none. */
const measured = (value: number): number | null => (Number.isFinite(value) ? value : null);

/** A music video with a recorded post-credits scene and an analysed song. */
function requireScene(project: Awaited<ReturnType<typeof loadProject>>): ScriptedProject & { timing: Timing } {
  assertMusicVideo(project.state);
  const { script, timing, paths } = project;
  if (!script) {
    throw new ValidationError(
      `${paths.root} has no post-credits scene: post-credits-track builds the track of the script.yaml the hook accepted.`,
    );
  }
  if (!timing) throw new ValidationError(`timing.json is missing in ${paths.root}. Finish the audio-analysis stage first.`);
  return { ...project, script, timing };
}

/**
 * The scene's part of the effective timing, from 0 again: the scene appended
 * after the song, the user's overrides applied, then shifted back by the
 * song's length, so an override moves the scene's sound with its picture.
 * Overrides of ids that neither the song nor the new scene has are left out
 * and named; `applied` are the ones merged, for the effective timing the build
 * writes. An override that lets the song and the scene overlap – a scene's
 * section or line before the song's end, a song's after it – is refused.
 */
function effectiveScene(
  song: Timing,
  scene: Timing,
  overrides: ScriptedProject['overrides'],
  sceneIds: ReadonlySet<string>,
): { scene: Timing; applied: ScriptedProject['overrides'] } {
  const appended = withPostCredits(song, scene);
  const split = splitOverrides(overrides, appended, sceneIds);
  const { overrides: applied, waiting, unknown } = split;
  const left = [...waiting, ...unknown];
  if (left.length > 0) {
    console.warn(`! timing.overrides.json: overrides of ids that are no section or line of the song or of the post-credits scene are not applied: ${left.join(', ')}`);
  }
  const whole = mergeSplitOverrides(appended, split, true);
  const offset = song.audio.duration;
  assertNoOverlap(whole, offset, scene);
  const back = (seconds: number) => Math.round((seconds - offset) * 1000) / 1000;
  const section = (id: string): Section => whole.sections.find((candidate) => candidate.id === id)!;
  const line = (id: string): Line => whole.lines.find((candidate) => candidate.id === id)!;
  return {
    scene: {
      ...scene,
      sections: scene.sections.map(({ id }) => ({ ...section(id), start: back(section(id).start), end: back(section(id).end) })),
      lines: scene.lines.map(({ id }) => ({ ...line(id), start: back(line(id).start), end: back(line(id).end) })),
    },
    applied,
  };
}

/**
 * CMD-BuildPostCreditsTrack (ADR 0063): place the scene's takes one after
 * another like an episode track, mix `audio/post-credits.wav` at the song's
 * integrated loudness under the render's true-peak target, and write one
 * speaker stem per character for lip-sync. The song's timing.json and WAV stay
 * as they are; `timing.post-credits.json` holds the track's timing from 0, and
 * the effective timing carries it after the song (EVT-PostCreditsTrackBuilt).
 * A track over 30 seconds is a hard stop before anything is written.
 * Deterministic; no speech recognition.
 */
export async function postCreditsTrack(projectDir: string): Promise<Timing> {
  const project = requireScene(await loadProject(projectDir));
  const { paths, script } = project;
  const library = await projectLibrarySounds(project);
  validateScript(script, await scriptCanon(project, script, library));
  const durations = await checkTakes(project, library, 'post-credits-track');
  const placement = placeLines(script, durations);
  if (placement.duration > POST_CREDITS_MAX_SECONDS + 1e-9) {
    throw new ValidationError(
      `The post-credits track lasts ${placement.duration.toFixed(3)} s; a post-credits scene lasts at most ${POST_CREDITS_MAX_SECONDS} s. Shorten the script, then run voice-track and post-credits-track again.`,
    );
  }

  const base: Timing = {
    version: 1,
    audio: { path: POST_CREDITS_WAV, duration: placement.duration, sampleRate: SAMPLE_RATE },
    beats: [],
    downbeats: [],
    onsets: [],
    // Replaced by the envelope of the finished mix below.
    energy: { hop: ENERGY_HOP, fps: SAMPLE_RATE / ENERGY_HOP, values: [0] },
    sections: placement.sections,
    lines: placement.lines,
    meta: { generator: 'post-credits-track', scene: project.state.artifacts[POST_CREDITS_SCENE_ARTIFACT] },
  };
  const { scene: effective, applied } = effectiveScene(project.timing, base, project.overrides, postCreditsSceneIds(script));

  // The track is levelled to the song, so the video has no jump in loudness.
  const defaults = await loadDefaults();
  const song = measureLoudness(join(paths.root, projectAudioPath(project.config)));
  if (!Number.isFinite(song.lufs)) throw new ValidationError(`Could not measure the song's loudness; the track is levelled to it.`);
  const wav = join(paths.root, POST_CREDITS_WAV);
  const stems = join(paths.root, POST_CREDITS_STEMS);
  // The folder holds this track's stems only: a speaker who left the scene leaves no stem behind.
  rmSync(stems, { recursive: true, force: true });
  const { speakers, speechLevels, energy } = mixScriptTrack(project, effective, durations, {
    wav,
    stems,
    loudness: { lufs: song.lufs, peak: defaults.render.true_peak_dbtp },
    speechLufs: defaults.render.speech_lufs,
  });
  const track = measureLoudness(wav);

  const timing: Timing = {
    ...base,
    energy: { ...base.energy, values: energy },
    meta: {
      ...base.meta,
      // A scene of pauses only is silence: it has no measurable loudness and is not levelled (user, 2026-11-30).
      loudness: { song_lufs: song.lufs, lufs: measured(track.lufs), true_peak_dbtp: measured(track.truePeak) },
      speakers: Object.fromEntries(speakers.map((speaker) => [speaker, `${POST_CREDITS_STEMS}/${speaker}.wav`])),
    },
  };
  // Both files are written only once the effective timing is merged: a refused merge leaves no new track timing behind.
  const whole = mergeTiming(withPostCredits(project.timing, timing), applied);
  await writeJsonAtomic(paths.postCreditsTiming, timing);
  await writeJsonAtomic(paths.effectiveTiming, whole);
  if (speechLevels.length > 0) console.log(`Speech takes levelled to ${defaults.render.speech_lufs} LUFS:\n${speechLevels.join('\n')}`);
  console.log(
    `✔ ${POST_CREDITS_WAV}: ${placement.duration.toFixed(3)} s from ${project.timing.audio.duration.toFixed(3)} s, ${placement.sections.length} scene(s), ${placement.lines.length} line(s); ` +
      `${Number.isFinite(track.lufs) ? `${track.lufs.toFixed(1)} LUFS` : 'silent'} (song ${song.lufs.toFixed(1)} LUFS), true peak ${Number.isFinite(track.truePeak) ? `${track.truePeak.toFixed(1)} dBTP` : 'silent'}; stems: ${speakers.join(', ') || 'none'}`,
  );
  console.log(`Timing written to ${paths.postCreditsTiming}`);
  return timing;
}
