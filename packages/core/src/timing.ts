import {
  type Anchor,
  type CharacterBible,
  type GuideFrame,
  type Line,
  type Script,
  type SetBible,
  type Section,
  type ProjectConfig,
  type ProjectKind,
  type Shot,
  type Storyboard,
  type StyleBible,
  type Timing,
  type TimingOverrides,
} from './schema.js';
import { ValidationError } from './errors.js';
import { CAMERA_SHOTS, cameraShot } from './camera-shots.js';
import { kindProfile } from './kind-profile.js';
import { modelChoiceProblems, type ModelCatalog } from './models.js';
import { VFX_MAX_SECONDS, postFxProblem } from './motion-fx.js';
import {
  BUILTIN_MOTION,
  isThreeD,
  motionComponentNames,
  type MotionManifest,
} from './motion-registry.js';
import { VfxPropsSchema } from './motion-schemas.js';
import { resolveColorToken } from './palette.js';
import { validateMotion2d } from './motion-2d.js';
import { validateLocalProps } from './motion-local.js';
import { validateProdkit } from './prodkit.js';
import { validateTerminal } from './terminal.js';
import { checkMotionPropsOwnership, drawnComponents, motionPropsFor, renderedMotionComponents } from './motion-props.js';

export const TIMING_TOLERANCE_SECONDS = 0.05;

const MAX_GUIDE_FRAMES = 3;
/** The least time from a shot's start to its first guide frame, and from one guide frame to the next. */
const GUIDE_FRAME_GAP_SECONDS = 0.5;

export interface ResolvedGuideFrame extends GuideFrame {
  /** Seconds after the shot's start. */
  afterStartSeconds: number;
}

export interface ResolvedShot extends Shot {
  guideFrames?: ResolvedGuideFrame[];
  startSeconds: number;
  endSeconds: number;
  startFrame: number;
  endFrame: number;
  durationInFrames: number;
}

export interface ResolvedStoryboard {
  fps: number;
  durationSeconds: number;
  durationInFrames: number;
  shots: ResolvedShot[];
  warnings: string[];
}

function findSection(timing: Timing, id: string): Section {
  const section = timing.sections.find((candidate) => candidate.id === id);
  if (!section) {
    throw new ValidationError(`Unknown section "${id}". Known sections: ${timing.sections.map((s) => s.id).join(', ')}`);
  }
  return section;
}

function findLine(timing: Timing, id: string): Line {
  const line = timing.lines.find((candidate) => candidate.id === id);
  if (!line) {
    throw new ValidationError(`Unknown lyric line "${id}".`);
  }
  return line;
}

/**
 * The ids a post-credits scene's timing shares with the song's, as
 * `section "<id>"` and `line "<id>"`: one id names one section or line, so an
 * anchor or an override never means two (ADR 0005).
 */
export function postCreditsIdClashes(song: Timing, scene: Timing): string[] {
  const sections = new Set(song.sections.map((section) => section.id));
  const lines = new Set(song.lines.map((line) => line.id));
  return [
    ...scene.sections.filter((section) => sections.has(section.id)).map((section) => `section "${section.id}"`),
    ...scene.lines.filter((line) => lines.has(line.id)).map((line) => `line "${line.id}"`),
  ];
}

/**
 * A music video's timing with its post-credits scene (ADR 0063): the song's
 * timing, then the scene's sections and lines from the song's end, so anchors
 * and coverage reach the end of the scene. `scene` is the track's own timing,
 * from 0. The song stays as it is: its audio path, tempo, beats, onsets and
 * energy are the song's, and the duration is the song's plus the track's.
 * A scene that takes an id of the song's timing is refused.
 */
export function withPostCredits(song: Timing, scene: Timing): Timing {
  const clashes = postCreditsIdClashes(song, scene);
  if (clashes.length > 0) {
    throw new ValidationError(
      "The post-credits scene takes ids of the song's timing; give the scene its own ids and build its track again",
      clashes,
    );
  }
  const offset = song.audio.duration;
  const ms = (seconds: number) => Math.round((seconds + offset) * 1000) / 1000;
  const merged = structuredClone(song);
  merged.audio.duration = ms(scene.audio.duration);
  merged.sections.push(...scene.sections.map((section) => ({ ...section, start: ms(section.start), end: ms(section.end) })));
  merged.lines.push(
    ...scene.lines.map((line) => ({
      ...line,
      start: ms(line.start),
      end: ms(line.end),
      words: line.words.map((word) => ({ ...word, start: ms(word.start), end: ms(word.end) })),
    })),
  );
  return merged;
}

/**
 * The song's part of a music video's timing with its post-credits scene
 * (`withPostCredits`, overrides merged; ADR 0063): every section and line but
 * the scene's (`scene`, the track's own timing), and the song's duration. What
 * is song only – the WAV, the canvas, the lyrics – reads this, never the scene.
 */
export function songTiming(effective: Timing, songDuration: number, scene: Pick<Timing, 'sections' | 'lines'>): Timing {
  const sections = new Set(scene.sections.map((section) => section.id));
  const lines = new Set(scene.lines.map((line) => line.id));
  const song = structuredClone(effective);
  song.audio.duration = songDuration;
  song.sections = song.sections.filter((section) => !sections.has(section.id));
  song.lines = song.lines.filter((line) => !lines.has(line.id));
  return song;
}

/**
 * Where the song and its post-credits scene overlap in a timing with the scene
 * (`withPostCredits`, overrides merged): a section or line of the scene that
 * starts before the song ends, and a section or line of the song that ends
 * after it. The scene starts where the song ends and never overlaps it
 * (AGG-PostCreditsTrack); the song keeps within its audio as before.
 */
export function postCreditsOverlaps(effective: Timing, songDuration: number, scene: Pick<Timing, 'sections' | 'lines'>): string[] {
  // The scene is placed in milliseconds; the song keeps the tolerance its own audio had before the scene.
  const early = (start: number) => start < songDuration - 0.0005;
  const late = (end: number) => end > songDuration + TIMING_TOLERANCE_SECONDS;
  const sceneSections = new Set(scene.sections.map((section) => section.id));
  const sceneLines = new Set(scene.lines.map((line) => line.id));
  const songEnd = songDuration.toFixed(3);
  const issues: string[] = [];
  for (const [what, items, ofScene] of [
    ['section', effective.sections, sceneSections],
    ['line', effective.lines, sceneLines],
  ] as const) {
    for (const { id, start, end } of items) {
      if (ofScene.has(id)) {
        if (early(start)) issues.push(`${what} "${id}" of the post-credits scene starts at ${start.toFixed(3)} s, before the song ends at ${songEnd} s`);
      } else if (late(end)) {
        issues.push(`${what} "${id}" of the song ends at ${end.toFixed(3)} s, after the song ends at ${songEnd} s`);
      }
    }
  }
  return issues;
}

/**
 * A music video's overrides split by whether `timing` holds their ids: those
 * it holds are merged, every other one is left out, so a load never fails on
 * an id that went away. A left-out id of the post-credits scene (`sceneIds`,
 * the recorded scene's scenes and lines) waits for its track to be built; any
 * other left-out id is unknown – no section or line of the song or the scene –
 * and `validate` refuses it by name.
 */
