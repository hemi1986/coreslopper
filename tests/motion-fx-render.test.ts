// The 3D effects in real renders (ST-088): postfx on NeonTorus and the VfxParticles simulation are pure functions of
// the frame. Needs the Remotion browser (`npx remotion browser ensure`); CI sets the variable after that step.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashFile, repoRoot, type ResolvedShot } from '@coreslopper/core';
import { buildVideoProps, bundleFor, renderGl } from '../packages/cli/src/render.ts';
import type { VideoProps } from '../packages/remotion/src/types.ts';

const FRAMES = 180;
// The demo's timing: a downbeat every 2 s at 120 BPM. Frame 121 is just after the downbeat at 4 s; frame 158 lies
// between the beats at 5 s and 5.5 s.
const DOWNBEAT_FRAME = 121;
const BETWEEN_FRAME = 158;

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('3D effects render', () => {
  let dir: string;
  let serveUrl: string;
  let base: VideoProps;
  let renderer: typeof import('@remotion/renderer');

  beforeAll(async () => {
    renderer = await import('@remotion/renderer');
    dir = await mkdtemp(join(tmpdir(), 'coreslopper-motion-fx-'));
    const { props } = await buildVideoProps({ projectDir: join(process.cwd(), 'projects/demo') });
    base = { ...props, width: 480, height: 270, durationInFrames: FRAMES, audioSrc: undefined, subtitles: undefined };
    serveUrl = await bundleFor(base, repoRoot(), join(dir, 'work'));
  }, 240_000);

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  function withShot(component: string, props: Record<string, unknown>): VideoProps {
    const first = base.shots[0]!;
    const shot: ResolvedShot = {
      ...first,
      id: 'shot-001',
      source: 'motion',
      text: undefined,
      highlights: [],
      layers: undefined,
      transition: { type: 'cut', duration: 0 },
      motion: { component, props },
      startSeconds: 0,
      endSeconds: FRAMES / base.fps,
      startFrame: 0,
      endFrame: FRAMES,
      durationInFrames: FRAMES,
    };
    return { ...base, shots: [shot] };
  }

  async function still(props: VideoProps, frame: number, name: string): Promise<string> {
    const composition = await renderer.selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });
    const output = join(dir, `${name}.png`);
    await renderer.renderStill({
      composition,
      serveUrl,
      output,
      frame,
      inputProps: props,
      imageFormat: 'png',
      overwrite: true,
      chromiumOptions: { gl: renderGl(props) },
    });
    return hashFile(output);
  }

  it('renders the same NeonTorus frame with bloom and glitch twice, and the glitch only on the downbeat', async () => {
    const glitched = withShot('NeonTorus', { postfx: ['bloom', { effect: 'glitch', strength: 1 }] });
    const plain = withShot('NeonTorus', { postfx: ['bloom'] });
    const first = await still(glitched, DOWNBEAT_FRAME, 'torus-a');
    expect(await still(glitched, DOWNBEAT_FRAME, 'torus-b')).toBe(first);
    expect(await still(plain, DOWNBEAT_FRAME, 'torus-plain')).not.toBe(first);
    expect(await still(glitched, BETWEEN_FRAME, 'torus-between')).toBe(await still(plain, BETWEEN_FRAME, 'torus-between-plain'));
  }, 300_000);

  it("motion.props.postfx: [] renders without the effects style.yaml lists", async () => {
    const styled = { ...base.style, motion: { ...base.style.motion, postfx: ['bloom' as const, 'vignette' as const] } };
    const none = { ...withShot('NeonTorus', { postfx: [] }), style: styled };
    const inherited = { ...withShot('NeonTorus', {}), style: styled };
    const bare = { ...withShot('NeonTorus', {}), style: { ...base.style, motion: { ...base.style.motion, postfx: undefined } } };
    const withoutEffects = await still(none, 60, 'none');
    expect(withoutEffects).toBe(await still(bare, 60, 'bare'));
    expect(await still(inherited, 60, 'inherited')).not.toBe(withoutEffects);
  }, 300_000);

  it('VfxParticles sparks: --still 120 matches frame 120 of the full render pixel for pixel', async () => {
    const props = withShot('VfxParticles', { preset: 'sparks' });
    const stillHash = await still(props, 120, 'sparks-still');
    const composition = await renderer.selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });
    const frames = join(dir, 'sparks-frames');
    await renderer.renderFrames({
      composition,
      serveUrl,
      inputProps: props,
      outputDir: frames,
      imageFormat: 'png',
      frameRange: [0, 120],
      concurrency: 1,
      chromiumOptions: { gl: renderGl(props) },
      onStart: () => undefined,
      onFrameUpdate: () => undefined,
    });
    const files = (await readdir(frames)).filter((file) => file.endsWith('.png')).sort();
    expect(files).toHaveLength(121);
    expect(await hashFile(join(frames, files.at(-1)!))).toBe(stillHash);
    // The particles move: frame 120 is not frame 60.
    expect(await hashFile(join(frames, files[60]!))).not.toBe(stillHash);
  }, 600_000);
});
