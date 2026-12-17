// Real WebGL renders of the Blockout composition (ST-223). Needs the Remotion browser and ffmpeg; opt-in with
// CORESLOPPER_RENDER_TESTS=1, like the other *-render tests.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bundle } from '@remotion/bundler';
import { BlockoutSchema, hashFile, type Blockout } from '@coreslopper/core';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { BLOCKOUT_HEIGHT, BLOCKOUT_WIDTH, cameraAt, projectPoint } from '../packages/remotion/src/lib/blockout.ts';
import { webpackOverrideFor } from '../packages/remotion/webpack-override.ts';
import type { BlockoutProps } from '../packages/remotion/src/types.ts';

const gl: 'swangle' | 'angle' = process.env.BLOCKOUT_GL === 'angle' ? 'angle' : 'swangle';

function fixture(): Blockout {
  return BlockoutSchema.parse({
    seconds: 1,
    mannequins: [
      {
        character: 'mara',
        moves: [{ move: 'idle', at: 0 }],
        path: [{ at: 0, x: -0.8, z: 1 }],
        facing: 0,
      },
    ],
    props: [{ kind: 'box', position: [0.8, 1, -1], size: [1.4, 1.8, 1] }],
    camera: [{ at: 0, position: [0, 1.2, 6], target: [0, 1, 0], focalLength: 35 }],
    control: { type: 'depth', strength: 1 },
  });
}

function movingFixture(): Blockout {
  return BlockoutSchema.parse({
    seconds: 1,
    mannequins: [
      {
        character: 'mara',
        moves: [
          { move: 'walk', at: 0 },
          { move: 'idle', at: 0.6 },
        ],
        path: [
          { at: 0, x: -1.5, z: 0 },
          { at: 1, x: 0, z: 0 },
        ],
        facing: 90,
      },
    ],
    props: [{ kind: 'box', position: [0, 0.5, 0], size: [1, 1, 1] }],
    camera: [
      { at: 0, position: [0, 1.4, 6], target: [0, 1, 0], focalLength: 35 },
      { at: 1, position: [0, 1.2, 4], target: [0, 1, 0], focalLength: 50 },
    ],
    control: { type: 'pose', strength: 1 },
  });
}

function rgbFrame(file: string): Buffer {
  return execFileSync(
    resolveBinary('ffmpeg'),
    ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { maxBuffer: 64 * 1024 * 1024 },
  );
}

function pixelAt(buffer: Buffer, x: number, y: number): [number, number, number] {
  const px = Math.min(BLOCKOUT_WIDTH - 1, Math.max(0, Math.round(x)));
  const py = Math.min(BLOCKOUT_HEIGHT - 1, Math.max(0, Math.round(y)));
  const offset = (py * BLOCKOUT_WIDTH + px) * 3;
  return [buffer[offset]!, buffer[offset + 1]!, buffer[offset + 2]!];
}

function luminance([r, g, b]: [number, number, number]): number {
  return (r + g + b) / 3;
}

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('blockout render', () => {
  let dir: string;
  let serveUrl: string;
  let renderer: typeof import('@remotion/renderer');

  beforeAll(async () => {
    renderer = await import('@remotion/renderer');
    dir = await mkdtemp(join(tmpdir(), 'coreslopper-blockout-'));
    serveUrl = await bundle({
      entryPoint: join(process.cwd(), 'packages/remotion/src/index.ts'),
      publicDir: join(process.cwd(), 'packages/remotion/public'),
      webpackOverride: webpackOverrideFor(process.cwd()),
    });
  }, 300_000);

  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    if (serveUrl) await rm(serveUrl, { recursive: true, force: true });
  });

  async function still(props: BlockoutProps, frame: number, name: string): Promise<string> {
    const composition = await renderer.selectComposition({
      serveUrl,
      id: 'Blockout',
      inputProps: props,
      chromiumOptions: { gl },
    });
    const output = join(dir, `${name}.png`);
    await renderer.renderStill({
      composition,
      serveUrl,
      inputProps: props,
      output,
      frame,
      imageFormat: 'png',
      overwrite: true,
      chromiumOptions: { gl },
    });
    return output;
  }

  it('renders a mannequin in front of a box brighter in the depth pass than the box behind it', async () => {
    const blockout = fixture();
    const file = await still({ blockout, pass: 'depth' }, 0, 'depth');
    const image = rgbFrame(file);
    const camera = cameraAt(blockout.camera, 0);
    const mannequin = pixelAt(
      image,
      ...pointOf(projectPoint(camera, [-0.8, 1.15, 1], BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT)),
    );
    const box = pixelAt(
      image,
      ...pointOf(projectPoint(camera, [0.8, 1, -1], BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT)),
    );
    expect(luminance(box)).toBeGreaterThan(0);
    expect(luminance(mannequin)).toBeGreaterThan(luminance(box) + 5);
  }, 300_000);

  it('renders the grey preview lit, with the mannequin and prop distinguishable from the floor', async () => {
    const blockout = fixture();
    const file = await still({ blockout, pass: 'preview' }, 0, 'preview');
    const image = rgbFrame(file);
    const camera = cameraAt(blockout.camera, 0);
    const mannequin = pixelAt(
      image,
      ...pointOf(projectPoint(camera, [-0.8, 1.15, 1], BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT)),
    );
    const box = pixelAt(
      image,
      ...pointOf(projectPoint(camera, [0.8, 1, -1], BLOCKOUT_WIDTH, BLOCKOUT_HEIGHT)),
    );
    const floor = pixelAt(image, BLOCKOUT_WIDTH / 2, BLOCKOUT_HEIGHT - 10);
    expect(luminance(mannequin)).toBeGreaterThan(40);
    expect(luminance(floor)).toBeGreaterThan(40);
    expect(mannequin).not.toEqual(floor);
    expect(box).not.toEqual(floor);
  }, 300_000);

  it('renders the same frame twice with the same hash', async () => {
    const blockout = movingFixture();
    const first = await still({ blockout, pass: 'preview' }, 6, 'same-a');
    const second = await still({ blockout, pass: 'preview' }, 6, 'same-b');
    expect(await hashFile(first)).toBe(await hashFile(second));
  }, 600_000);

  it('renders one frame alone equal to the same frame of a sequence', async () => {
    const blockout = movingFixture();
    const props: BlockoutProps = { blockout, pass: 'preview' };
    const alone = await hashFile(await still(props, 4, 'alone'));
    const composition = await renderer.selectComposition({
      serveUrl,
      id: 'Blockout',
      inputProps: props,
      chromiumOptions: { gl },
    });
    const frames = join(dir, 'sequence');
    await renderer.renderFrames({
      composition,
      serveUrl,
      inputProps: props,
      outputDir: frames,
      imageFormat: 'png',
      frameRange: [0, 4],
      concurrency: 1,
      chromiumOptions: { gl },
      onStart: () => undefined,
      onFrameUpdate: () => undefined,
    });
    const files = (await readdir(frames)).filter((name) => name.endsWith('.png'));
    const frame4 = files.find((name) => /(^|[-_])4\.png$/.test(name));
    expect(frame4).toBeDefined();
    expect(await hashFile(join(frames, frame4!))).toBe(alone);
  }, 600_000);
});

function pointOf(point: { x: number; y: number }): [number, number] {
  return [point.x, point.y];
}