export function splitOverrides(
  overrides: TimingOverrides,
  timing: Pick<Timing, 'sections' | 'lines'>,
  sceneIds: ReadonlySet<string>,
): { overrides: TimingOverrides; waiting: string[]; unknown: string[] } {
  const sections = new Set(timing.sections.map((section) => section.id));
  const lines = new Set(timing.lines.map((line) => line.id));
  const waiting = new Set<string>();
  const unknown = new Set<string>();
  const keep = <T>(id: string, held: Set<string>, entry: T): T[] => {
    if (held.has(id)) return [entry];
    (sceneIds.has(id) ? waiting : unknown).add(id);
    return [];
  };
  return {
    overrides: {
      ...overrides,
      sections: overrides.sections.flatMap((entry) => keep(entry.id, sections, entry)),
      lines: overrides.lines.flatMap((entry) => keep(entry.id, lines, entry)),
      words: overrides.words.flatMap((entry) => keep(entry.line, lines, entry)),
    },
    waiting: [...waiting].sort(),
    unknown: [...unknown].sort(),
  };
}

/**
 * The refusal of overrides whose ids are no section or line of a music video's
 * timing (`splitOverrides`'s `unknown`). It names the post-credits scene only
 * when the project records one (`scene`).
 */
export function unknownOverridesError(unknown: readonly string[], scene: boolean): ValidationError {
  const where = scene ? 'the song or of the post-credits scene' : 'the song';
  return new ValidationError(
    `timing.overrides.json moves ids that are no section or line of ${where}; remove those overrides or give them an id of the effective timing`,
    unknown.map((id) => `"${id}" is no section or line of ${where}`),
  );
}

/**
 * `mergeTiming` of a split's held overrides (`splitOverrides`). When that merge
 * fails while ids were left out as unknown, the unknown ids are named instead:
 * a mistyped id is the likelier cause than the gap its missing half leaves
 * (`scene` as in `unknownOverridesError`).
 */
export function mergeSplitOverrides(
  base: Timing,
  split: { overrides: TimingOverrides; unknown: readonly string[] },
  scene: boolean,
): Timing {
  try {
    return mergeTiming(base, split.overrides);
  } catch (error) {
    if (error instanceof ValidationError && split.unknown.length > 0) throw unknownOverridesError(split.unknown, scene);
    throw error;
  }
}

export function mergeTiming(base: Timing, overrides: TimingOverrides): Timing {
  const merged = structuredClone(base);

  if (overrides.bpm !== undefined) merged.bpm = overrides.bpm;
  if (overrides.beats !== undefined) merged.beats = [...overrides.beats];
  if (overrides.downbeats !== undefined) merged.downbeats = [...overrides.downbeats];

  for (const override of overrides.sections) {
    const section = findSection(merged, override.id);
    section.start = override.start;
    section.end = override.end;
  }

  for (const override of overrides.lines) {
    const line = findLine(merged, override.id);
    line.start = override.start;
    line.end = override.end;
  }

  for (const override of overrides.words) {
    const line = findLine(merged, override.line);
    const word = line.words[override.index];
    if (!word) {
      throw new ValidationError(
        `Word override references missing word ${override.index} on line "${override.line}".`,
      );
    }
    word.start = override.start;
    word.end = override.end;
  }

  assertTiming(merged);
  return merged;
}

export function assertTiming(timing: Timing): void {
  const issues: string[] = [];
  const duration = timing.audio.duration;

  if (timing.sections.length === 0) {
    issues.push('timing.sections must not be empty');
  }

  const sections = [...timing.sections].sort((a, b) => a.start - b.start);
  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index]!;
    if (section.end <= section.start) {
      issues.push(`section "${section.id}" has end <= start`);
    }
    if (section.start < -TIMING_TOLERANCE_SECONDS || section.end > duration + TIMING_TOLERANCE_SECONDS) {
      issues.push(`section "${section.id}" is outside the audio duration`);
    }
    if (index === 0 && Math.abs(section.start) > TIMING_TOLERANCE_SECONDS) {
      issues.push(`sections must start at 0; first section starts at ${section.start.toFixed(3)}s`);
    }
    const previous = sections[index - 1];
    if (previous) {
      const gap = section.start - previous.end;
      if (Math.abs(gap) > TIMING_TOLERANCE_SECONDS) {
        issues.push(`sections "${previous.id}" and "${section.id}" have a gap or overlap of ${gap.toFixed(3)}s`);
      }
    }
  }
  const last = sections[sections.length - 1];
  if (last && Math.abs(last.end - duration) > TIMING_TOLERANCE_SECONDS) {
    issues.push(`last section ends at ${last.end.toFixed(3)}s; audio duration is ${duration.toFixed(3)}s`);
  }

  for (const line of timing.lines) {
    if (line.end <= line.start) issues.push(`line "${line.id}" has end <= start`);
    if (line.start < -TIMING_TOLERANCE_SECONDS || line.end > duration + TIMING_TOLERANCE_SECONDS) {
      issues.push(`line "${line.id}" is outside the audio duration`);
    }
    if (!timing.sections.some((section) => section.id === line.section)) {
      issues.push(`line "${line.id}" references unknown section "${line.section}"`);
    }
    let previousEnd = -Infinity;
    for (const [index, word] of line.words.entries()) {
      if (word.end < word.start) issues.push(`line "${line.id}" word ${index} has end < start`);
      if (word.start < previousEnd - TIMING_TOLERANCE_SECONDS) {
        issues.push(`line "${line.id}" word ${index} starts before the previous word ends`);
      }
      previousEnd = word.end;
    }
  }

  for (const [label, values] of [
    ['beats', timing.beats],
    ['downbeats', timing.downbeats],
    ['onsets', timing.onsets],
  ] as const) {
    for (const value of values) {
      if (value < -TIMING_TOLERANCE_SECONDS || value > duration + TIMING_TOLERANCE_SECONDS) {
        issues.push(`${label} contains ${value.toFixed(3)}s, outside the audio duration`);
      }
    }
  }

  if (timing.energy.values.length === 0) issues.push('energy.values must not be empty');
  if (timing.energy.fps <= 0) issues.push('energy.fps must be positive');

  if (issues.length > 0) {
    throw new ValidationError('Invalid timing', issues);
  }
}

function ensureTime(value: number, timing: Timing, label: string): number {
  if (!Number.isFinite(value)) {
    throw new ValidationError(`${label} resolved to a non-finite time`);
  }
  if (value < -TIMING_TOLERANCE_SECONDS || value > timing.audio.duration + TIMING_TOLERANCE_SECONDS) {
    throw new ValidationError(
      `${label} resolved to ${value.toFixed(3)}s, outside 0..${timing.audio.duration.toFixed(3)}s`,
    );
  }
  return Math.max(0, Math.min(timing.audio.duration, value));
}

/** A sound line's cue: the moment its library sound lands, and whether the library still holds the sound. */
export interface SoundCue {
  sound: string;
  /** Seconds from the line's start (the sound's trimmed start); undefined when the entry has no cue or is gone. */
  cue?: number;
  /** False when the library no longer holds the sound and only the meme's take remains (HS-260). */
  held: boolean;
}

