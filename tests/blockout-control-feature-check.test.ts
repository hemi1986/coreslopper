/**
 * ST-230: the closing check of feature blockout-control. A blockout shot travels through validation, the blockout
 * render, the queue, the generation and the 16:9 render on the mock provider in a sandbox workspace, without keys or
 * a GPU. The Remotion renderer is stubbed with a tiny ffmpeg clip so the project render runs without a browser.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { loadProject } from '@coreslopper/core';
import { MockProvider } from '@coreslopper/providers';
import { renderBlockout } from '../packages/cli/src/blockout.ts';
import { addToQueue, buildShotItems, runQueue } from '../packages/cli/src/queue.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { MediaLayer } from '../packages/remotion/src/components/MediaLayer.tsx';
import type { VideoProps } from '../packages/remotion/src/types.ts';
import { blockoutWorkspace } from './helpers/blockout-project.ts';
import { inWorkspace } from './helpers/local-motion-workspace.ts';

const { renderer, videos } = vi.hoisted(() => ({
  renderer: { media: [] as Record<string, unknown>[], serveUrl: '' },
  videos: [] as Record<string, unknown>[],
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async () => renderer.serveUrl,
}));

vi.mock('@remotion/renderer', () => ({
  selectComposition: async (options: Record<string, unknown>) => {
    const props = options.inputProps as { durationInFrames?: number; width?: number; height?: number; fps?: number };
    return {
      id: String(options.id),
      durationInFrames: props.durationInFrames ?? 90,
      width: props.width ?? 1920,
      height: props.height ?? 1080,
      fps: props.fps ?? 30,
    };
  },
  renderMedia: async (options: Record<string, unknown>) => {
    renderer.media.push(options);
    const props = options.inputProps as { pass?: string; project?: unknown };
    if (props.project !== undefined && options.outputLocation) {
      execFileSync(resolveBinary('ffmpeg'), [
        '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x36:r=30:d=0.2',
        '-pix_fmt', 'yuv420p', '-c:v', 'libx264', String(options.outputLocation),
      ]);
    } else {
      await writeFile(String(options.outputLocation), `rendered ${props.pass ?? 'video'} video`);
    }
  },
  renderStill: async () => undefined,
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
  useCurrentFrame: () => 0,
  useVideoConfig: () => ({ durationInFrames: 90, fps: 30 }),
}));

const workspaces: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const root of workspaces.splice(0)) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  renderer.media.length = 0;
  videos.length = 0;
  renderer.serveUrl = await mkdtemp(join(tmpdir(), 'cs-st230-serve-'));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

/** A fresh sandbox workspace (the demo music video) whose AI clip shot-004 of 3 s plans a blockout for mara and teo. */
async function sandbox(): Promise<Awaited<ReturnType<typeof blockoutWorkspace>>> {
  const target = await blockoutWorkspace();
  workspaces.push(target.root);
  await mkdir(join(target.projectDir, 'assets', 'refs'), { recursive: true });
  for (const id of ['mara', 'teo', 'lena']) {
    await writeFile(join(target.projectDir, 'assets', 'refs', `${id}.png`), 'png');
  }
  await writeFile(
    join(target.projectDir, 'characters.yaml'),
    stringify({
      version: 1,
      characters: [
        { id: 'mara', name: 'Mara', description: 'A woman in a raincoat.', refs: ['assets/refs/mara.png'] },
        { id: 'teo', name: 'Teo', description: 'A man with a lantern.', refs: ['assets/refs/teo.png'] },
        { id: 'lena', name: 'Lena', description: 'A girl with a kite.', refs: ['assets/refs/lena.png'] },
      ],
    }),
  );
  const storyboardPath = join(target.projectDir, 'storyboard.yaml');
  const storyboard = parse(await readFile(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
  storyboard.shots[0]!.asset = 'assets/clips/shot-004.mp4';
  await writeFile(storyboardPath, stringify(storyboard));
  return target;
}

const passingReview = async () => ({ verdict: 'pass' as const, score: 8, issues: [], fix_prompt: 'none' });

describe('blockout-control feature check', () => {
  it('ST-230: A blockout shot reaches the render on the mock provider', async () => {
    const target = await sandbox();
    const referenceToVideo = vi.spyOn(MockProvider.prototype, 'referenceToVideo');

    await inWorkspace(target, async () => {
      const { resolved } = await validateProject(target.projectDir);
      expect(resolved.shots[0]!.blockout).toBe(true);

      await renderBlockout({ projectDir: target.projectDir, shot: 'shot-004' });

      const loaded = await loadProject(target.projectDir);
      const { items } = await buildShotItems(loaded, { kind: 'clip', shots: ['004'] });
      addToQueue(loaded, items);
      const result = await runQueue(target.projectDir, { deps: { review: passingReview, log: () => undefined } });
      expect(result.passed).toEqual(['clip:shot-004']);

      expect(referenceToVideo).toHaveBeenCalledTimes(1);
      const request = referenceToVideo.mock.calls[0]![0];
      const depth = join(target.projectDir, 'assets', 'blockouts', 'shot-004.depth.mp4');
      expect(request.control).toEqual({ video: depth, type: 'depth', strength: 1 });
      expect(await readFile(depth, 'utf8')).toBe('rendered depth video');

      const output = await renderProject({ projectDir: target.projectDir, format: '16x9' });
      expect(output).toBe(join(target.projectDir, 'renders', '16x9.mp4'));
      expect(existsSync(output)).toBe(true);
      expect(statSync(output).size).toBeGreaterThan(0);

      const finalCall = renderer.media.find((call) => (call.inputProps as { project?: unknown }).project !== undefined)!;
      const props = finalCall.inputProps as VideoProps;
      expect(props.format).toBe('16x9');
      const shot = props.shots.find((candidate) => candidate.id === 'shot-004')!;
      expect(shot.asset).toBe('projects/demo/assets/clips/shot-004.mp4');
      expect(shot.clipIn).toBeUndefined();
      expect(shot.startFrame).toBe(0);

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
      expect(videos[0]).toMatchObject({ src: '/projects/demo/assets/clips/shot-004.mp4', muted: true });
      expect(videos[0]!.trimBefore).toBeUndefined();
    });
  }, 30_000);

  it('ST-230: A changed cast stops the clip until the blockout is rendered again', async () => {
    const target = await sandbox();

    await inWorkspace(target, async () => {
      await renderBlockout({ projectDir: target.projectDir, shot: 'shot-004' });

      const storyboardPath = join(target.projectDir, 'storyboard.yaml');
      const storyboard = parse(await readFile(storyboardPath, 'utf8')) as {
        shots: Array<{ refs: { characters: string[] } }>;
      };
      storyboard.shots[0]!.refs.characters = ['mara', 'teo', 'lena'];
      await writeFile(storyboardPath, stringify(storyboard));

      const error = await (async () => {
        const loaded = await loadProject(target.projectDir);
        const { items } = await buildShotItems(loaded, { kind: 'clip', shots: ['004'] });
        addToQueue(loaded, items);
      })().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        'shot-004: the blockout changed since its render (blockout <project> shot-004)',
      );

      const blockoutPath = target.blockoutPath('shot-004');
      const blockout = JSON.parse(await readFile(blockoutPath, 'utf8')) as { mannequins: unknown[] };
      blockout.mannequins.push({
        character: 'lena',
        moves: [{ move: 'idle', at: 0 }],
        path: [{ at: 0, x: 0, z: 1 }],
        facing: 0,
      });
      await writeFile(blockoutPath, `${JSON.stringify(blockout, null, 2)}\n`);
      await renderBlockout({ projectDir: target.projectDir, shot: 'shot-004' });

      const reloaded = await loadProject(target.projectDir);
      const { items } = await buildShotItems(reloaded, { kind: 'clip', shots: ['004'] });
      expect(addToQueue(reloaded, items).added).toEqual(['clip:shot-004']);
    });
  }, 30_000);
});
