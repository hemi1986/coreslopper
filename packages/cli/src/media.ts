import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import {
  ensureDir,
  hashFile,
  isAudibleLine,
  isScriptedKind,
  loadProject,
  repoRoot,
  scriptLines,
  takeSource,
  ValidationError,
  writeJsonAtomic,
  type ProjectKind,
} from '@coreslopper/core';
import { lineTakePath, loadTakes, requireEpisode, saveTakes, textHash } from './takes.js';
import { backingSpans, muteFilter, segmentMutes, type Span } from './lipsync-audio.js';

export function resolveBinary(name: 'ffmpeg' | 'ffprobe'): string {
  const local = join(repoRoot(), '.tools', 'ffmpeg', name);
  if (existsSync(local)) return local;
  try {
    execFileSync('which', [name], { stdio: 'ignore' });
    return name;
  } catch {
    throw new ValidationError(
      `${name} is not on PATH and ${local} is missing. Run ./scripts/install-ffmpeg.sh on Linux x64, or install ffmpeg with your package manager.`,
    );
  }
}

/** Headroom the true-peak limiter keeps below the target for the AAC encode's overshoot. */
export const LIMITER_HEADROOM_DB = 1;

/**
 * An ffmpeg audio filter that keeps a mix under the true-peak target: 4x
 * oversampled (so sample peaks approximate true peaks), `LIMITER_HEADROOM_DB`
 * below `truePeakDbtp`, no auto level (the integrated loudness stays as mixed),
 * and delay compensated (sync).
 */
export function truePeakLimiter(truePeakDbtp: number): string {
  const limit = Math.min(1, Math.max(0.0625, 10 ** ((truePeakDbtp - LIMITER_HEADROOM_DB) / 20)));
  return `aresample=192000,alimiter=limit=${limit.toFixed(4)}:attack=1:release=50:level=disabled:latency=enabled,aresample=48000`;
}

/**
 * Put the original clip's audio back on a processed video (e.g. SeedVR2, which
 * re-encodes or drops the sound). Both streams are copied, nothing is re-encoded;
 * a silent original gives a silent result.
 */
export function muxOriginalAudio(video: string, original: string, output: string): void {
  execFileSync(
    resolveBinary('ffmpeg'),
    [
      '-y', '-v', 'error',
      '-i', video,
      '-i', original,
      '-map', '0:v:0',
      '-map', '1:a:0?',
      '-c', 'copy',
      '-threads', '6',
      output,
    ],
    { stdio: 'inherit' },
  );
}

/**
 * Write `source` to `destination` without its first `frames` frames at `fps` and without their sound. The cut is
 * frame-exact, so both streams are encoded again.
 */
export function cutOpening(source: string, destination: string, frames: number, fps: number): void {
  execFileSync(
    resolveBinary('ffmpeg'),
    [
      '-y', '-v', 'error',
      '-i', source,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-vf', `trim=start_frame=${frames},setpts=PTS-STARTPTS`,
      '-af', `atrim=start=${(frames / fps).toFixed(6)},asetpts=PTS-STARTPTS`,
      // ffmpeg 7 pads the video to the sound's length with repeated frames unless the output rate is fixed.
      '-r', String(fps),
      '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k',
      '-movflags', '+faststart',
      '-threads', '6',
      destination,
    ],
    { stdio: 'inherit' },
  );
}

/**
 * Write `source` to `destination` lengthened to `frames` frames at `fps`: its last frame held, its sound (if any)
 * padded with silence. One encoder thread keeps the bytes the same on every run, so the cache key holds.
 */
export function padToFrames(source: string, destination: string, frames: number, fps: number, sound: boolean): void {
  const seconds = (frames / fps).toFixed(6);
  execFileSync(
    resolveBinary('ffmpeg'),
    [
      '-y', '-v', 'error',
      '-i', source,
      '-map', '0:v:0',
      ...(sound ? ['-map', '0:a:0', '-af', `apad=whole_dur=${seconds}`, '-c:a', 'aac', '-b:a', '192k'] : []),
      '-vf', `tpad=stop_mode=clone:stop=${frames}`,
      '-frames:v', String(frames),
      '-t', seconds,
      '-r', String(fps),
      '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p',
      '-threads', '1',
      '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact',
      destination,
    ],
    { stdio: 'pipe' },
  );
}