/** The sound cue of each sound line of a meme's script, by line id. A line that is not a sound line has no entry. */
export type SoundCues = Record<string, SoundCue>;

/**
 * The sound cues a meme's shot anchors resolve against, by script line id. A sound without a cue, or a sound the
 * library no longer holds, keeps its entry without seconds, so validation can say which one is missing.
 */
export function soundCuesByLine(script: Script, sounds: Record<string, { cue?: number }>): SoundCues {
  const cues: SoundCues = {};
  for (const scene of script.scenes) {
    for (const line of scene.lines) {
      if (line.kind !== 'sfx' || line.sound === undefined) continue;
      const sound = sounds[line.sound];
      cues[line.id] = sound?.cue === undefined ? { sound: line.sound, held: sound !== undefined } : { sound: line.sound, cue: sound.cue, held: true };
    }
  }
  return cues;
}

export function resolveAnchor(anchor: Anchor, timing: Timing, cues?: SoundCues): number {
  switch (anchor.type) {
    case 'section': {
      const section = findSection(timing, anchor.id);
      const base = anchor.edge === 'start' ? section.start : section.end;
      return ensureTime(base + anchor.offset, timing, `section "${anchor.id}" ${anchor.edge}`);
    }
    case 'line': {
      const line = findLine(timing, anchor.id);
      if (anchor.edge === 'cue') {
        const cue = cues?.[anchor.id];
        if (!cue) {
          throw new ValidationError(`"${anchor.id}" has no sound cue; a cue anchor needs a sound line with a library sound (memes only).`);
        }
        if (!cue.held) {
          throw new ValidationError(`"${cue.sound}" is no longer in the sound library, so line "${anchor.id}" cannot anchor on its cue.`);
        }
        if (cue.cue === undefined) {
          throw new ValidationError(`"${cue.sound}" has no sound cue, so line "${anchor.id}" cannot anchor on it.`);
        }
        return ensureTime(line.start + cue.cue + anchor.offset, timing, `line "${anchor.id}" cue`);
      }
      const base = anchor.edge === 'start' ? line.start : line.end;
      return ensureTime(base + anchor.offset, timing, `line "${anchor.id}" ${anchor.edge}`);
    }
    case 'word': {
      const line = findLine(timing, anchor.line);
      const word = line.words[anchor.index];
      if (!word) {
        throw new ValidationError(`Word anchor references missing word ${anchor.index} on line "${anchor.line}".`);
      }
      const base = anchor.edge === 'start' ? word.start : word.end;
      return ensureTime(base + anchor.offset, timing, `word "${anchor.line}"[${anchor.index}] ${anchor.edge}`);
    }
    case 'beat': {
      const beat = timing.beats[anchor.index];
      if (beat === undefined) {
        throw new ValidationError(`Beat anchor references missing beat ${anchor.index}.`);
      }
      return ensureTime(beat + anchor.offset, timing, `beat ${anchor.index}`);
    }
    case 'downbeat': {
      const downbeat = timing.downbeats[anchor.index];
      if (downbeat === undefined) {
        throw new ValidationError(`Downbeat anchor references missing downbeat ${anchor.index}.`);
      }
      return ensureTime(downbeat + anchor.offset, timing, `downbeat ${anchor.index}`);
    }
    case 'time':
      return ensureTime(anchor.seconds, timing, 'time anchor');
  }
}

function getPath(value: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((current, key) => {
    if (current && typeof current === 'object' && key in current) {
      return (current as Record<string, unknown>)[key];
    }
    return undefined;
  }, value);
}

function validateRefs(shot: Shot, style: StyleBible, characters: CharacterBible): void {
  for (const ref of shot.refs.style) {
    if (getPath(style, ref) === undefined) {
      throw new ValidationError(`Shot "${shot.id}" references missing style token "${ref}".`);
    }
  }
  for (const character of shot.refs.characters) {
    if (!characters.characters.some((candidate) => candidate.id === character)) {
      throw new ValidationError(`Shot "${shot.id}" references missing character "${character}".`);
    }
  }
}

/** What an episode adds to storyboard validation: its script, the series' sets, and the lip-sync limits. */
export interface EpisodeContext {
  script: Script;
  sets: SetBible;
  /** Technical limit: `maxDuration` of `video.lipsync` for the selected provider. */
  lipsyncMaxDuration?: number;
  /** Creative limit: `limits.lipsync_seconds_max` of the series. */
  lipsyncSecondsMax?: number;
}

/** Display rules that hide the face; such a character cannot have a lip-sync shot. */
export const FACELESS_DISPLAY_RULES = ['silhouette', 'voice-only'] as const;

/**
 * The audio that drives a lip-sync shot: its `source`, or by default the vocal
 * stem of a music video or the speaker stem of an episode or a meme.
 */
export function lipSyncSource(shot: Pick<Shot, 'lipSync'>, kind: ProjectKind | undefined): string | undefined {
  if (!shot.lipSync) return undefined;
  if (shot.lipSync.source) return shot.lipSync.source;
  return kindProfile(kind).toneSource === 'script' ? `audio/stems/${shot.lipSync.character}.wav` : 'audio/stems/vocals.wav';
}

/**
 * Episode lip-sync shots: the character exists and shows a face, and the shot
 * fits the provider's maximum and the series' creative limit.
 */
function validateLipSync(shot: Shot, seconds: number, characters: CharacterBible, episode: EpisodeContext | undefined): void {
  if (!shot.lipSync || !episode) return;
  const character = characters.characters.find((candidate) => candidate.id === shot.lipSync!.character);
  if (!character) {
    throw new ValidationError(`Lip-sync shot "${shot.id}" names missing character "${shot.lipSync.character}".`);
  }
  if ((FACELESS_DISPLAY_RULES as readonly string[]).includes(character.face)) {
    throw new ValidationError(
      `Lip-sync shot "${shot.id}": character "${character.id}" has the display rule "${character.face}", which shows no face to lip-sync.`,
    );
  }
  const length = seconds.toFixed(2);
  if (episode.lipsyncMaxDuration !== undefined && seconds > episode.lipsyncMaxDuration + TIMING_TOLERANCE_SECONDS) {
    throw new ValidationError(
      `Lip-sync shot "${shot.id}" is ${length}s; video.lipsync allows at most ${episode.lipsyncMaxDuration}s on the selected provider. Split the shot.`,
    );
  }
  if (episode.lipsyncSecondsMax !== undefined && seconds > episode.lipsyncSecondsMax + TIMING_TOLERANCE_SECONDS) {
    throw new ValidationError(
      `Lip-sync shot "${shot.id}" is ${length}s; the series allows lip-sync shots of at most ${episode.lipsyncSecondsMax}s.`,
    );
  }
}

/**
 * A shot may name sets of sets.yaml. Each named set must exist; in an episode
 * it must be the set of the shot's scene, since a cutaway to another place is
 * its own scene.
 */
