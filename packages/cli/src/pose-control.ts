import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { ValidationError, loadProject, parsePoseTrack, telaSize, type PoseTrack } from '@coreslopper/core';
import { resolveBinary } from './media.js';

/**
 * A **Pose Track** as a **Control Video** (ST-206): the skeleton of the 17 body keypoints on a black frame, in the limb
 * colours of the OpenPose body format, one frame per frame of the track at its frame rate. The preview of `pose-extract`
 * shows the reference clip and is for review only; this file holds no pixel of it.
 */

/** A keypoint below this confidence is not drawn, as in `samplePoseTrack`. */
export const POSE_CONTROL_CONFIDENCE = 0.3;
/** A track in which the person is found in fewer frames than this is no motion source. */
export const POSE_CONTROL_MIN_DETECTION = 0.5;

type Point = [number, number];
type Frame = Map<string, Point>;

/** OpenPose's COCO limbs and their colours (RGB), from the neck (mid-shoulder) outwards. */
export const OPENPOSE_LIMBS: ReadonlyArray<{ from: string; to: string; color: readonly [number, number, number] }> = [
  { from: 'neck', to: 'right_shoulder', color: [255, 0, 0] },
  { from: 'neck', to: 'left_shoulder', color: [255, 85, 0] },
  { from: 'right_shoulder', to: 'right_elbow', color: [255, 170, 0] },
  { from: 'right_elbow', to: 'right_wrist', color: [255, 255, 0] },
  { from: 'left_shoulder', to: 'left_elbow', color: [170, 255, 0] },
  { from: 'left_elbow', to: 'left_wrist', color: [85, 255, 0] },
  { from: 'neck', to: 'right_hip', color: [0, 255, 0] },
  { from: 'right_hip', to: 'right_knee', color: [0, 255, 85] },
  { from: 'right_knee', to: 'right_ankle', color: [0, 255, 170] },
  { from: 'neck', to: 'left_hip', color: [0, 255, 255] },
  { from: 'left_hip', to: 'left_knee', color: [0, 170, 255] },
  { from: 'left_knee', to: 'left_ankle', color: [0, 85, 255] },
  { from: 'neck', to: 'nose', color: [0, 0, 255] },
  { from: 'nose', to: 'right_eye', color: [85, 0, 255] },
  { from: 'right_eye', to: 'right_ear', color: [170, 0, 255] },
  { from: 'nose', to: 'left_eye', color: [255, 0, 255] },
  { from: 'left_eye', to: 'left_ear', color: [255, 0, 170] },
];

/** The joints of a frame that are seen: confident keypoints, plus the neck when both shoulders are. */
function seen(track: PoseTrack, frame: PoseTrack['frames'][number], gate: number): Frame {
  const joints: Frame = new Map();
  if (!frame.k) return joints;
  track.keypoints.forEach((name, index) => {
    const point = frame.k![index]!;
    if (point[2] >= gate) joints.set(name, [point[0], point[1]]);
  });
  const left = joints.get('left_shoulder');
  const right = joints.get('right_shoulder');
  if (left && right) joints.set('neck', [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]);
  return joints;
}

/** The limbs of a frame that are drawn: both ends seen. */
export function drawnLimbs(track: PoseTrack, frame: PoseTrack['frames'][number], gate = POSE_CONTROL_CONFIDENCE) {
  const joints = seen(track, frame, gate);
  return OPENPOSE_LIMBS.flatMap((limb) => {
    const a = joints.get(limb.from);
    const b = joints.get(limb.to);
    return a && b ? [{ ...limb, a, b }] : [];
  });
}

/** One RGB frame (`width * height * 3` bytes), black with the thick limbs and the joint dots. */
export function renderPoseFrame(track: PoseTrack, frame: PoseTrack['frames'][number], width: number, height: number, gate = POSE_CONTROL_CONFIDENCE): Buffer {
  const pixels = Buffer.alloc(width * height * 3);
  const thickness = Math.max(2, Math.round(height / 90));
  const paint = (x: number, y: number, color: readonly [number, number, number]) => {
    const at = (y * width + x) * 3;
    pixels[at] = color[0];
    pixels[at + 1] = color[1];
    pixels[at + 2] = color[2];
  };
  const stamp = (cx: number, cy: number, radius: number, color: readonly [number, number, number]) => {
    for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(height - 1, Math.ceil(cy + radius)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(width - 1, Math.ceil(cx + radius)); x += 1) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius * radius) paint(x, y, color);
      }
    }
  };
  for (const limb of drawnLimbs(track, frame, gate)) {
    const [ax, ay] = [limb.a[0] * width, limb.a[1] * height];
    const [bx, by] = [limb.b[0] * width, limb.b[1] * height];
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
    for (let step = 0; step <= steps; step += 1) stamp(ax + ((bx - ax) * step) / steps, ay + ((by - ay) * step) / steps, thickness / 2, limb.color);
    stamp(bx, by, thickness * 0.9, limb.color);
  }
  return pixels;
}