/** Write `source` to `destination` cut to its first `frames` frames at `fps`, its sound with them. */
export function keepFirstFrames(source: string, destination: string, frames: number, fps: number): void {
  execFileSync(
    resolveBinary('ffmpeg'),
    [
      '-y', '-v', 'error',
      '-i', source,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-vf', `trim=end_frame=${frames},setpts=PTS-STARTPTS`,
      '-af', `atrim=end=${(frames / fps).toFixed(6)},asetpts=PTS-STARTPTS`,
      '-r', String(fps),
      '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k',
      '-movflags', '+faststart',
      '-threads', '6',
      destination,
    ],
    { stdio: 'pipe' },
  );
}

/** Whether a media file has a sound track; throws when ffprobe cannot read the file. */
export function hasSoundTrack(path: string): boolean {
  const streams = execFileSync(
    resolveBinary('ffprobe'),
    ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path],
    { encoding: 'utf8', stdio: 'pipe' },
  );
  return streams.trim() !== '';
}

/** The frames of a clip's video stream, counted: its length without a sound track that runs past the picture. */
export function probeFrameCount(path: string): number {
  const text = execFileSync(
    resolveBinary('ffprobe'),
    ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', path],
    { encoding: 'utf8', stdio: 'pipe' },
  ).trim();
  const count = Number(text.split(',').at(-1));
  if (!Number.isInteger(count) || count <= 0) throw new Error(`Could not count the frames of ${path}.`);
  return count;
}

export function probeDuration(path: string): number {
  const ffprobe = resolveBinary('ffprobe');
  const duration = Number(
    execFileSync(
      ffprobe,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', path],
      // stderr is captured, not inherited: a caller reports the failure itself, without a stray line above its report.
      { encoding: 'utf8', stdio: 'pipe' },
    ).trim(),
  );
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new ValidationError(`Could not read the duration of ${path}.`);
  }
  return duration;
}

/**
 * The audio a lip-sync segment is cut from: an explicit source, else the
 * speaker stem of an episode or meme character, else the lead-vocal stem of a music
 * video when one exists (`audio/stems/lead.wav`, without backing vocals), else
 * its vocal stem.
 */
export function segmentSource(
  kind: ProjectKind,
  options: { source?: string; character?: string },
  hasLeadStem = false,
): string {
  if (options.source) return options.source;
  if (isScriptedKind(kind)) {
    if (!options.character) {
      throw new ValidationError(`A${kind === 'meme' ? ' meme' : 'n episode'} cuts lip-sync audio from a speaker stem. Pass --character <id> or --source <path>.`);
    }
    return `audio/stems/${options.character}.wav`;
  }
  return hasLeadStem ? 'audio/stems/lead.wav' : 'audio/stems/vocals.wav';
}

export interface AudioSegmentOptions {
  source?: string;
  character?: string;
  /** Extra spans to silence, in song seconds. */
  mute?: Span[];
  /** Keep the backing words (parenthesized lyrics) audible; default false. */
  keepBacking?: boolean;
  /** Output format: mp3 (default) or wav (Higgsfield Speak takes WAV only). */
  format?: 'mp3' | 'wav';
}

/**
 * Cut a time range from the vocal stem (or the mix) for a lip-sync shot.
 * Output is a small mono MP3 (or WAV) under assets/audio-segments/<name>.<ext>,
 * so the generated clip lines up exactly with the song at the shot's start time.
 *
 * A lip-sync segment is lead-only: backing words from the timing (parenthesized
 * lyrics) and every `mute` span are silenced with short fades, so the face does
 * not mouth echoes it does not sing.
 */