function validateSets(shot: Shot, sets: SetBible | undefined, episode: EpisodeContext | undefined): void {
  if (shot.refs.sets.length === 0) return;
  if (!sets) {
    throw new ValidationError(`Shot "${shot.id}" names sets in refs.sets, but there is no sets.yaml.`);
  }
  const scene = episode?.script.scenes.find((candidate) => candidate.id === shot.section);
  for (const set of shot.refs.sets) {
    if (!sets.sets.some((candidate) => candidate.id === set)) {
      throw new ValidationError(
        `Shot "${shot.id}" references missing set "${set}". Known sets: ${sets.sets.map((s) => s.id).join(', ') || 'none'}.`,
      );
    }
    if (!episode) continue;
    if (!scene) {
      throw new ValidationError(`Shot "${shot.id}" is in section "${shot.section}", which is no scene of the script.`);
    }
    if (scene.set !== set) {
      throw new ValidationError(
        `Shot "${shot.id}" references set "${set}", but its scene "${scene.id}" plays in set "${scene.set}". A cutaway to another set is its own scene.`,
      );
    }
  }
}

/**
 * Continuity references: the plate (`<set>/<plate>`) and props exist in
 * sets.yaml, the plate belongs to a set the shot may show, and every state
 * names a character of the shot and one of that character's states.
 */
function validateContinuity(shot: Shot, characters: CharacterBible, sets: SetBible | undefined, episode: EpisodeContext | undefined): void {
  const { plate, props, states } = shot.refs;
  if ((plate || props.length > 0) && !sets) {
    throw new ValidationError(`Shot "${shot.id}" names a plate or props, but there is no sets.yaml.`);
  }
  if (plate && sets) {
    const [setId, plateId] = plate.split('/');
    const set = sets.sets.find((candidate) => candidate.id === setId);
    if (!set) throw new ValidationError(`Shot "${shot.id}" names plate "${plate}" of missing set "${setId}".`);
    if (!set.plates.some((candidate) => candidate.id === plateId)) {
      throw new ValidationError(
        `Shot "${shot.id}" names missing plate "${plate}". Plates of "${set.id}": ${set.plates.map((p) => p.id).join(', ') || 'none'}.`,
      );
    }
    if (shot.refs.sets.length > 0 && !shot.refs.sets.includes(set.id)) {
      throw new ValidationError(`Shot "${shot.id}" names plate "${plate}", but refs.sets is ${shot.refs.sets.join(', ')}.`);
    }
    const scene = episode?.script.scenes.find((candidate) => candidate.id === shot.section);
    if (scene && scene.set !== set.id) {
      throw new ValidationError(`Shot "${shot.id}" names plate "${plate}", but its scene "${scene.id}" plays in set "${scene.set}".`);
    }
  }
  for (const prop of props) {
    if (!sets?.props.some((candidate) => candidate.id === prop)) {
      throw new ValidationError(
        `Shot "${shot.id}" references missing prop "${prop}". Known props: ${sets?.props.map((p) => p.id).join(', ') || 'none'}.`,
      );
    }
  }
  const onScreen = new Set([...shot.refs.characters, ...(shot.lipSync ? [shot.lipSync.character] : [])]);
  for (const [characterId, stateId] of Object.entries(states)) {
    const character = characters.characters.find((candidate) => candidate.id === characterId);
    if (!character) throw new ValidationError(`Shot "${shot.id}" names a state for missing character "${characterId}".`);
    if (!onScreen.has(characterId)) {
      throw new ValidationError(`Shot "${shot.id}" names a state for "${characterId}", who is not in its refs.characters.`);
    }
    if (!character.states.some((candidate) => candidate.id === stateId)) {
      throw new ValidationError(
        `Shot "${shot.id}" names missing state "${stateId}" of "${characterId}". Known states: ${character.states.map((c) => c.id).join(', ') || 'none'}.`,
      );
    }
  }
}

/**
 * A ChatWindow shows chat lines of the episode script: `motion.props.lines`
 * names them, and each must be a chat line of the shot's scene.
 */
function validateChatWindow(shot: Shot, episode: EpisodeContext | undefined): void {
  const uses =
    shot.motion?.component === 'ChatWindow' || shot.layers?.some((layer) => layer.component === 'ChatWindow');
  if (!uses) return;
  if (!episode) throw new ValidationError(`Shot "${shot.id}" uses ChatWindow, which shows chat lines of an episode script.`);
  const lines = shot.motion?.props.lines;
  if (!Array.isArray(lines) || lines.length === 0 || !lines.every((line) => typeof line === 'string')) {
    throw new ValidationError(`ChatWindow shot "${shot.id}" must name its chat lines in motion.props.lines.`);
  }
  const scene = episode.script.scenes.find((candidate) => candidate.id === shot.section);
  for (const id of lines as string[]) {
    const line = episode.script.scenes.flatMap((candidate) => candidate.lines).find((candidate) => candidate.id === id);
    if (!line) throw new ValidationError(`ChatWindow shot "${shot.id}" names unknown script line "${id}".`);
    if (line.kind !== 'chat') {
      throw new ValidationError(`ChatWindow shot "${shot.id}" names "${id}", a ${line.kind} line; it shows chat lines only.`);
    }
    if (!scene?.lines.some((candidate) => candidate.id === id)) {
      throw new ValidationError(`ChatWindow shot "${shot.id}" names "${id}", which is not in its scene "${shot.section}".`);
    }
  }
}

/**
 * The 3D effects of a shot (ST-088): `motion.props.postfx` must be a valid effect list, and a VfxParticles shot
 * needs valid particle props and may last at most VFX_MAX_SECONDS.
 */
function validateMotionFx(
  shot: Shot,
  seconds: number,
  style: StyleBible,
  warnings: string[],
  registry: MotionManifest,
): void {
  const components = renderedMotionComponents(shot);
  const postfx = shot.motion?.props.postfx;
  if (postfx !== undefined) {
    const problem = postFxProblem(postfx);
    if (problem) throw new ValidationError(`Shot "${shot.id}" motion.props.postfx ${problem}.`);
    if (!drawnComponents(shot).some((name) => isThreeD(registry, name))) {
      warnings.push(`Shot "${shot.id}" sets motion.props.postfx, which applies to 3D components only.`);
    }
  }
  if (!components.includes('VfxParticles')) return;
  // A mixed shot shares motion.props among its layers: the particles get the keys that are theirs.
  const parsed = VfxPropsSchema.safeParse(motionPropsFor(shot, 'VfxParticles'));
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = issue.path.length ? `motion.props.${issue.path.map(String).join('.')}` : 'motion.props';
    throw new ValidationError(`VfxParticles shot "${shot.id}" ${field}: ${issue.message}.`);
  }
  for (const color of parsed.data.colors) {
    if (resolveColorToken(style, color, '') === '') {
      throw new ValidationError(
        `VfxParticles shot "${shot.id}" names colour "${color}", which is no role or palette key of the style bible.`,
      );
    }
  }
  if (seconds > VFX_MAX_SECONDS + 1e-9) {
    throw new ValidationError(
      `VfxParticles shot "${shot.id}" lasts ${seconds.toFixed(2)} s; the limit is ${VFX_MAX_SECONDS} s, because a frame is simulated from the shot's first frame.`,
    );
  }
}

/**
 * A shot's camera shot (ADR 0072, ST-212): one slug of the shot library, only on an AI clip that is no lip-sync shot,
 * with enough characters on screen for the camera shot's subjects.
 */
