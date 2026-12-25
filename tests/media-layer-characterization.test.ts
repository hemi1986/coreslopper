// Characterization of MediaLayer before the clip in-point (ST-217): which element a video, an image and a missing
// asset draw, and that a video plays from its start. Remotion's components and hooks are stand-ins, so no render runs.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MediaLayer } from '../packages/remotion/src/components/MediaLayer.tsx';
import { defaultVideoProps } from '../packages/remotion/src/types.ts';

const { videos, images, frames } = vi.hoisted(() => ({
  videos: [] as Record<string, unknown>[],
  images: [] as Record<string, unknown>[],
  frames: { current: 0 },
}));

vi.mock('remotion', () => ({
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  Img: (props: Record<string, unknown>) => {
    images.push(props);
    return null;
  },
  OffthreadVideo: (props: Record<string, unknown>) => {
    videos.push(props);
    return null;
  },
  interpolate: (value: number) => value,
  random: () => 0.5,
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => frames.current,
  useVideoConfig: () => ({ durationInFrames: 60, fps: 30 }),
}));

const { style } = defaultVideoProps;

function draw(over: Partial<Parameters<typeof MediaLayer>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(MediaLayer, {
      asset: 'assets/clips/shot-004.mp4',
      style,
      width: 1920,
      height: 1080,
      description: 'A cinematic moment.',
      ...over,
    }),
  );
}

beforeEach(() => {
  videos.length = 0;
  images.length = 0;
  frames.current = 0;
});

describe('MediaLayer', () => {
  it('plays a video from its start', () => {
    draw();

    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({ src: '/assets/clips/shot-004.mp4', muted: true });
    expect(videos[0]!.trimBefore).toBeUndefined();
  });

  it('draws an image', () => {
    draw({ asset: 'assets/footage/still.png' });

    expect(videos).toEqual([]);
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({ src: '/assets/footage/still.png' });
  });

  it('draws a placeholder without an asset', () => {
    const markup = draw({ asset: undefined });

    expect(markup).toContain('ASSET PENDING');
    expect(markup).toContain('A cinematic moment.');
    expect(videos).toEqual([]);
  });

  it('draws an unsupported asset as such', () => {
    const markup = draw({ asset: 'assets/clips/notes.txt' });

    expect(markup).toContain('Unsupported asset: assets/clips/notes.txt');
    expect(videos).toEqual([]);
    expect(images).toEqual([]);
  });

  it('plays a video unzoomed, so a clip that goes on from the last frame of the one before does not jump', () => {
    frames.current = 7;
    const markup = draw();

    expect(videos[0]!.style).toMatchObject({ objectFit: 'cover', objectPosition: '50.00% 50.00%' });
    expect(videos[0]!.style).not.toHaveProperty('transform');
    expect(markup).toContain('mix-blend-mode:screen');
  });

  it('zooms a still slowly', () => {
    frames.current = 7;
    draw({ asset: 'assets/footage/still.png' });

    // The interpolate stand-in returns its input, so the zoom reads as the frame.
    expect(images[0]!.style).toMatchObject({ transform: 'scale(7)' });
  });

  it('keeps the focus point in view only in a format narrower than the master', () => {
    const focus = { x: 0.2, y: 0.8 };
    draw({ focus });
    draw({ focus, width: 1080, height: 1920 });

    expect(videos[0]!.style).toMatchObject({ objectPosition: '50.00% 50.00%' });
    expect(videos[1]!.style).toMatchObject({ objectPosition: '20.00% 80.00%' });
  });
});
