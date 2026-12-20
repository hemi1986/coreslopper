import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { imageSize } from '../packages/cli/src/clip-options.ts';
import {
  clipFrame,
  clipFrameAt,
  clipFrames,
  editSize,
  formatMediaInfo,
  imagePsnr,
  makeSheet,
  mediaInfo,
  parseBox,
  pasteFilter,
  sheetLayout,
  snapBoxAspect,
} from '../packages/cli/src/image-ops.ts';
import { extractFrame, resolveBinary } from '../packages/cli/src/media.ts';
import { reviewImage } from '../packages/cli/src/review-image.ts';

let ffmpeg: string | undefined;
try {
  ffmpeg = resolveBinary('ffmpeg');
  resolveBinary('ffprobe');
} catch {
  ffmpeg = undefined;
}

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coreslopper-image-ops-'));
  temporary.push(dir);
  return dir;
}

function demoProject(): string {
  const project = join(tempDir(), 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), project, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  mkdirSync(join(project, 'assets', 'keyframes'), { recursive: true });
  return project;
}

/** A solid-colour PNG, or a test clip that fades from red to blue. */
function solid(path: string, color: string, size = '320x180'): string {
  execFileSync(ffmpeg!, ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=${size}`, '-frames:v', '1', path]);
  return path;
}

function fadeClip(path: string): string {
  execFileSync(ffmpeg!, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'color=red:s=320x180:d=2:r=24',
    '-f', 'lavfi', '-i', 'color=blue:s=320x180:d=2:r=24',
    '-filter_complex', '[0:v][1:v]blend=all_expr=A*(1-T/2)+B*(T/2)',
    '-pix_fmt', 'yuv420p', path,
  ]);
  return path;
}

/** Mean RGB of a region, read from raw pixels. */
function pixel(path: string, x: number, y: number): number[] {
  const raw = execFileSync(ffmpeg!, ['-v', 'error', '-i', path, '-vf', `crop=2:2:${x}:${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', '-']);
  return [raw[0]!, raw[1]!, raw[2]!];
}

describe('parseBox', () => {
  const image = { width: 1000, height: 2000 };
  it('reads fractions and pixels, clamped to the image with even sizes', () => {
    expect(parseBox('0.1,0.25,0.5,0.25', image)).toEqual({ x: 100, y: 500, width: 500, height: 500 });
    expect(parseBox('300,820,401,333', image)).toEqual({ x: 300, y: 820, width: 400, height: 332 });
    expect(parseBox('900,1900,400,400', image)).toEqual({ x: 900, y: 1900, width: 100, height: 100 });
  });
  it('rejects a malformed box', () => {
    expect(() => parseBox('1,2,3', image)).toThrow(/x,y,w,h/);
    expect(() => parseBox('0.1,0.1,0,0.2', image)).toThrow(/no area/);
    expect(() => parseBox('a,b,c,d', image)).toThrow(/x,y,w,h/);
  });
});

describe('edit and sheet geometry', () => {
  it('scales the long side of a crop to the edit size in multiples of 16', () => {
    expect(editSize({ width: 500, height: 250 })).toEqual({ width: 1024, height: 512 });
    expect(editSize({ width: 360, height: 420 }, 1024)).toEqual({ width: 880, height: 1024 });
  });

  it('feathers only the sides that lie inside the image', () => {
    const image = { width: 1000, height: 1000 };
    const inner = pasteFilter({ x: 100, y: 100, width: 200, height: 200 }, image, 24);
    expect(inner).toContain("a='255*clip(min(min(min((X+1)/24,(Y+1)/24),(W-X)/24),(H-Y)/24),0,1)'");
    expect(inner).toContain('overlay=100:100:format=rgb');
    const corner = pasteFilter({ x: 0, y: 0, width: 200, height: 200 }, image, 24);
    expect(corner).toContain("a='255*clip(min((W-X)/24,(H-Y)/24),0,1)'");
    expect(pasteFilter({ x: 0, y: 0, width: 1000, height: 1000 }, image, 24)).toContain("a='255'");
  });

  it('grows a box to the nearest standard aspect, centred and inside the image', () => {
    const image = { width: 928, height: 1632 };
    // 594x490 (1.21) is nearest to 5:4: the width grows around the old centre.
    expect(snapBoxAspect({ x: 167, y: 98, width: 594, height: 490 }, image)).toEqual({
      box: { x: 158, y: 98, width: 612, height: 490 },
      ratio: '5:4',
    });
    // A box at the image edge is shifted inward, not cut.
    expect(snapBoxAspect({ x: 0, y: 0, width: 300, height: 200 }, image).box).toMatchObject({ x: 0, y: 0, width: 300 });
    // An exact ratio stays as it is.
    expect(snapBoxAspect({ x: 10, y: 10, width: 400, height: 400 }, image)).toEqual({ box: { x: 10, y: 10, width: 400, height: 400 }, ratio: '1:1' });
  });

  it('covers the box with the patch instead of stretching it', () => {
    const filter = pasteFilter({ x: 10, y: 20, width: 600, height: 480 }, { width: 1000, height: 1000 }, 24);
    expect(filter).toContain('scale=600:480:force_original_aspect_ratio=increase:flags=lanczos,crop=600:480');
  });

  it('lays tiles out left to right, then the next row', () => {
    const layout = sheetLayout(5, { width: 1080, height: 1920 }, { height: 640, columns: 3 });
    expect(layout).toMatchObject({ cell: { width: 360, height: 640 }, columns: 3, rows: 2 });
    expect(layout.positions).toEqual(['0_0', '360_0', '720_0', '0_640', '360_640']);
    expect(sheetLayout(2, { width: 16, height: 9 }).columns).toBe(2);
  });
});

describe.skipIf(!ffmpeg)('with ffmpeg', () => {
  it('probes an image and a clip', () => {
    const dir = tempDir();
    const png = solid(join(dir, 'a.png'), 'red');
    const clip = fadeClip(join(dir, 'c.mp4'));
    expect(mediaInfo(png)).toMatchObject({ kind: 'image', width: 320, height: 180 });
    const info = mediaInfo(clip);
    expect(info).toMatchObject({ kind: 'video', width: 320, height: 180, fps: 24, frames: 48 });
    expect(formatMediaInfo(info)).toMatch(/video · 320x180 · 2\.00 s · 24 fps · 48 frames · h264 · no audio/);
    expect(() => mediaInfo(join(dir, 'missing.png'))).toThrow(/Missing file/);
  });

  it('extracts the first, middle, and last frame of a clip', async () => {
    const dir = tempDir();
    const frames = await clipFrames(fadeClip(join(dir, 'shot-001-a1.mp4')), join(dir, 'frames'));
    expect(frames.map((frame) => frame.slice(dir.length + 1))).toEqual([
      'frames/shot-001-a1-first.png',
      'frames/shot-001-a1-middle.png',
      'frames/shot-001-a1-last.png',
    ]);
    const [first, , last] = frames.map((frame) => pixel(frame, 100, 100));
    expect(first![0]).toBeGreaterThan(200);
    expect(first![2]).toBeLessThan(60);
    expect(last![2]).toBeGreaterThan(200);
    expect(last![0]).toBeLessThan(60);
  });

  it('extracts the frame at a given time', async () => {
    const project = demoProject();
    const clip = fadeClip(join(project, 'assets/fade.mp4'));
    const frame = await extractFrame(project, clip, 1.9);
    expect(frame).toMatch(/assets\/frames\/fade-at-1_90\.png$/);
    expect(pixel(frame, 100, 100)[2]).toBeGreaterThan(200);
    await expect(extractFrame(project, clip, 5)).rejects.toThrow(/outside the clip/);
  });

  it('writes the last frame to --out when the sound track runs longer than the picture', async () => {
    const project = demoProject();
    const clip = join(project, 'assets/long-sound.mp4');
    execFileSync(ffmpeg!, [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=blue:s=320x180:d=2:r=24',
      '-f', 'lavfi', '-i', 'sine=d=3',
      '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip,
    ]);
    const out = join(project, 'frames/end.png');
    expect(await extractFrame(project, clip, 'last', out)).toBe(out);
    expect(pixel(out, 100, 100)[2]).toBeGreaterThan(200);
    const chained = await clipFrame(clip, 'last', join(project, 'frames/chain.png'));
    expect(pixel(chained, 100, 100)[2]).toBeGreaterThan(200);
  });

  it("takes a clip's frame at a second for a guide frame review", async () => {
    const dir = tempDir();
    const clip = fadeClip(join(dir, 'c.mp4'));
    const early = await clipFrameAt(clip, 0.25, join(dir, 'frames', 'early.png'));
    const late = await clipFrameAt(clip, 1.75, join(dir, 'frames', 'late.png'));
    expect(pixel(early, 100, 100)[0]).toBeGreaterThan(150);
    expect(pixel(late, 100, 100)[2]).toBeGreaterThan(150);
    await expect(clipFrameAt(clip, 5, join(dir, 'frames', 'beyond.png'))).rejects.toThrow(/Could not read the frame at 5 s/);
  });

  it('measures how far an image is from a reference', () => {
    const dir = tempDir();
    const red = solid(join(dir, 'red.png'), 'red');
    expect(imagePsnr(red, solid(join(dir, 'red-large.png'), 'red', '640x360'))).toBeGreaterThan(40);
    expect(imagePsnr(red, solid(join(dir, 'blue.png'), 'blue'))).toBeLessThan(10);
  });

  it('writes a sheet of the expected size, also zoomed', async () => {
    const dir = tempDir();
    const images = ['red', 'green', 'blue'].map((color) => solid(join(dir, `${color}.png`), color));
    const sheet = await makeSheet(images, join(dir, 'sheets', 'all.png'), { height: 90 });
    expect(imageSize(sheet)).toEqual({ width: 480, height: 90 });
    expect(pixel(sheet, 200, 40)[1]).toBeGreaterThan(100);
    const zoom = await makeSheet(images.slice(0, 2), join(dir, 'zoom.png'), { height: 100, box: '0,0,0.5,0.5', columns: 1 });
    expect(imageSize(zoom)).toEqual({ width: 178, height: 200 });
    await expect(makeSheet([], join(dir, 'none.png'))).rejects.toThrow(/at least one/);
  });

  it('reviews a clip by its frames and measures the start frame against the keyframe', async () => {
    const project = demoProject();
    const shot = 'shot-001';
    solid(join(project, `assets/keyframes/${shot}.png`), 'blue');
    mkdirSync(join(project, 'assets/clips/attempts'), { recursive: true });
    const clip = fadeClip(join(project, `assets/clips/attempts/${shot}-a1.mp4`));
    let prompt = '';
    const verdict = await reviewImage(project, {
      clip,
      shot,
      runner: async (text) => {
        prompt = text;
        return JSON.stringify({ structured_output: { verdict: 'fail', score: 3, issues: ['framing drifted -> hold the keyframe'], fix_prompt: 'none' } });
      },
    });
    expect(prompt).toContain('by exactly these frames (first, middle, last)');
    expect(prompt).toContain(`${shot}-a1-first.png`);
    expect(prompt).toMatch(/first frame differs from it \(PSNR [\d.]+ dB\)/);
    expect(verdict).toMatchObject({ verdict: 'fail', subject: shot, clip: expect.stringContaining(`${shot}-a1.mp4`) });
    expect(verdict.startFramePsnr).toBeLessThan(15);
    expect(verdict.image).toContain(`review/frames/${shot}-a1-first.png`);

    // A clip that starts on its keyframe is not flagged.
    solid(join(project, `assets/keyframes/${shot}.png`), 'red');
    await reviewImage(project, {
      clip,
      shot,
      attempt: 2,
      runner: async (text) => {
        prompt = text;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(prompt).toContain('starts from the approved keyframe');
  });

  /** A demo project with shot-001's keyframe, its clip, a Ripple attempt of it and the Ripple's record. */
  function rippled(record: Record<string, unknown> = {}) {
    const project = demoProject();
    const shot = 'shot-001';
    solid(join(project, `assets/keyframes/${shot}.png`), 'blue');
    for (const dir of ['assets/clips/attempts', 'assets/ripples', 'assets/review']) mkdirSync(join(project, dir), { recursive: true });
    const original = fadeClip(join(project, `assets/clips/${shot}.mp4`));
    const attempt = fadeClip(join(project, `assets/clips/attempts/${shot}-a3.mp4`));
    solid(join(project, `assets/ripples/${shot}-a3-edited.png`), 'green');
    const line = { clip: `assets/clips/${shot}.mp4`, second: 1, out: `assets/clips/attempts/${shot}-a3.mp4`, attempt: 3, frame: `assets/ripples/${shot}-a3-frame.png`, edited: `assets/ripples/${shot}-a3-edited.png`, replaced: false, change: 'her raincoat is red', references: [], subject: shot, time: new Date().toISOString(), ...record };
    writeFileSync(join(project, 'assets/review/ripples.jsonl'), `{torn\n${JSON.stringify(line)}\n`);
    return { project, shot, original, attempt };
  }

  /** The review prompt of a clip and its verdict. */
  async function reviewPrompt(project: string, clip: string, shot: string): Promise<{ prompt: string; verdict: Awaited<ReturnType<typeof reviewImage>> }> {
    let prompt = '';
    const verdict = await reviewImage(project, {
      clip,
      shot,
      attempt: 3,
      runner: async (text) => {
        prompt = text;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    return { prompt, verdict };
  }

  const RIPPLE_LINE = /The clip is a Ripple attempt: its frame at 1 s was edited \("her raincoat is red", the edited frame \S*assets\/ripples\/shot-001-a3-edited\.png\)/;

  it('judges a Ripple attempt against its edited frame and change, not against the keyframe', async () => {
    const { project, shot, attempt } = rippled();
    const { prompt, verdict } = await reviewPrompt(project, attempt, shot);
    expect(prompt).toMatch(RIPPLE_LINE);
    expect(prompt).toContain('a Ripple attempt whose change does not hold from the first frame to the last, or that changes more than the change asks');
    // The first frame is not measured against the keyframe: the change may touch it too.
    expect(prompt).not.toContain('PSNR');
    expect(prompt).not.toContain('starts from the approved keyframe');
    expect(verdict).not.toHaveProperty('startFramePsnr');
  });

  it('finds a replacing Ripple by its clip, and leaves the original clip of a Ripple and a file written after the record alone', async () => {
    const replaced = rippled({ replaced: true });
    expect((await reviewPrompt(replaced.project, replaced.original, replaced.shot)).prompt).toMatch(RIPPLE_LINE);

    // Without --replace the clip is still the original: it is measured against its keyframe.
    const kept = rippled();
    const original = await reviewPrompt(kept.project, kept.original, kept.shot);
    expect(original.prompt).not.toContain('Ripple attempt:');
    expect(original.verdict.startFramePsnr).toBeLessThan(15);

    // A queue generation that later took the attempt's path is a new clip, not the Ripple.
    const stale = rippled({ time: new Date(Date.now() - 60_000).toISOString() });
    const regenerated = await reviewPrompt(stale.project, stale.attempt, stale.shot);
    expect(regenerated.prompt).not.toContain('Ripple attempt:');
    expect(regenerated.prompt).toMatch(/PSNR [\d.]+ dB/);
  });
});