function validateCameraShot(shot: Shot): void {
  if (shot.cameraRoute !== undefined && shot.cameraShot === undefined) {
    throw new ValidationError(`${shot.id}: cameraRoute needs a cameraShot`);
  }
  if (shot.cameraShot === undefined) return;
  if (shot.source !== 'ai-clip' || shot.lipSync) {
    throw new ValidationError(`${shot.id}: only an AI clip without lip-sync takes a camera shot`);
  }
  const chosen = cameraShot(shot.cameraShot);
  if (!chosen) {
    const known = CAMERA_SHOTS.map((candidate) => candidate.slug).join(', ');
    throw new ValidationError(`${shot.id}: unknown camera shot ${shot.cameraShot}. Known camera shots: ${known}`);
  }
  const onScreen = new Set(shot.refs.characters).size;
  if (chosen.subjects > onScreen) {
    const noun = chosen.subjects === 1 ? 'character' : 'characters';
    throw new ValidationError(
      `${shot.id}: the camera shot ${shot.cameraShot} needs ${chosen.subjects} ${noun} on screen, the shot has ${onScreen}`,
    );
  }
}

/**
 * A shot's blockout (ADR 0073, ST-222): only an AI clip that is no lip-sync shot and names no camera shot plans one.
 */
function validateBlockout(shot: Shot): void {
  if (!shot.blockout) return;
  if (shot.cameraShot !== undefined) {
    throw new ValidationError(`${shot.id}: a shot plans a blockout or names a camera shot, not both`);
  }
  if (shot.source !== 'ai-clip' || shot.lipSync) {
    throw new ValidationError(`${shot.id}: only an AI clip without lip-sync plans a blockout`);
  }
}

/** The fewest frames a world shot lasts (F5 in docs/research/meridian-studio.md). */
export const WORLD_SHOT_MIN_FRAMES = 2;

/**
 * A world shot (ADR 0075 decision 4, ST-258): exactly one set, and that set has a set world; it shows no character,
 * state or prop, is no lip-sync shot, has no prompts, asset, layers, motion, camera shot, blockout, guide frames,
 * chaining or clip in-point, and lasts at least WORLD_SHOT_MIN_FRAMES; no shot chains from it (user, 2026-12-19). Every broken rule is reported, each with the shot's id: the
 * first as the error's message, the others as its details.
 */
function validateWorldShot(shot: Shot, sets: SetBible | undefined, frames: number): void {
  if (shot.source !== 'world') return;
  const problems: string[] = [];
  const problem = (text: string) => problems.push(`${shot.id}: ${text}`);
  const names = (ids: readonly string[]) => [...new Set(ids)].join(', ');

  if (shot.refs.sets.length !== 1) {
    problem(
      shot.refs.sets.length === 0
        ? 'a world shot names exactly one set in refs.sets, and this one names none'
        : `a world shot names exactly one set in refs.sets, and this one names ${shot.refs.sets.length} (${names(shot.refs.sets)})`,
    );
  } else {
    const id = shot.refs.sets[0]!;
    // validateSets refused a set the bible lacks, so the set is found.
    const set = sets?.sets.find((candidate) => candidate.id === id);
    if (set && set.world === undefined) problem(`a world shot needs a set with a set world, and ${id} has none`);
  }
  const characters = [...shot.refs.characters, ...(shot.lipSync ? [shot.lipSync.character] : [])];
  if (characters.length > 0) problem(`a world shot shows no character (${names(characters)})`);
  if (shot.lipSync) problem('a world shot is no lip-sync shot');
  const states = Object.keys(shot.refs.states);
  if (states.length > 0) problem(`a world shot names no character state (${names(states)})`);
  if (shot.refs.props.length > 0) problem(`a world shot names no prop (${names(shot.refs.props)})`);
  if (shot.prompts !== undefined) problem('a world shot has no prompts');
  if (shot.asset !== undefined) problem('a world shot has no asset');
  if (shot.layers !== undefined) problem('a world shot has no layers');
  if (shot.motion !== undefined) problem('a world shot has no motion – it plays its world render');
  if (shot.cameraShot !== undefined) {
    problem('a world shot has no cameraShot – its camera is in the world direction');
  }
  if (shot.blockout) problem('a world shot plans no blockout');
  if (shot.guideFrames !== undefined) problem('a world shot has no guide frames');
  if (shot.chaining?.enabled) problem('a world shot is not chained');
  if (shot.clipIn !== undefined) problem('a world shot has no clipIn');
  if (frames < WORLD_SHOT_MIN_FRAMES) {
    problem(`a world shot lasts at least ${WORLD_SHOT_MIN_FRAMES} frames, and this one lasts ${frames}`);
  }
  if (problems.length > 0) throw new ValidationError(problems[0]!, problems.slice(1));
}

/** Seconds to the millisecond, so that float noise (14.3 - 14) neither shows in a message nor decides a limit. */
const toMillisecond = (seconds: number) => Math.round(seconds * 1000) / 1000;

/**
 * A shot's guide frames (ST-234), each with its seconds after the shot's start: at most three, each at least
 * GUIDE_FRAME_GAP_SECONDS after the shot's start and after the guide frame before it, and not after the shot's end.
 */
function resolveGuideFrames(
  shot: Shot,
  timing: Timing,
  { startSeconds, endSeconds }: { startSeconds: number; endSeconds: number },
  cues: SoundCues | undefined,
): ResolvedGuideFrame[] | undefined {
  if (!shot.guideFrames) return undefined;
  if (shot.guideFrames.length > MAX_GUIDE_FRAMES) {
    throw new ValidationError(`${shot.id}: a shot names at most three guide frames, got ${shot.guideFrames.length}`);
  }
  let previous = { seconds: startSeconds, name: "the shot's start" };
  return shot.guideFrames.map((frame, index) => {
    const name = `guide frame ${index + 1}`;
    const seconds = resolveAnchor(frame.at, timing, cues);
    const gap = toMillisecond(seconds - previous.seconds);
    if (gap < GUIDE_FRAME_GAP_SECONDS) {
      throw new ValidationError(
        `${shot.id}: ${name} lies ${gap} s after ${previous.name}; at least ${GUIDE_FRAME_GAP_SECONDS} s`,
      );
    }
    if (toMillisecond(seconds - endSeconds) > 0) {
      throw new ValidationError(
        `${shot.id}: ${name} lies at ${toMillisecond(seconds)} s, after the shot's end at ${toMillisecond(endSeconds)} s`,
      );
    }
    previous = { seconds, name };
    return { ...frame, afterStartSeconds: seconds - startSeconds };
  });
}

/**
 * A shot's guide frames (ST-234): only an AI clip that is no lip-sync shot, names no camera shot, plans no blockout
 * and is not chained names them.
 */
function validateGuideFrames(shot: Shot): void {
  if (!shot.guideFrames) return;
  if (shot.source !== 'ai-clip' || shot.lipSync || shot.cameraShot !== undefined || shot.blockout || shot.chaining?.enabled) {
    throw new ValidationError(
      `${shot.id}: only an AI clip without lip-sync, camera shot, blockout and chaining names guide frames`,
    );
  }
}

