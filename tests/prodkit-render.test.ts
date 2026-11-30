// The prod kit in real renders: every overlay draws over a media shot in 16:9 and 9:16, a skin overlay boils on twos
// (frames 2k and 2k+1 are the same picture), two renders of a frame are pixel-identical, and InkLyrics needles the
// demo's line l2 in from its first sung word. Needs the Remotion browser (`npx remotion browser ensure`); CI sets
// the variable after that step.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InkLyricsSchema, hashFile, repoRoot, type ResolvedShot } from '@coreslopper/core';
import { buildVideoProps, bundleFor } from '../packages/cli/src/render.ts';
import type { VideoProps } from '../packages/remotion/src/types.ts';

const FRAMES = 150;

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('prod kit renders', () => {
  let dir: string;
  let serveUrl: string;
  let base: VideoProps;
  let renderer: typeof import('@remotion/renderer');

  beforeAll(async () => {
    renderer = await import('@remotion/renderer');
    dir = await mkdtemp(join(tmpdir(), 'coreslopper-prodkit-'));
    const { props } = await buildVideoProps({ projectDir: join(process.cwd(), 'projects/demo') });
    // Without grain: the grain moves every frame, and the boil test compares neighbouring frames.
    const style = { ...props.style, motion: { ...props.style.motion, grain: 0 } };
    base = { ...props, style, width: 480, height: 270, durationInFrames: FRAMES, audioSrc: undefined, subtitles: undefined };
    serveUrl = await bundleFor(base, repoRoot(), join(dir, 'work'));
  }, 240_000);

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** One media shot without an asset (the pending card) over the whole range, with the given shot props. */
  function withProps(props: Record<string, unknown>, size: { width: number; height: number } = { width: 480, height: 270 }): VideoProps {
    const first = base.shots[0]!;
    const shot: ResolvedShot = {
      ...first,
      id: 'shot-001',
      source: 'ai-clip',
      text: undefined,
      highlights: [],
      layers: undefined,
      asset: undefined,
      transition: { type: 'cut', duration: 0 },
      motion: { props },
      startSeconds: 0,
      endSeconds: FRAMES / base.fps,
      startFrame: 0,
      endFrame: FRAMES,
      durationInFrames: FRAMES,
    };
    return { ...base, ...size, shots: [shot] };
  }

  async function still(props: VideoProps, frame: number, name: string): Promise<string> {
    const composition = await renderer.selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });
    const output = join(dir, `${name}.png`);
    await renderer.renderStill({ composition, serveUrl, output, frame, inputProps: props, imageFormat: 'png', overwrite: true });
    return hashFile(output);
  }

  const overlay = [
    { component: 'NeonSign', props: { lines: ['OPEN – NO REFUNDS', 'Forever'], box: { x: 0.3, y: 0.05, w: 0.4, h: 0.18 } } },
    { component: 'BannerText', props: { text: 'NaN', box: { x: 0.05, y: 0.3, w: 0.25, h: 0.1 } } },
    { component: 'ConflictMarkers', props: { box: { x: 0.7, y: 0.3, w: 0.2, h: 0.3 } } },
    { component: 'DashedNumber', props: { text: '404', box: { x: 0.4, y: 0.35, w: 0.15, h: 0.18 } } },
    { component: 'SpeechBubble', props: { text: 'works on mine', box: { x: 0.05, y: 0.6, w: 0.25, h: 0.16 }, tip: { x: 0.2, y: 0.9 } } },
    { component: 'TicketType', props: { lines: ['l2'], header: 'TICKET', box: { x: 0.6, y: 0.62, w: 0.3, h: 0.3 } } },
    { component: 'InkStamp', props: { text: 'Approved', at: 0.2, box: { x: 0.35, y: 0.62, w: 0.25, h: 0.15 } } },
    { component: 'EndCard', props: { lines: ['The end'], disclosure: 'Video made with AI.', from: 2 } },
  ];

  it('draws every overlay in 16:9 and 9:16, and two renders of a frame are pixel-identical', async () => {
    const bare = await still(withProps({}), 90, 'bare');
    const landscape = withProps({ overlay });
    const first = await still(landscape, 90, 'overlays-a');
    expect(first).not.toBe(bare);
    expect(await still(landscape, 90, 'overlays-b')).toBe(first);
    const portrait = withProps({ overlay }, { width: 270, height: 480 });
    expect(await still(portrait, 90, 'overlays-9x16')).not.toBe(await still(withProps({}, { width: 270, height: 480 }), 90, 'bare-9x16'));
  }, 600_000);

  it('a skin overlay boils on twos: frames 2k and 2k+1 match, the next drawing differs', async () => {
    const props = withProps({ world: 'skin', overlay: [{ component: 'BannerText', props: { text: 'MOM', box: { x: 0.3, y: 0.3, w: 0.4, h: 0.2 } } }] });
    const a = await still(props, 60, 'boil-60');
    expect(await still(props, 61, 'boil-61')).toBe(a);
    expect(await still(props, 62, 'boil-62')).not.toBe(a);
  }, 300_000);

  it('InkLyrics shows nothing before the line and needles it in from the first sung word', async () => {
    // The demo's line l1 has gone by frame 68 (1.6 s + 0.5 s hold); l2 "City lights are calling" starts at 2.5 s (frame 75).
    const props = { ...withProps({}), inkLyrics: InkLyricsSchema.parse({ version: 1, keyWords: ['lights'] }) };
    const bare = await still(withProps({}), 68, 'ink-bare');
    expect(await still(props, 68, 'ink-before')).toBe(bare);
    const sung = await still(props, 110, 'ink-sung');
    expect(sung).not.toBe(bare);
    expect(await still(props, 110, 'ink-sung-again')).toBe(sung);
  }, 300_000);
});