export async function extractAudioSegment(
  projectDir: string,
  start: number,
  end: number,
  name: string,
  options: AudioSegmentOptions = {},
): Promise<string> {
  const ffmpeg = resolveBinary('ffmpeg');
  const project = await loadProject(projectDir);
  const hasLead = existsSync(resolve(project.paths.root, 'audio/stems/lead.wav'));
  const source = segmentSource(project.config.kind, options, hasLead);
  if (!(Number.isFinite(start) && Number.isFinite(end)) || start < 0 || end <= start) {
    throw new ValidationError(`Invalid segment ${start}s–${end}s.`);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new ValidationError('Segment name must be lowercase letters, digits, and dashes.');
  }
  const input = resolve(project.paths.root, source);
  if (!existsSync(input)) throw new ValidationError(`Missing audio source: ${input}`);
  const format = options.format ?? 'mp3';
  const destination = resolve(project.paths.assets, 'audio-segments', `${name}.${format}`);
  await ensureDir(dirname(destination));

  const timing = project.effectiveTiming ?? project.timing;
  const backing = options.keepBacking || !timing ? [] : backingSpans(timing);
  const mutes = segmentMutes([...backing, ...(options.mute ?? [])], start, end);
  const filter = muteFilter(mutes);
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-loglevel',
      'error',
      '-ss',
      start.toFixed(3),
      '-t',
      (end - start).toFixed(3),
      '-i',
      input,
      ...(filter ? ['-af', filter] : []),
      '-ac',
      '1',
      '-ar',
      '44100',
      ...(format === 'wav' ? ['-c:a', 'pcm_s16le'] : ['-b:a', '128k']),
      '-threads',
      '6',
      destination,
    ],
    { stdio: 'inherit' },
  );
  console.log(`Audio segment ${start.toFixed(3)}s–${end.toFixed(3)}s from ${source} written to ${destination}`);
  for (const span of mutes) {
    console.log(`  muted ${(start + span.start).toFixed(3)}s–${(start + span.end).toFixed(3)}s (backing or --mute)`);
  }
  if (mutes.length === 0) console.log('  no backing spans in this segment');
  return destination;
}

export async function normalizeAudio(projectDir: string, input: string, output?: string): Promise<string> {
  const ffmpeg = resolveBinary('ffmpeg');
  const project = await loadProject(projectDir);
  const source = resolve(input);
  if (!existsSync(source)) throw new ValidationError(`Missing audio input: ${source}`);
  const destination = output ? resolve(output) : resolve(project.paths.root, 'audio', 'song.wav');
  await ensureDir(dirname(destination));
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-i',
      source,
      '-af',
      'loudnorm=I=-14:TP=-1:LRA=11',
      '-ar',
      '48000',
      '-ac',
      '2',
      destination,
    ],
    { stdio: 'inherit' },
  );
  console.log(`Normalized audio written to ${destination}`);
  return destination;
}

const AUDIO_EXTENSIONS = new Set(['.wav', '.mp3', '.flac', '.aif', '.aiff', '.m4a', '.ogg', '.opus']);

/**
 * Find `<dir>/<stem>.<ext>`. A `<stem>.wav` always wins; otherwise exactly one
 * file in another audio format may exist, and it will be converted to WAV.
 */
export function findSourceAudio(dir: string, stem: 'song' | 'vocals'): string | undefined {
  if (!existsSync(dir)) return undefined;
  const matches = readdirSync(dir).filter((file) => {
    const extension = extname(file).toLowerCase();
    return AUDIO_EXTENSIONS.has(extension) && basename(file, extname(file)).toLowerCase() === stem;
  });
  const wav = matches.find((file) => file === `${stem}.wav`);
  if (wav) return join(dir, wav);
  if (matches.length > 1) {
    throw new ValidationError(`More than one ${stem} file in ${dir}: ${matches.join(', ')}. Keep exactly one.`);
  }
  return matches[0] ? join(dir, matches[0]) : undefined;
}

export interface ImportSongOptions {
  song?: string;
  vocals?: string;
  /** Where warnings go (default: the console). */
  warn?: (message: string) => void;
}

/** Convert an audio file to a 48 kHz WAV with the given channel count. */
export function convertAudio(source: string, destination: string, channels: 1 | 2, trim?: { start: number; end: number }): void {
  if (resolve(source) === resolve(destination)) {
    throw new ValidationError(`Cannot convert ${source} onto itself.`);
  }
  const ffmpeg = resolveBinary('ffmpeg');
  const window = trim ? ['-ss', trim.start.toFixed(6), '-t', (trim.end - trim.start).toFixed(6)] : [];
  execFileSync(
    ffmpeg,
    ['-y', '-loglevel', 'error', '-i', source, ...window, '-ar', '48000', '-ac', String(channels), '-c:a', 'pcm_s16le', '-bitexact', destination],
    { stdio: 'inherit' },
  );
}

