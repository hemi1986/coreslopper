import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ValidationError } from '@coreslopper/core';
import { resolveBinary } from './media.js';

/**
 * A port of the shot library's `snap.py` (ADR 0072, ST-216): speed-ramp the zoom of a crash-zoom render to
 * `TARGET_ZOOM_FRAMES` frames so it snaps the way an editor would cut it. Every frame is compared by SSIM at
 * 32 px wide with the first and the last frame; the zoom is the stretch where the picture stops looking like the
 * opening framing and starts looking like the closing one. The audio over the same stretch is sped up by the same
 * factor with its pitch kept; before and after the window nothing changes apart from the re-encode.
 */

/** How long the zoom lasts after the ramp: 0.125 s at 24 fps, under a crash zoom's 0.2 s. */
export const TARGET_ZOOM_FRAMES = 3;

/**
 * The crash-zoom post-process's cache-key marker. Bump the version when the ramp changes: a cached clip made by an
 * older ramp (or before the ramp existed) must miss instead of being reused unramped (ADR 0041).
 */
export const CRASH_ZOOM_POST_PROCESS_KEY = `crash-zoom-v1-${TARGET_ZOOM_FRAMES}frames`;

/** The window an unramped clip is left as it is for: no zoom found, or a zoom already short enough. */
export interface SnapResult {
  /** Whether the clip was ramped; `file` is `source` when false. */
  ramped: boolean;
  /** The clip to use: `destination` after a ramp, else `source`. */
  file: string;
  /** The zoom window as [start, end) frames, when one was found. */
  window?: [number, number];
  /** The speed factor, rounded to one decimal as the manifest records it, when ramped. */
  factor?: number;
  /** Why an unramped clip was left as rendered. */
  reason?: 'no-window' | 'already-short';
}

function run(binary: 'ffmpeg' | 'ffprobe', args: string[]): string {
  const result = spawnSync(resolveBinary(binary), args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new ValidationError(`${binary} failed: ${(result.stderr ?? '').trim().slice(0, 500)}`);
  }
  return result.stdout ?? '';
}

function frameCount(video: string): number {
  const text = run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0', '-count_frames',
    '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', video,
  ]).trim();
  const count = Number(text.split(',').at(-1));
  if (!Number.isInteger(count) || count <= 0) throw new ValidationError(`Could not count the frames of ${video}.`);
  return count;
}

function similarity(video: string, reference: string, frames: number): number[] {
  const stats = run('ffmpeg', [
    '-v', 'error', '-i', video, '-loop', '1', '-i', reference,
    '-filter_complex', '[0:v]scale=32:-2[a];[a][1:v]ssim=stats_file=-',
    '-frames:v', String(frames), '-f', 'null', '-',
  ]);
  return [...stats.matchAll(/All:(-?[0-9.]+)/g)].map((match) => Number(match[1])).slice(0, frames);
}

/** The zoom, as [start, end) frames: where the picture stops looking like the opening framing, to where it starts
 * looking like the closing one. Comparing against both ends ignores what moves inside a framing (a face reacting),
 * which a frame-to-frame difference would count as zoom. */
export function zoomWindow(video: string): [number, number] | undefined {
  const frames = frameCount(video);
  const directory = mkdtempSync(join(tmpdir(), 'coreslopper-snap-'));
  try {
    const first = join(directory, 'first.png');
    const last = join(directory, 'last.png');
    run('ffmpeg', ['-v', 'error', '-y', '-i', video, '-vf', 'scale=32:-2', '-frames:v', '1', first]);
    run('ffmpeg', ['-v', 'error', '-y', '-sseof', '-0.1', '-i', video, '-vf', 'scale=32:-2', '-update', '1', last]);
    const toFirst = similarity(video, first, frames);
    const toLast = similarity(video, last, frames);
    const n = Math.min(frames, toFirst.length, toLast.length);
    if (n < 20) return undefined;
    const head = Math.max(...toFirst.slice(0, 8));
    const low = Math.min(...toFirst);
    if (head - low < 0.15) return undefined; // the framing never changes much: no zoom
    // The zoom starts once the picture has gone 15% of the way from the opening framing's likeness down to the
    // least alike it gets, and ends once it has come 92% of the way up to the closing framing.
    const crossing = toFirst.findIndex((value) => value < head - 0.15 * (head - low));
    if (crossing < 0) return undefined;
    const start = Math.max(0, crossing - 2);
    const floor = Math.min(...toLast.slice(0, start + 1));
    let end = n - 1;
    for (let index = start; index < n; index += 1) {
      if (toLast[index]! >= floor + 0.92 * (1 - floor)) {
        end = index;
        break;
      }
    }
    if (end <= start) return undefined;
    return [start, end + 1];
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function probeFps(video: string): number {
  const text = run('ffprobe', [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', video,
  ]).trim();
  const [numerator, denominator] = text.split('/');
  const fps = Number(numerator) / Number(denominator || 1);
  if (!Number.isFinite(fps) || fps <= 0) throw new ValidationError(`Could not read the frame rate of ${video}.`);
  return fps;
}

function hasAudio(video: string): boolean {
  return Boolean(
    run('ffprobe', [
      '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', video,
    ]).trim(),
  );
}

function atempo(factor: number): string {
  const stages: string[] = [];
  let remaining = factor;
  while (remaining > 2.0) {
    stages.push('atempo=2.0');
    remaining /= 2.0;
  }
  stages.push(`atempo=${remaining.toFixed(4)}`);
  return stages.join(',');
}

/** Write the zoom ramped to about `TARGET_ZOOM_FRAMES` frames to `destination`; leaves `source` untouched. Copies
 * nothing when there is no zoom window or it is already short. */
export function snapClip(source: string, destination: string): SnapResult {
  const window = zoomWindow(source);
  if (!window) return { ramped: false, file: source, reason: 'no-window' };
  const [start, end] = window;
  if (end - start <= TARGET_ZOOM_FRAMES) {
    return { ramped: false, file: source, window, reason: 'already-short' };
  }
  const fps = probeFps(source);
  const factor = (end - start) / TARGET_ZOOM_FRAMES;
  const t0 = start / fps;
  const t1 = end / fps;
  const fpsText = Number(fps.toPrecision(6)).toString();
  let graph =
    `[0:v]trim=end=${t0},setpts=PTS-STARTPTS[v0];` +
    `[0:v]trim=start=${t0}:end=${t1},setpts=(PTS-STARTPTS)/${factor.toFixed(4)}[v1];` +
    `[0:v]trim=start=${t1},setpts=PTS-STARTPTS[v2];` +
    `[v0][v1][v2]concat=n=3:v=1:a=0,fps=${fpsText}[v]`;
  const maps = ['-map', '[v]'];
  if (hasAudio(source)) {
    graph +=
      `;[0:a]atrim=end=${t0},asetpts=PTS-STARTPTS[a0];` +
      `[0:a]atrim=start=${t0}:end=${t1},asetpts=PTS-STARTPTS,${atempo(factor)}[a1];` +
      `[0:a]atrim=start=${t1},asetpts=PTS-STARTPTS[a2];` +
      `[a0][a1][a2]concat=n=3:v=0:a=1[a]`;
    maps.push('-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
  }
  mkdirSync(dirname(destination), { recursive: true });
  run('ffmpeg', [
    '-v', 'error', '-y', '-i', source, '-filter_complex', graph, ...maps,
    '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', destination,
  ]);
  return { ramped: true, file: destination, window, factor: Math.round(factor * 10) / 10 };
}
