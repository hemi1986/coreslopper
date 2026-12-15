// ST-206: a pose track is rendered as a control video – the skeleton on a black frame, no pixel of the reference clip.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { POSE_KEYPOINTS, PoseTrackSchema, type PoseTrack } from '../packages/core/src/index.ts';
import { drawnLimbs, renderPoseControl, renderPoseFrame, unusableReason } from '../packages/cli/src/pose-control.ts';
import { mediaInfo } from '../packages/cli/src/image-ops.ts';

type Joint = [number, number, number];
const BASE: Record<string, [number, number]> = {
  nose: [0.5, 0.2], left_eye: [0.51, 0.19], right_eye: [0.49, 0.19], left_ear: [0.52, 0.2], right_ear: [0.48, 0.2],
  left_shoulder: [0.55, 0.3], right_shoulder: [0.45, 0.3], left_elbow: [0.6, 0.4], right_elbow: [0.4, 0.4],
  left_wrist: [0.62, 0.5], right_wrist: [0.38, 0.5], left_hip: [0.53, 0.5], right_hip: [0.47, 0.5],
  left_knee: [0.53, 0.7], right_knee: [0.47, 0.7], left_ankle: [0.53, 0.9], right_ankle: [0.47, 0.9],
};
const figure = (confidence: Record<string, number> = {}): Joint[] => POSE_KEYPOINTS.map((name) => [BASE[name]![0], BASE[name]![1], confidence[name] ?? 0.9]);

function track(frames: PoseTrack['frames'], quality: Partial<PoseTrack['quality']> = {}): PoseTrack {
  return PoseTrackSchema.parse({
    version: 1,
    source: { file: 'dance.mp4', from: 2, to: 2 + frames.length / 12, fps: 12, width: 1080, height: 1920, aspect: 0.5625 },
    engine: { name: 'rtmlib' },
    person: 'largest',
    smoothing: { filter: 'one-euro', minCutoff: 1.2, beta: 0.4, dCutoff: 1, maxGap: 0.3 },
    keypoints: [...POSE_KEYPOINTS],
    frames,
    quality: {
      frames: frames.length, detected: frames.length, interpolated: 0, missing: 0, detectionRate: 1, meanConfidence: 0.9,
      limbs: {}, jitterRaw: 0.5, jitter: 0.2, peopleMax: 1, severalPeople: 0, cuts: [], gaps: [], warnings: [], ...quality,
    },
  });
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const lit = (pixels: Buffer) => { let count = 0; for (let i = 0; i < pixels.length; i += 3) if (pixels[i] || pixels[i + 1] || pixels[i + 2]) count += 1; return count; };
const at = (pixels: Buffer, width: number, x: number, y: number) => [...pixels.subarray((y * width + x) * 3, (y * width + x) * 3 + 3)];

describe('a pose track is rendered as a control video (ST-206)', () => {
  it('ST-206: the control clip of a fixture pose track has the window\'s frame count and size', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-posecontrol-'));
    dirs.push(dir);
    const frames = Array.from({ length: 12 }, (_, index) => ({ t: index / 12, k: figure() }));
    const result = await renderPoseControl(track(frames), join(dir, 'poses', 'dance.control.mp4'), { id: 'dance' });
    // The source's aspect (1080x1920) at about 0.92 megapixels, both sides multiples of 32.
    expect(result).toMatchObject({ width: 704, height: 1280, frames: 12 });
    const info = mediaInfo(result.output);
    expect(info).toMatchObject({ kind: 'video', width: 704, height: 1280, fps: 12, frames: 12 });
    const given = await renderPoseControl(track(frames), join(dir, 'given.mp4'), { id: 'dance', width: 320, height: 576 });
    expect(mediaInfo(given.output)).toMatchObject({ width: 320, height: 576 });
    expect(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', given.output], { encoding: 'utf8' }).trim()).toBe('video');
  });

  it('ST-206: a low-confidence keypoint leaves no pixel', () => {
    const t = track([{ t: 0, k: figure() }, { t: 1 / 12, k: figure({ left_wrist: 0.1, left_elbow: 0.1 }) }]);
    const full = renderPoseFrame(t, t.frames[0]!, 128, 224);
    const without = renderPoseFrame(t, t.frames[1]!, 128, 224);
    // The wrist point is at x 0.62, y 0.5; with the elbow and wrist unseen no limb ends there.
    expect(at(full, 128, Math.round(0.62 * 128), Math.round(0.5 * 224))).not.toEqual([0, 0, 0]);
    expect(at(without, 128, Math.round(0.62 * 128), Math.round(0.5 * 224))).toEqual([0, 0, 0]);
    expect(drawnLimbs(t, t.frames[1]!).map((limb) => `${limb.from}-${limb.to}`)).not.toContain('left_elbow-left_wrist');
    expect(drawnLimbs(t, t.frames[1]!).map((limb) => `${limb.from}-${limb.to}`)).not.toContain('left_shoulder-left_elbow');
    expect(lit(without)).toBeLessThan(lit(full));
  });

  it('ST-206: a frame without a person is black', () => {
    const t = track([{ t: 0, k: null }]);
    expect(lit(renderPoseFrame(t, t.frames[0]!, 64, 96))).toBe(0);
  });

  it('draws the limbs in the OpenPose colours and holds nothing of the source', () => {
    const t = track([{ t: 0, k: figure() }]);
    const pixels = renderPoseFrame(t, t.frames[0]!, 256, 448);
    // The right upper arm is orange-yellow (255, 170, 0); its middle is away from the joint dots.
    const middle = at(pixels, 256, Math.round(((0.45 + 0.4) / 2) * 256), Math.round(((0.3 + 0.4) / 2) * 448));
    expect(middle).toEqual([255, 170, 0]);
  });

  it('ST-206: a pose track whose quality report says it is not usable is refused with the report\'s reason', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-posecontrol-'));
    dirs.push(dir);
    const weak = track([{ t: 0, k: null }, { t: 1 / 12, k: figure() }], { detected: 1, detectionRate: 0.3, warnings: ['person found in only 30% of frames'] });
    expect(unusableReason(weak)).toBe('person found in only 30% of frames');
    await expect(renderPoseControl(weak, join(dir, 'x.mp4'), { id: 'dance' })).rejects.toThrow('The pose track dance is not usable as a control video: person found in only 30% of frames');
  });

  it('refuses sides that are no multiple of 32 and a width without a height', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-posecontrol-'));
    dirs.push(dir);
    const t = track([{ t: 0, k: figure() }]);
    await expect(renderPoseControl(t, join(dir, 'x.mp4'), { id: 'd', width: 300, height: 576 })).rejects.toThrow('multiples of 32');
    await expect(renderPoseControl(t, join(dir, 'x.mp4'), { id: 'd', width: 320 })).rejects.toThrow('--width and --height together');
  });
});