/** Bring an audio file to `destination` as 48 kHz stereo WAV; a file already there is left untouched. */
function toWav(ffmpeg: string, source: string, destination: string): void {
  if (resolve(source) === resolve(destination)) return;
  execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', source, '-ar', '48000', '-ac', '2', destination], {
    stdio: 'inherit',
  });
  console.log(`Converted ${basename(source)} to ${destination}`);
}

/**
 * Register the finished song. The user puts the mix at audio/song.wav and the
 * vocal stem at audio/stems/vocals.wav; another audio format (song.mp3,
 * stems/vocals.flac, ...) is converted to those paths. A WAV is used as is,
 * without loudness changes. The result is merged into song.json, keeping the
 * metadata the setup skill wrote.
 */
export async function importSong(projectDir: string, options: ImportSongOptions = {}): Promise<void> {
  const ffmpeg = resolveBinary('ffmpeg');
  const warn = options.warn ?? ((message: string) => console.warn(message));
  const project = await loadProject(projectDir);
  const audioDir = join(project.paths.root, 'audio');
  const stemsDir = join(audioDir, 'stems');
  const songWav = join(audioDir, 'song.wav');
  const vocalsWav = join(stemsDir, 'vocals.wav');

  const song = options.song ? resolve(options.song) : findSourceAudio(audioDir, 'song');
  if (!song || !existsSync(song)) {
    throw new ValidationError(
      `No song found. Put the finished mix at ${songWav} (or song.mp3/.flac/.aiff/.m4a/.ogg next to it) or pass --song <file>.`,
    );
  }
  const vocals = options.vocals ? resolve(options.vocals) : findSourceAudio(stemsDir, 'vocals');
  if (vocals && !existsSync(vocals)) throw new ValidationError(`Missing vocal stem: ${vocals}`);

  await ensureDir(audioDir);
  toWav(ffmpeg, song, songWav);
  const duration = probeDuration(songWav);

  if (vocals) {
    await ensureDir(stemsDir);
    toWav(ffmpeg, vocals, vocalsWav);
    const vocalsDuration = probeDuration(vocalsWav);
    if (Math.abs(vocalsDuration - duration) > 0.5) {
      warn(`Warning: the vocal stem is ${vocalsDuration.toFixed(2)} s, the song ${duration.toFixed(2)} s. Export both from the same session so they line up.`);
    }
  } else {
    warn(`No vocal stem at ${vocalsWav}; audio analysis will separate vocals with Demucs.`);
  }

  let existing: Record<string, unknown> = {};
  if (existsSync(project.paths.song)) {
    try {
      existing = JSON.parse(await readFile(project.paths.song, 'utf8')) as Record<string, unknown>;
    } catch {
      throw new ValidationError(`song.json is not valid JSON: ${project.paths.song}`);
    }
  }
  await writeJsonAtomic(project.paths.song, {
    ...existing,
    source: 'import',
    path: 'audio/song.wav',
    duration: Number(duration.toFixed(3)),
    stems: Boolean(vocals),
    ...(vocals ? { vocals: 'audio/stems/vocals.wav' } : {}),
    sourceFiles: {
      song: basename(song),
      ...(vocals ? { vocals: basename(vocals) } : {}),
    },
  });
  console.log(`Song registered: ${duration.toFixed(2)} s${vocals ? ' with vocal stem' : ''}. song.json updated.`);
}

export async function importFootage(
  projectDir: string,
  input: string,
  name: string,
  width = 1920,
  height = 1080,
  fps = 30,
): Promise<string> {
  const ffmpeg = resolveBinary('ffmpeg');
  const project = await loadProject(projectDir);
  const source = resolve(input);
  if (!existsSync(source)) throw new ValidationError(`Missing footage input: ${source}`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new ValidationError('Footage name must be lowercase letters, digits, and dashes.');
  }
  const destination = resolve(project.paths.assets, 'footage', `${name}.mp4`);
  await ensureDir(dirname(destination));
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-i',
      source,
      '-vf',
      `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps}`,
      '-an',
      '-c:v',
      'libx264',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      destination,
    ],
    { stdio: 'inherit' },
  );
  console.log(`Footage proxy written to ${destination}`);
  return destination;
}

