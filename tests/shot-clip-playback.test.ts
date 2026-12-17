// ST-217: a shot with a clip in-point plays its clip from that second, in the master and every derivative.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { rm } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildVideoProps } from '../packages/cli/src/render.ts';
import { MediaLayer } from '../packages/remotion/src/components/MediaLayer.tsx';
import { clipWorkspace } from './helpers/shot-clip-in.ts';
import { inWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const { videos, frames } = vi.hoisted(() => ({
  videos: [] as Record<string, unknown>[],
  frames: { current: 0 },
}));

vi.mock('remotion', () => ({
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  Img: () => null,
  OffthreadVideo: (props: Record<string, unknown>) => {
    videos.push(props);
    return null;
  },
  interpolate: (value: number) => value,
  random: () => 0.5,
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => frames.current,
  useVideoConfig: () => ({ durationInFrames: 90, fps: 30 }),
}));

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const workspace of workspaces.splice(0)) await rm(workspace.root, { recursive: true, force: true });
});

beforeEach(() => {
  videos.length = 0;
  frames.current = 0;
});

async function workspace(): Promise<KitWorkspace> {
  const created = await clipWorkspace({ clipIn: 2, clipSeconds: 5.17, splitAt: 2 });
  workspaces.push(created);
  return created;
}

describe('a shot with a clip in-point', () => {
  it('ST-217: The clip starts at its in-point', async () => {
    const target = await workspace();

    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));
    const shot = props.shots.find((candidate) => candidate.id === 'shot-004')!;
    expect(props.format).toBe('16x9');
    expect(shot.clipIn).toBe(2);

    renderToStaticMarkup(
      createElement(MediaLayer, {
        asset: shot.asset,
        clipIn: shot.clipIn,
        style: props.style,
        width: props.width,
        height: props.height,
        description: shot.description,
      }),
    );

    expect(videos).toHaveLength(1);
    expect(videos[0]!.trimBefore).toBe(2 * props.fps);
  });

  it('starts a derivative at the same clip in-point', async () => {
    const target = await workspace();

    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir, format: '9x16' }));
    const shot = props.shots.find((candidate) => candidate.id === 'shot-004')!;
    expect(props.format).toBe('9x16');

    renderToStaticMarkup(
      createElement(MediaLayer, {
        asset: shot.asset,
        clipIn: shot.clipIn,
        style: props.style,
        width: props.width,
        height: props.height,
        description: shot.description,
      }),
    );

    expect(videos[0]!.trimBefore).toBe(2 * props.fps);
  });
});
