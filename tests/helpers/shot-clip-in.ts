// A workspace with one AI-clip shot "shot-004" of 3 seconds, its clip file written by ffmpeg, and its clip in-point
// (ST-217). Shared by the props/component tests and the opt-in render test.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { stringify } from 'yaml';
import { resolveBinary } from '../../packages/cli/src/media.ts';
import { localMotionWorkspace, type KitWorkspace } from './local-motion-workspace.ts';

export const CLIP_ASSET = 'assets/clips/shot-004.mp4';

/** A 3-second timing of one section "scene", so shot-004 spans the whole video. */
const TIMING = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 3, sampleRate: 48_000 },
  bpm: 120,
  beats: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  downbeats: [0, 1, 2, 3],
  onsets: [0, 0.5, 1, 1.5, 2, 2.5, 3],
  energy: { hop: 512, fps: 10, values: [0.5] },
  sections: [{ id: 'scene', label: 'Scene', start: 0, end: 3, confidence: 1, sources: ['fixture'] }],
  lines: [],
  meta: { generator: 'test' },
};

/**
 * Writes a 30 fps clip of `seconds` to `file`; with `splitAt`, the frames before `splitAt` are red and the rest green.
 */
export function writeClip(file: string, seconds: number, splitAt?: number): void {
  mkdirSync(dirname(file), { recursive: true });
  const frames = Math.round(seconds * 30);
  const head = splitAt === undefined ? 0 : Math.round(splitAt * 30);
  const ffmpeg = resolveBinary('ffmpeg');
  const common = ['-y', '-v', 'error', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', file];
  if (splitAt === undefined || head <= 0 || head >= frames) {
    execFileSync(ffmpeg, ['-f', 'lavfi', '-i', `color=c=black:s=160x90:r=30:d=${frames / 30}`, ...common]);
    return;
  }
  execFileSync(ffmpeg, [
    '-f', 'lavfi', '-i', 'color=c=red:s=160x90:r=30',
    '-f', 'lavfi', '-i', 'color=c=green:s=160x90:r=30',
    '-filter_complex',
    `[0:v]trim=end_frame=${head},setpts=PTS-STARTPTS[a];[1:v]trim=end_frame=${frames - head},setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1[v]`,
    '-map', '[v]', '-frames:v', String(frames),
    ...common,
  ]);
}

/** The workspace with the clip and a one-shot storyboard for it. */
export async function clipWorkspace(options: { clipIn?: number; clipSeconds?: number; splitAt?: number } = {}): Promise<KitWorkspace> {
  const { clipIn, clipSeconds = 5.17, splitAt } = options;
  const target = await localMotionWorkspace();
  await writeFile(join(target.projectDir, 'timing.json'), `${JSON.stringify(TIMING, null, 2)}\n`);
  await writeFile(
    join(target.projectDir, 'storyboard.yaml'),
    stringify({
      version: 1,
      shots: [
        {
          id: 'shot-004',
          section: 'scene',
          start: { type: 'time', seconds: 0 },
          end: { type: 'time', seconds: 3 },
          source: 'ai-clip',
          description: 'A camera move that starts two seconds in.',
          prompts: { keyframe: 'assets/keyframes/shot-004.png', video: 'A slow camera move.' },
          asset: CLIP_ASSET,
          ...(clipIn === undefined ? {} : { clipIn }),
          refs: { style: [], characters: [] },
        },
      ],
    }),
  );
  writeClip(join(target.projectDir, CLIP_ASSET), clipSeconds, splitAt);
  return target;
}