/**
 * A hard shot: only an AI clip, a lip-sync shot included, is marked `hard`; a `hard_reason` needs the mark, and a
 * shot's own `model_choice` names no hard pick (those are the project's).
 */
function validateHard(shot: Shot): void {
  if (shot.hard_reason !== undefined && !shot.hard) throw new ValidationError(`${shot.id}: hard_reason needs hard: true`);
  if (shot.hard && shot.source !== 'ai-clip') throw new ValidationError(`${shot.id}: only an AI clip is marked hard`);
  const own = shot.model_choice as Record<string, unknown> | undefined;
  for (const key of ['video_hard', 'lipsync_hard']) {
    if (own?.[key] !== undefined) {
      throw new ValidationError(`${shot.id}: model_choice.${key} belongs in project.yaml; a shot picks its own video or lipsync`);
    }
  }
}

/**
 * A shot's end keyframe: only an AI clip that is no lip-sync shot, names no camera shot, plans
 * no blockout, names no guide frames and is not chained names one; its clip runs from the keyframe to it.
 */
function validateEndKeyframe(shot: Shot): void {
  if (shot.prompts?.endKeyframe === undefined) return;
  if (
    shot.source !== 'ai-clip' ||
    shot.lipSync ||
    shot.cameraShot !== undefined ||
    shot.blockout ||
    shot.guideFrames !== undefined ||
    shot.chaining?.enabled
  ) {
    throw new ValidationError(
      `${shot.id}: only an AI clip without lip-sync, camera shot, blockout, guide frames and chaining names prompts.endKeyframe`,
    );
  }
}

/**
 * A shot's clip in-point (ADR 0072, ST-213): zero or more seconds inside the shot's clip, only on an AI clip or
 * footage shot.
 */
function validateClipIn(shot: Shot): void {
  if (shot.clipIn === undefined) return;
  if (shot.source !== 'ai-clip' && shot.source !== 'footage') {
    throw new ValidationError(`${shot.id}: only an AI clip or footage shot takes clipIn`);
  }
  if (shot.clipIn < 0) {
    throw new ValidationError(`${shot.id}: clipIn must be zero or more, got ${shot.clipIn}`);
  }
}

function validateSource(shot: Shot, registry: MotionManifest): void {
  const known = motionComponentNames(registry);
  if (shot.source === 'motion') {
    if (!shot.motion?.component) {
      throw new ValidationError(`Motion shot "${shot.id}" must set motion.component.`);
    }
    if (!known.includes(shot.motion.component)) {
      throw new ValidationError(
        `Motion shot "${shot.id}" uses unknown component "${shot.motion.component}". Known: ${known.join(', ')}.`,
      );
    }
  }
  if (shot.source === 'ai-clip') {
    if (!shot.prompts?.keyframe || !shot.prompts.video) {
      throw new ValidationError(`AI clip shot "${shot.id}" must set prompts.keyframe and prompts.video.`);
    }
  }
  if (shot.source === 'footage' && !shot.asset) {
    throw new ValidationError(`Footage shot "${shot.id}" must set asset.`);
  }
  if (shot.source === 'mixed') {
    if (!shot.layers || shot.layers.length < 2) {
      throw new ValidationError(`Mixed shot "${shot.id}" must have at least two layers.`);
    }
    for (const [index, layer] of shot.layers.entries()) {
      if (layer.type === 'footage' && !layer.asset) {
        throw new ValidationError(`Mixed shot "${shot.id}" layer ${index} is footage but has no asset.`);
      }
      if (layer.type === 'motion') {
        if (!layer.component) {
          throw new ValidationError(`Mixed shot "${shot.id}" layer ${index} is motion but has no component.`);
        }
        if (!known.includes(layer.component)) {
          throw new ValidationError(
            `Mixed shot "${shot.id}" layer ${index} uses unknown component "${layer.component}".`,
          );
        }
      }
      if (layer.type === 'ai-clip' && !layer.asset && !shot.prompts?.video) {
        throw new ValidationError(
          `Mixed shot "${shot.id}" layer ${index} is ai-clip but has neither asset nor prompts.video.`,
        );
      }
    }
  }
}


const wordKey = (word: string) => word.toLowerCase().replace(/[^a-z0-9äöüß]/g, '');

function wordMatches(word: string, token: string): boolean {
  const clean = wordKey(word);
  return clean === token || (token.length > 2 && clean.includes(token));
}

/** The words of an on-screen text as the renderer shows them: Suno's parentheses dropped. */
export function displayWords(text: string): string[] {
  return text.replace(/[()]/g, ' ').split(/\s+/).filter(Boolean);
}

/**
 * Which of a shot's displayed words are highlighted. A one-word highlight marks every word that is it or contains
 * it; a highlight of several words marks each run of consecutive words that matches it word by word. Validation and
 * the renderer use this one rule (G-77).
 */
export function highlightedWords(words: string[], highlights: string[]): boolean[] {
  const marked = words.map(() => false);
  for (const highlight of highlights) {
    const tokens = displayWords(highlight).map(wordKey).filter(Boolean);
    if (tokens.length === 0) continue;
    for (let start = 0; start + tokens.length <= words.length; start += 1) {
      if (tokens.every((token, offset) => wordMatches(words[start + offset]!, token))) {
        for (let offset = 0; offset < tokens.length; offset += 1) marked[start + offset] = true;
      }
    }
  }
  return marked;
}

function validateText(shot: Shot): void {
  if (shot.highlights.length === 0) return;
  if (!shot.text) {
    throw new ValidationError(`Shot "${shot.id}" has highlights but no text.`);
  }
  const words = displayWords(shot.text);
  for (const highlight of shot.highlights) {
    if (!highlightedWords(words, [highlight]).some(Boolean)) {
      throw new ValidationError(`Shot "${shot.id}" highlight "${highlight}" is not a word or a run of words of its text.`);
    }
  }
}

function offsetSuffix(offset: number): string {
  return offset ? ` ${offset > 0 ? '+' : '-'} ${Math.abs(offset)} s` : '';
}

function describeAnchor(anchor: Anchor): string {
  switch (anchor.type) {
    case 'section':
      return `section ${anchor.id} ${anchor.edge}${offsetSuffix(anchor.offset)}`;
    case 'line':
      return `line ${anchor.id} ${anchor.edge}${offsetSuffix(anchor.offset)}`;
    case 'word':
      return `word ${anchor.line}[${anchor.index}] ${anchor.edge}${offsetSuffix(anchor.offset)}`;
    case 'beat':
      return `beat ${anchor.index}${offsetSuffix(anchor.offset)}`;
    case 'downbeat':
      return `downbeat ${anchor.index}${offsetSuffix(anchor.offset)}`;
    case 'time':
      return `time ${anchor.seconds} s`;
  }
}

/** Whether `words` equal a run of consecutive words of `line`, as the renderer shows them, exactly (no substrings). */
function isRunOfWords(words: string[], line: string[]): boolean {
  const wanted = words.map(wordKey).filter(Boolean);
  const have = line.map(wordKey).filter(Boolean);
  if (wanted.length === 0) return false;
  for (let start = 0; start + wanted.length <= have.length; start += 1) {
    if (wanted.every((word, offset) => have[start + offset] === word)) return true;
  }
  return false;
}