export interface PoseControlOptions {
  /** The track id: `assets/poses/<id>.json` is read and `<id>.control.mp4` written next to it. */
  id: string;
  width?: number;
  height?: number;
}

export interface PoseControlDeps {
  /** Encodes raw RGB frames into the clip; default ffmpeg. */
  encode?: (frames: AsyncIterable<Buffer>, file: string, size: { width: number; height: number }, fps: number) => Promise<void>;
}

/** Why a track is no motion source, from its quality report; undefined when it is usable. */
export function unusableReason(track: PoseTrack): string | undefined {
  const q = track.quality;
  if (q.detected > 0 && q.detectionRate >= POSE_CONTROL_MIN_DETECTION) return undefined;
  const reported = q.warnings.find((warning) => warning.startsWith('person found in only'));
  return reported ?? `person found in ${Math.round(q.detectionRate * 100)}% of frames`;
}

async function encodeWithFfmpeg(frames: AsyncIterable<Buffer>, file: string, size: { width: number; height: number }, fps: number): Promise<void> {
  const child = spawn(
    resolveBinary('ffmpeg'),
    ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${size.width}x${size.height}`, '-framerate', String(fps), '-i', '-', '-an', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  );
  const done = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new ValidationError(`ffmpeg could not encode the control clip (exit ${code}).`))));
  });
  for await (const frame of frames) {
    if (!child.stdin.write(frame)) await new Promise((resolve) => child.stdin.once('drain', resolve));
  }
  child.stdin.end();
  await done;
}

/** The control clip of a track at `output`: refuses an unusable track, takes the size or the source's aspect. */
export async function renderPoseControl(
  track: PoseTrack,
  output: string,
  options: { id: string; width?: number; height?: number },
  deps: PoseControlDeps = {},
): Promise<{ output: string; width: number; height: number; frames: number }> {
  const reason = unusableReason(track);
  if (reason) throw new ValidationError(`The pose track ${options.id} is not usable as a control video: ${reason}`);
  if ((options.width === undefined) !== (options.height === undefined)) throw new ValidationError('Give --width and --height together, or neither: the source\'s aspect is the default.');
  const size = options.width !== undefined && options.height !== undefined ? { width: options.width, height: options.height } : telaSize(track.source.width, track.source.height, 0.92);
  for (const side of [size.width, size.height]) {
    if (!Number.isInteger(side) || side < 32 || side % 32 !== 0) throw new ValidationError(`The control clip's sides are multiples of 32; ${size.width}x${size.height} is not.`);
  }
  await mkdir(dirname(output), { recursive: true });
  async function* frames() {
    for (const frame of track.frames) yield renderPoseFrame(track, frame, size.width, size.height);
  }
  await (deps.encode ?? encodeWithFfmpeg)(frames(), output, size, track.source.fps);
  return { output, ...size, frames: track.frames.length };
}

/** Writes `assets/poses/<id>.control.mp4` from `assets/poses/<id>.json`; returns the file. */
export async function poseControl(projectDir: string, options: PoseControlOptions, deps: PoseControlDeps = {}): Promise<{ output: string; width: number; height: number; frames: number }> {
  const poses = join((await loadProject(projectDir)).paths.assets, 'poses');
  const input = join(poses, `${options.id}.json`);
  if (!existsSync(input)) throw new ValidationError(`Missing pose track: ${input}. Run pose-extract --name ${options.id} first.`);
  const track = parsePoseTrack(JSON.parse(await readFile(input, 'utf8')), relative(process.cwd(), input));
  return renderPoseControl(track, join(poses, `${options.id}.control.mp4`), options, deps);
}
