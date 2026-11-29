// The 2D motion components in real renders (ST-090): a LottieLayer frame is the same in a still and in the full
// render, KineticLyrics lands each word on its sung frame, and a scramble frame renders the same twice. Needs the
// Remotion browser (`npx remotion browser ensure`); CI sets the variable after that step.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashFile, repoRoot, type ResolvedShot } from '@coreslopper/core';
import { buildVideoProps, bundleFor } from '../packages/cli/src/render.ts';
import type { VideoProps } from '../packages/remotion/src/types.ts';

const FRAMES = 150;
const LOTTIE = 'tests/fixtures/lottie/pulse.json';

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('2D motion components render', () => {
  let dir: string;
  let serveUrl: string;
  let base: VideoProps;
  let renderer: typeof import('@remotion/renderer');

  beforeAll(async () => {
    renderer = await import('@remotion/renderer');
    dir = await mkdtemp(join(tmpdir(), 'coreslopper-motion-2d-'));
    const { props } = await buildVideoProps({ projectDir: join(process.cwd(), 'projects/demo') });
    // Without grain: the grain moves every frame, and the rise test compares neighbouring frames.
    const style = { ...props.style, motion: { ...props.style.motion, grain: 0 } };
    base = { ...props, style, width: 480, height: 270, durationInFrames: FRAMES, audioSrc: undefined, subtitles: undefined };
    // The bundle's public dir holds the files the props name: the Lottie fixture is one of them.
    const staged = { ...base, lottie: LOTTIE };
    serveUrl = await bundleFor(staged, repoRoot(), join(dir, 'work'));
  }, 240_000);

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** One motion shot over the whole range. A lyric line's words land on their times from the song's start. */
  function withShot(component: string, props: Record<string, unknown>, text?: { text: string; section: string }): VideoProps {
    const first = base.shots[0]!;
    const shot: ResolvedShot = {
      ...first,
      id: 'shot-001',
      source: 'motion',
      section: text?.section ?? first.section,
      text: text?.text,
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
    await renderer.renderStill({ composition, serveUrl, output, frame, inputProps: props, imageFormat: 'png', overwrite: true });
    return hashFile(output);
  }

  it('the bundle plays Lottie files with the light lottie-web player, which has no expression engine', async () => {
    const code = (await Promise.all((await readdir(serveUrl)).filter((file) => file.endsWith('.js')).map((file) => readFile(join(serveUrl, file), 'utf8')))).join('\n');
    expect(code).toContain('build/player/lottie_light.js');
    expect(code).not.toContain('build/player/lottie.js');
    expect(code).not.toContain('eval(');
  });

  it('LottieLayer: --still 40 matches frame 40 of the full render, and the animation moves', async () => {
    const props = withShot('LottieLayer', { src: LOTTIE, sync: 'beat' });
    const stillHash = await still(props, 40, 'lottie-still');
    const composition = await renderer.selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });
    const frames = join(dir, 'lottie-frames');
    await renderer.renderFrames({
      composition,
      serveUrl,
      inputProps: props,
      outputDir: frames,
      imageFormat: 'png',
      frameRange: [0, 40],
      concurrency: 1,
      onStart: () => undefined,
      onFrameUpdate: () => undefined,
    });
    const files = (await readdir(frames)).filter((file) => file.endsWith('.png')).sort();
    expect(files).toHaveLength(41);
    expect(await hashFile(join(frames, files.at(-1)!))).toBe(stillHash);
    expect(await hashFile(join(frames, files[10]!))).not.toBe(stillHash);
    // sync: beat at 120 BPM: one cycle is one bar (60 frames), so frame 70 shows what frame 10 shows.
    expect(await still(props, 70, 'lottie-next-bar')).toBe(await hashFile(join(frames, files[10]!)));
  }, 600_000);

  it("KineticLyrics rise: each word's first visible frame is its sung start frame", async () => {
    // The demo's line l2 "City lights are calling": the words are sung at 2.5, 3, 3.5 and 4 s (frames 75, 90, 105, 120).
    const props = withShot('KineticLyrics', { preset: 'rise' }, { text: 'City lights are calling', section: 'verse_1' });
    for (const start of [75, 90, 105, 120]) {
      const before = await still(props, start - 1, `rise-${start - 1}`);
      // The word before has settled and this one is hidden: nothing moves between the two frames before the start.
      expect(await still(props, start - 2, `rise-${start - 2}`)).toBe(before);
      expect(await still(props, start, `rise-${start}`)).not.toBe(before);
    }
  }, 600_000);

  it('KineticLyrics scramble: two renders of a frame are pixel-identical', async () => {
    const props = withShot('KineticLyrics', { preset: 'scramble', split: 'chars' }, { text: 'City lights are calling', section: 'verse_1' });
    const first = await still(props, 80, 'scramble-a');
    expect(await still(props, 80, 'scramble-b')).toBe(first);
    expect(await still(props, 81, 'scramble-next')).not.toBe(first);
  }, 300_000);
});