/**
 * A Short opener (ST-132, ADR 0066) starts on a hook line, inside the song, with a hard cut, and shows that line
 * from its first frame. Only what is mechanical: the subject size is the art director's call on the keyframe.
 */
/** The hook line an opener starts on: the line of a line or word anchor. */
function hookLineOf(start: Shot['start']): string | undefined {
  return start.type === 'line' ? start.id : start.type === 'word' ? start.line : undefined;
}

function validateShortOpener(shot: Shot, startSeconds: number, timing: Timing, songSeconds: number | undefined): void {
  if (!shot.shortOpener) return;
  const { start } = shot;
  const hookLineId = hookLineOf(start);
  const onStart = (start.type === 'line' || start.type === 'word') && start.edge === 'start' && start.offset === 0;
  if (hookLineId === undefined || !onStart) {
    throw new ValidationError(
      `Short opener "${shot.id}" must start on a line or word start without an offset; its start is ${describeAnchor(start)}.`,
    );
  }
  const hook = findLine(timing, hookLineId);
  if (songSeconds !== undefined && startSeconds >= songSeconds - TIMING_TOLERANCE_SECONDS) {
    throw new ValidationError(`Short opener "${shot.id}" lies in the post-credits scene; a Short is song only.`);
  }
  const { type, duration } = shot.transition;
  if (type !== 'cut' || duration !== 0) {
    throw new ValidationError(
      `Short opener "${shot.id}" must start with a hard cut; its transition is ${type === 'cut' ? `a cut of ${duration} s` : type}.`,
    );
  }
  if (!isRunOfWords(displayWords(shot.text ?? ''), displayWords(hook.text))) {
    throw new ValidationError(
      `Short opener "${shot.id}" must show its hook line "${hook.text}"; its text is ${shot.text?.trim() ? shot.text : 'missing'}.`,
    );
  }
}

/** What kind-specific checks read: an episode's script and canon, a music video's sets, a meme's sound cues. */
export interface StoryboardContext {
  /** An episode's script, scenes and lip-sync limits (ADR 0016). */
  episode?: EpisodeContext;
  /** sets.yaml of a music video; an episode's sets come from `episode`. */
  sets?: SetBible;
  /** A meme's sound cues by script line id, for `cue` anchors (CMD-ValidateStoryboard). */
  cues?: SoundCues;
  /** The model catalog of config/models.yaml; with it, each shot's `model_choice` is checked (ADR 0062). */
  catalog?: ModelCatalog;
  /**
   * A music video with a post-credits scene: the seconds where the song ends.
   * The timing then runs on to the scene's end, and so must the storyboard (ADR 0063).
   */
  songSeconds?: number;
  /** The motion registry with the workspace's local motion kit (ADR 0065); without it, the built-in components. */
  motion?: MotionManifest;
  /** A project that cuts Shorts and is released publicly needs three Short openers: refuse fewer or only warn (ST-133). */
  shortOpeners?: 'fail' | 'warn';
  /**
   * The assets stage of state.json is not done: a shot may name a planned component the registry does not hold yet
   * (ST-153). Without it, every planned component a shot names must be registered.
   */
  assetsPending?: boolean;
}

const notBuiltYet = (where: string, name: string) =>
  `${where} uses planned component "${name}", which is not built yet (the assets stage is done).`;

/**
 * The names of the storyboard's planned components (ST-153). A planned name is no built-in component's, in any case of
 * its letters (a local component could not take it either), and is planned once. A planned name the registry holds
 * is a component the assets stage has already built.
 */
function plannedComponentNames(storyboard: Storyboard): Set<string> {
  const builtin = new Set(Object.keys(BUILTIN_MOTION).map((name) => name.toLowerCase()));
  const names = new Set<string>();
  const seen = new Set<string>();
  for (const [index, { name }] of (storyboard.components ?? []).entries()) {
    if (builtin.has(name.toLowerCase())) {
      throw new ValidationError(`components.${index}.name: "${name}" is a built-in motion component.`);
    }
    // Two names that differ in case only could not both be registered either.
    if (seen.has(name.toLowerCase())) throw new ValidationError(`components.${index}.name: "${name}" is planned twice.`);
    seen.add(name.toLowerCase());
    names.add(name);
  }
  return names;
}

/** The components a shot names, with where: its motion component, its motion layers, its overlay entries. */
function namedComponents(shot: Shot): { where: string; name: string; overlay?: true }[] {
  const named: { where: string; name: string; overlay?: true }[] = [];
  if (shot.source === 'motion' && shot.motion?.component) {
    named.push({ where: `Motion shot "${shot.id}"`, name: shot.motion.component });
  }
  if (shot.source === 'mixed') {
    for (const [index, layer] of (shot.layers ?? []).entries()) {
      if (layer.type === 'motion' && layer.component) {
        named.push({ where: `Mixed shot "${shot.id}" layer ${index}`, name: layer.component });
      }
    }
  }
  const overlay = shot.motion?.props.overlay;
  if (Array.isArray(overlay)) {
    for (const [index, entry] of overlay.entries()) {
      const name = (entry as { component?: unknown } | null)?.component;
      if (typeof name === 'string') named.push({ where: `Shot "${shot.id}" motion.props.overlay.${index}`, name, overlay: true });
    }
  }
  return named;
}

/**
 * A planned component a shot names that the registry does not hold (ST-153): once the assets stage is done it is
 * refused; while it is pending it is a warning, since a render before then has no component to draw for it.
 */
function validatePlanned(
  shot: Shot,
  planned: ReadonlySet<string>,
  registry: MotionManifest,
  pending: boolean,
  warnings: string[],
): void {
  for (const { where, name, overlay } of namedComponents(shot)) {
    if (!planned.has(name) || Object.hasOwn(registry, name)) continue;
    if (!pending) throw new ValidationError(notBuiltYet(where, name));
    // The renderer draws a stand-in for an unknown motion component and leaves an unknown overlay out.
    const render = overlay ? 'leaves the overlay out' : 'draws a stand-in for it';
    warnings.push(`${where} uses planned component "${name}", which is not built yet; a render before the assets stage is done ${render}.`);
  }
}

/**
 * The registry with the planned components it does not hold yet, as entries without a props schema: as motion
 * components, or as overlays (`overlay`). A planned component's props are not checked before it is registered.
 */
function withPlanned(registry: MotionManifest, planned: ReadonlySet<string>, overlay: boolean): MotionManifest {
  const missing = [...planned].filter((name) => !Object.hasOwn(registry, name));
  if (missing.length === 0) return registry;
  return { ...registry, ...Object.fromEntries(missing.map((name) => [name, overlay ? { overlay: true } : {}])) };
}