export async function extractFrame(
  projectDir: string,
  input: string,
  position: 'first' | 'middle' | 'last' | number,
  output?: string,
): Promise<string> {
  const ffmpeg = resolveBinary('ffmpeg');
  const ffprobe = resolveBinary('ffprobe');
  const project = await loadProject(projectDir);
  const source = resolve(input);
  if (!existsSync(source)) throw new ValidationError(`Missing clip: ${source}`);
  const duration = Number(
    execFileSync(
      ffprobe,
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', source],
      { encoding: 'utf8' },
    ).trim(),
  );
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new ValidationError(`Could not read the duration of ${source}.`);
  }
  if (typeof position === 'number' && (position < 0 || position > duration)) {
    throw new ValidationError(`--at ${position} is outside the clip (0-${duration.toFixed(2)} s).`);
  }
  const timestamp =
    typeof position === 'number'
      ? Math.min(position, Math.max(0, duration - 0.05))
      : position === 'first' ? 0.05 : position === 'middle' ? duration / 2 : Math.max(0, duration - 0.05);
  const label = typeof position === 'number' ? `at-${position.toFixed(2).replace('.', '_')}` : position;
  const destination = output
    ? resolve(output)
    : resolve(project.paths.assets, 'frames', `${basename(source, extname(source))}-${label}.png`);
  await ensureDir(dirname(destination));
  execFileSync(
    ffmpeg,
    ['-y', '-v', 'error', '-threads', '6', '-ss', timestamp.toFixed(3), '-i', source, '-frames:v', '1', '-update', '1', destination],
    { stdio: 'inherit' },
  );
  console.log(`Frame written to ${destination}`);
  return destination;
}

export interface ImportTakesOptions {
  /** Only these line IDs; default: every take file in audio/lines/. */
  lines?: string[];
}

/**
 * Register the user's recordings as takes. A recording goes to
 * audio/lines/<line-id>.wav (or <line-id>.mp3/.flac/..., converted to a 48 kHz
 * mono WAV next to it); a WAV is used as is. Files already registered with the
 * same content are skipped. takes.json records each as `imported`, with the
 * duration and the hash of the line's current text.
 */
export async function importTakes(projectDir: string, options: ImportTakesOptions = {}): Promise<void> {
  const project = requireEpisode(await loadProject(projectDir), 'import-takes', { postCredits: true });
  const linesDir = join(project.paths.root, 'audio', 'lines');
  const lines = new Map(scriptLines(project.script).map(({ line }) => [line.id, line]));
  const takes = loadTakes(project);

  const stems = new Map<string, string[]>();
  if (existsSync(linesDir)) {
    for (const file of readdirSync(linesDir)) {
      const extension = extname(file).toLowerCase();
      if (!AUDIO_EXTENSIONS.has(extension)) continue;
      const stem = basename(file, extname(file));
      stems.set(stem, [...(stems.get(stem) ?? []), file]);
    }
  }

  const wanted = options.lines?.length ? options.lines : [...stems.keys()].sort();
  const issues: string[] = [];
  let imported = 0;
  let unchanged = 0;
  for (const id of wanted) {
    const line = lines.get(id);
    const files = stems.get(id) ?? [];
    if (!line) {
      issues.push(`${id}: no script line with this id`);
      continue;
    }
    if (!isAudibleLine(line)) {
      issues.push(`${id}: a ${line.kind} line has no take`);
      continue;
    }
    if (files.length === 0) {
      issues.push(`${id}: no recording in ${linesDir}`);
      continue;
    }
    const destination = lineTakePath(project, id);
    const others = files.filter((file) => file !== `${id}.wav`);
    if (others.length > 1) {
      issues.push(`${id}: more than one recording (${others.join(', ')}); keep exactly one`);
      continue;
    }
    // A recording in another format is new; it replaces the WAV.
    if (others[0]) {
      convertAudio(join(linesDir, others[0]), destination, 1);
      console.log(`Converted ${others[0]} to ${basename(destination)}`);
    }
    const fileHash = await hashFile(destination);
    const existing = takes.takes[id];
    if (!others[0] && existing?.file_hash === fileHash) {
      unchanged += 1;
      continue;
    }
    takes.takes[id] = {
      source: 'imported',
      duration: Number(probeDuration(destination).toFixed(3)),
      text_hash: textHash(takeSource(line)),
      file_hash: fileHash,
    };
    imported += 1;
  }
  if (issues.length > 0) throw new ValidationError('import-takes cannot register every take', issues);
  await saveTakes(project, takes);
  console.log(`✔ Imported ${imported} take(s); ${unchanged} already registered. takes.json updated.`);
}
