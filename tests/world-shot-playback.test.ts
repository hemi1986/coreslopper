// ST-264: the film plays a world shot's clip as `world render` filed it. The CLI's props say which clip a format plays,
// and ShotRenderer draws them; Remotion's video and hooks are stand-ins, so no render runs.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { renderStills, type StillsDeps } from '../packages/cli/src/contact-sheet-stills.ts';
import { buildVideoProps, renderInputsHash, stagePublicDir } from '../packages/cli/src/render.ts';
import { ShotRenderer } from '../packages/remotion/src/components/ShotRenderer.tsx';
import type { FormatId } from '../packages/remotion/src/types.ts';
import { editShots, inWorkspace } from './helpers/local-motion-workspace.ts';
import { worldRenderWorkspace, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

const { videos, frames } = vi.hoisted(() => ({
  videos: [] as { src: string; trimBefore?: number; style: Record<string, unknown> }[],
  frames: { current: 0 },
}));

vi.mock('remotion', async (original) => ({
  ...(await original<typeof import('remotion')>()),
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  OffthreadVideo: (props: (typeof videos)[number]) => {
    videos.push(props);
    return null;
  },
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => frames.current,
  useVideoConfig: () => ({ durationInFrames: 120, fps: 30 }),
}));
vi.mock('../packages/remotion/src/components/Transition.tsx', () => ({
  Transition: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../packages/remotion/src/components/ShotChimes.tsx', () => ({ ShotChimes: () => null }));
vi.mock('../packages/remotion/src/hooks/useTiming.ts', () => ({
  useEnergy: () => 0,
  useBeat: () => ({ progress: 0, downbeat: false, index: 0 }),
}));

const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

beforeEach(() => {
  videos.length = 0;
  frames.current = 0;
});

const BOTH = ['16x9', '9x16'] as const;

/** A project whose world shot "shot-003" has the clips of a world render in the given orientations. */
async function worldProject(clips: readonly ('16x9' | '9x16')[] = BOTH): Promise<WorldRenderWorkspace> {
  const target = await worldRenderWorkspace();
  workspaces.push(target);
  await mkdir(target.file('assets/worlds'), { recursive: true });
  for (const orientation of clips) await writeFile(target.file(`assets/worlds/shot-003.${orientation}.mp4`), orientation);
  return target;
}

/** Adds a derivative format to the project. */
async function addFormat(target: WorldRenderWorkspace, aspect: string, width: number, height: number): Promise<void> {
  const config = parse(await readFile(target.file('project.yaml'), 'utf8')) as { formats: { derivatives: unknown[] } };
  config.formats.derivatives.push({ aspect, width, height, fps: 30 });
  await writeFile(target.file('project.yaml'), stringify(config));
}

/** The props the CLI renders a format with, and "shot-003" drawn from them at a frame of the shot. */
async function render(target: WorldRenderWorkspace, format: FormatId, frame = 60) {
  const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir, format }));
  const shot = props.shots.find((candidate) => candidate.id === 'shot-003')!;
  frames.current = frame;
  const markup = renderToStaticMarkup(
    createElement(ShotRenderer, { shot, timing: props.timing, style: props.style, width: props.width, height: props.height }),
  );
  return { props, shot, markup };
}

/** The public path of a clip of "shot-003", as the composition asks for it. */
const clip = (orientation: '16x9' | '9x16') => `/projects/demo/assets/worlds/shot-003.${orientation}.mp4`;

describe('world shot playback', () => {
  it('ST-264: A landscape format plays the landscape clip as rendered', async () => {
    const target = await worldProject();

    const { props, markup } = await render(target, '16x9');

    expect([props.width, props.height]).toEqual([1920, 1080]);
    expect(videos.map((video) => video.src)).toEqual([clip('16x9')]);
    // From its first frame: nothing of the clip is skipped, and the shot's sequence starts it.
    expect(videos[0]!.trimBefore).toBeUndefined();
    expect(videos[0]!.style.transform).toBeUndefined();
    expect(markup).not.toContain('mix-blend-mode');
    // The render's public directory serves the clip.
    const publicDir = join(target.root, '.cache', 'public');
    await stagePublicDir(props, target.root, publicDir);
    expect(existsSync(join(publicDir, 'projects/demo/assets/worlds/shot-003.16x9.mp4'))).toBe(true);
  });

  it('ST-264: A portrait format plays the portrait clip', async () => {
    const target = await worldProject();

    const { props } = await render(target, '9x16');

    expect([props.width, props.height]).toEqual([1080, 1920]);
    expect(videos.map((video) => video.src)).toEqual([clip('9x16')]);
  });

  it('ST-264: A square format crops the landscape clip around the focus', async () => {
    const target = await worldProject();
    await editShots(target, { 'shot-003': { focus: { x: 1 / 3, y: 0.5 } } });
    await addFormat(target, '1:1', 1080, 1080);

    const { props } = await render(target, '1x1');

    expect([props.width, props.height]).toEqual([1080, 1080]);
    expect(videos.map((video) => video.src)).toEqual([clip('16x9')]);
    expect(videos[0]!.style).toMatchObject({ width: '100%', height: '100%', objectFit: 'cover', objectPosition: '33.33% 50.00%' });
  });

  it('ST-264: A world shot without a clip shows the pending card', async () => {
    const target = await worldProject([]);

    const { props, shot, markup } = await render(target, '16x9');

    expect([props.width, props.height]).toEqual([1920, 1080]);
    expect(shot.asset).toBeUndefined();
    expect(markup).toContain('ASSET PENDING');
    expect(markup).toContain('The hangar door rises in shot-003.');
    expect(videos).toEqual([]);
  });

  it.each([
    ['16x9', '9x16'],
    ['9x16', '16x9'],
  ] as const)('plays the only clip in a %s format, cropped around the focus: the %s one', async (format, only) => {
    const target = await worldProject([only]);
    await editShots(target, { 'shot-003': { focus: { x: 0.25, y: 0.75 } } });

    await render(target, format);

    expect(videos.map((video) => video.src)).toEqual([clip(only)]);
    expect(videos[0]!.style).toMatchObject({ objectFit: 'cover', objectPosition: '25.00% 75.00%' });
  });

  it('plays the portrait clip in 4:5, around the centre without a focus', async () => {
    const target = await worldProject();
    await addFormat(target, '4:5', 1080, 1350);

    await render(target, '4x5');

    expect(videos.map((video) => video.src)).toEqual([clip('9x16')]);
    expect(videos[0]!.style).toMatchObject({ objectFit: 'cover', objectPosition: '50.00% 50.00%' });
  });

  it("a new world render makes a format's render record stale", async () => {
    const target = await worldProject();
    const { props } = await render(target, '16x9');
    const before = await renderInputsHash(props, target.root);

    await writeFile(target.file('assets/worlds/shot-003.16x9.mp4'), 'rendered again');

    expect(await renderInputsHash(props, target.root)).not.toBe(before);
  });

  it("keeps the shot's text over the clip", async () => {
    const target = await worldProject();
    await editShots(target, { 'shot-003': { text: 'HANGAR SEVEN' } });

    const { markup } = await render(target, '16x9');

    expect(videos).toHaveLength(1);
    expect(markup).toContain('HANGAR');
  });
});

describe("a world shot's still on the contact sheet", () => {
  /** Stand-in renderers: a still of the composition is a file, and `frames` remembers which frames were asked. */
  function stillsDeps() {
    const asked: number[] = [];
    const deps: StillsDeps = {
      composition: async () => ({
        still: async (frame, output) => {
          asked.push(frame);
          await writeFile(output, `frame ${frame}`);
        },
        close: async () => undefined,
      }),
      clipMiddle: async () => {
        throw new Error("a world shot's still is a frame of the composition");
      },
    };
    return { deps, asked };
  }

  const stills = (target: WorldRenderWorkspace, deps: StillsDeps) =>
    inWorkspace(target, () => renderStills(target.projectDir, { deps, root: target.root }));

  /** Sets a file's time this many seconds from now. */
  const touch = async (target: WorldRenderWorkspace, path: string, seconds: number) => {
    const at = new Date(Date.now() + seconds * 1000);
    await utimes(target.file(path), at, at);
  };

  it('is the middle frame of the shot in the composition', async () => {
    const target = await worldProject();
    const { deps, asked } = stillsDeps();

    expect(await stills(target, deps)).toEqual({ rendered: 2, current: 0, failed: 0 });
    // shot-003 starts at 6 s and has 120 frames, shot-007 at 15 s with 90.
    expect(asked).toEqual([239, 494]);
    expect(await stills(target, deps)).toEqual({ rendered: 0, current: 2, failed: 0 });
  });

  it.each(['assets/worlds/shot-003.16x9.mp4', 'assets/worlds/shot-003.9x16.mp4'])('is outdated once %s is newer', async (path) => {
    const target = await worldProject();
    const { deps, asked } = stillsDeps();
    await stills(target, deps);
    asked.length = 0;

    await touch(target, path, 60);

    expect(await stills(target, deps)).toEqual({ rendered: 1, current: 1, failed: 0 });
    expect(asked).toEqual([239]);
  });

  // A world render files its clips at its end with the times Meridian wrote them, and then its record.
  it("is outdated once the world render's record is newer", async () => {
    const target = await worldProject();
    const { deps } = stillsDeps();
    await stills(target, deps);

    await writeFile(target.file('assets/worlds/render.json'), '{}');
    await touch(target, 'assets/worlds/render.json', 60);

    expect(await stills(target, deps)).toEqual({ rendered: 2, current: 0, failed: 0 });
  });
});