export function resolveStoryboard(
  storyboard: Storyboard,
  timing: Timing,
  style: StyleBible,
  characters: CharacterBible,
  fps: number,
  toleranceFrames = 1,
  context: StoryboardContext = {},
): ResolvedStoryboard {
  const sets = context.episode?.sets ?? context.sets;
  const episode = context.episode;
  const cues = context.cues;
  const registry = context.motion ?? BUILTIN_MOTION;
  const planned = plannedComponentNames(storyboard);
  // While the assets stage is not done, a planned component passes where a registered one would (ST-153).
  const shotRegistry = context.assetsPending ? withPlanned(registry, planned, false) : registry;
  const overlayRegistry = context.assetsPending ? withPlanned(registry, planned, true) : registry;
  const warnings: string[] = [];
  const resolved: ResolvedShot[] = [];
  const ids = new Set<string>();

  for (const shot of storyboard.shots) {
    if (ids.has(shot.id)) throw new ValidationError(`Duplicate shot id "${shot.id}".`);
    ids.add(shot.id);

    if (shot.model_choice && context.catalog) {
      const problem = modelChoiceProblems(shot.model_choice, context.catalog)[0];
      if (problem) throw new ValidationError(`${shot.id}: ${problem}`);
    }

    if (!timing.sections.some((section) => section.id === shot.section)) {
      throw new ValidationError(`Shot "${shot.id}" references unknown section "${shot.section}".`);
    }

    const startSeconds = resolveAnchor(shot.start, timing, cues);
    const endSeconds = resolveAnchor(shot.end, timing, cues);
    if (endSeconds <= startSeconds) {
      throw new ValidationError(`Shot "${shot.id}" ends at or before its start.`);
    }

    const startFrame = Math.round(startSeconds * fps);
    const endFrame = Math.round(endSeconds * fps);
    if (endFrame <= startFrame) {
      throw new ValidationError(`Shot "${shot.id}" is shorter than one frame.`);
    }

    if ([shot.start, shot.end, ...(shot.guideFrames ?? []).map((frame) => frame.at)].some((anchor) => anchor.type === 'time')) {
      warnings.push(`Shot "${shot.id}" uses an explicit time anchor; prefer a symbolic anchor.`);
    }

    validateRefs(shot, style, characters);
    validateSets(shot, sets, episode);
    validateContinuity(shot, characters, sets, episode);
    validatePlanned(shot, planned, registry, context.assetsPending === true, warnings);
    validateSource(shot, shotRegistry);
    validateWorldShot(shot, sets, endFrame - startFrame);
    validateCameraShot(shot);
    validateBlockout(shot);
    validateGuideFrames(shot);
    validateEndKeyframe(shot);
    validateHard(shot);
    validateClipIn(shot);
    validateLocalProps(shot, shotRegistry);
    validateChatWindow(shot, episode);
    checkMotionPropsOwnership(shot, warnings);
    validateMotionFx(shot, endSeconds - startSeconds, style, warnings, shotRegistry);
    validateMotion2d(shot, timing, style, warnings);
    validateTerminal(shot);
    validateProdkit(shot, timing, style, warnings, { startSeconds, endSeconds }, overlayRegistry);
    validateLipSync(shot, endSeconds - startSeconds, characters, episode);
    validateText(shot);
    validateShortOpener(shot, startSeconds, timing, context.songSeconds);

    resolved.push({
      ...shot,
      guideFrames: resolveGuideFrames(shot, timing, { startSeconds, endSeconds }, cues),
      startSeconds,
      endSeconds,
      startFrame,
      endFrame,
      durationInFrames: endFrame - startFrame,
    });
  }

  const durationInFrames = Math.round(timing.audio.duration * fps);
  const ordered = [...resolved].sort((a, b) => a.startFrame - b.startFrame);
  if (ordered.some((shot, index) => shot.id !== resolved[index]?.id)) {
    throw new ValidationError('Storyboard shots must be ordered by start time.');
  }

  if (context.shortOpeners) {
    const openers = resolved.filter((shot) => shot.shortOpener);
    // validateShortOpener refused an opener without a hook line, so every opener names one.
    const lines = new Set(openers.map((shot) => hookLineOf(shot.start)));
    if (openers.length < 3 || lines.size < 3) {
      const text = `The storyboard marks ${openers.length} Short openers on ${lines.size} lines; a project that cuts Shorts needs 3 on 3 different lines (shortOpener: true).`;
      if (context.shortOpeners === 'fail') throw new ValidationError(text);
      warnings.push(text);
    }
  }

  const first = ordered[0];
  if (!first) throw new ValidationError('Storyboard must contain at least one shot.');
  if (Math.abs(first.startFrame) > toleranceFrames) {
    throw new ValidationError(`Storyboard must start at 0; first shot starts at frame ${first.startFrame}.`);
  }

  let previousEnd = 0;
  for (const shot of ordered) {
    const gap = shot.startFrame - previousEnd;
    if (gap > toleranceFrames) {
      throw new ValidationError(`Gap of ${gap} frame(s) before shot "${shot.id}".`);
    }
    if (gap < -toleranceFrames) {
      throw new ValidationError(`Overlap of ${Math.abs(gap)} frame(s) at shot "${shot.id}".`);
    }
    previousEnd = shot.endFrame;
  }

  if (Math.abs(previousEnd - durationInFrames) > toleranceFrames) {
    if (context.songSeconds !== undefined) {
      const at = (frame: number) => `${(frame / fps).toFixed(3)} s (frame ${frame})`;
      throw new ValidationError(
        `Storyboard ends at ${at(previousEnd)}; the video ends at ${at(durationInFrames)}, with its post-credits scene after the song's end at ${context.songSeconds.toFixed(3)} s.`,
      );
    }
    throw new ValidationError(
      `Storyboard ends at frame ${previousEnd}; song ends at frame ${durationInFrames}.`,
    );
  }

  for (const shot of ordered) {
    if (!shot.chaining?.enabled) continue;
    if (!shot.chaining.from) {
      throw new ValidationError(`Shot "${shot.id}" enables chaining but has no "from" shot.`);
    }
    const source = ordered.find((candidate) => candidate.id === shot.chaining?.from);
    if (!source) {
      throw new ValidationError(`Shot "${shot.id}" chains from missing shot "${shot.chaining.from}".`);
    }
    if (source.endFrame > shot.startFrame + toleranceFrames) {
      throw new ValidationError(`Shot "${shot.id}" chains from a shot that does not end before it starts.`);
    }
    if (source.source === 'world') {
      throw new ValidationError(
        `Shot "${shot.id}" chains from world shot "${source.id}" – a world shot's clip comes from world render, not the queue.`,
      );
    }
  }

  return {
    fps,
    durationSeconds: timing.audio.duration,
    durationInFrames,
    shots: ordered,
    warnings,
  };
}

export function sectionAt(timing: Timing, seconds: number): Section | undefined {
  return timing.sections.find(
    (section) => seconds >= section.start - TIMING_TOLERANCE_SECONDS && seconds <= section.end + TIMING_TOLERANCE_SECONDS,
  );
}

export function energyAt(timing: Timing, seconds: number): number {
  if (timing.energy.values.length === 0) return 0;
  const index = Math.floor(seconds * timing.energy.fps);
  return timing.energy.values[Math.max(0, Math.min(timing.energy.values.length - 1, index))] ?? 0;
}

export function beatIndexAt(timing: Timing, seconds: number): number {
  let index = -1;
  for (const [i, beat] of timing.beats.entries()) {
    if (beat <= seconds + TIMING_TOLERANCE_SECONDS) index = i;
    else break;
  }
  return index;
}
