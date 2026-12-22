// The film plays what the storyboard names. A project whose asset packages filed their clips draws every AI shot from
// its clip; the renderer itself never looks for a clip the storyboard does not name. The CLI's props say what a shot
// plays, and ShotRenderer draws them; Remotion's video, image and hooks are stand-ins, so no render runs.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mkdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProject } from '../packages/core/src/index.ts';
import { assetsPlan, nextPackage } from '../packages/cli/src/assets-plan.ts';
import { addToQueue, buildShotItems, runQueue, writeFiledClipAssets, type QueueDeps } from '../packages/cli/src/queue.ts';
import { buildVideoProps } from '../packages/cli/src/render.ts';
import { ShotRenderer } from '../packages/remotion/src/components/ShotRenderer.tsx';
import { withAiShots, writePassedQueue, type AiShotsProject } from './helpers/ai-shots-project.ts';
import { inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const { videos, images } = vi.hoisted(() => ({ videos: [] as string[], images: [] as string[] }));

vi.mock('remotion', async (original) => ({
  ...(await original<typeof import('remotion')>()),
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  Img: (props: { src: string }) => {
    images.push(props.src);
    return null;
  },
  OffthreadVideo: (props: { src: string }) => {
    videos.push(props.src);
    return null;
  },
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => 10,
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

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});
beforeEach(() => {
  videos.length = 0;
  images.length = 0;
});

const AI_SHOTS = ['shot-002', 'shot-003', 'shot-004', 'shot-005', 'shot-006'];

/** The demo with AI shots in a workspace, its assets stage running, with the still and the restored clip two shots name. */
async function workspace(files: string[] = []): Promise<{ target: KitWorkspace; project: AiShotsProject }> {
  const target = await localMotionWorkspace();
  workspaces.push(target);
  const project = withAiShots(target.projectDir, { assets: 'running', files: ['assets/stills/horizon.png', 'assets/clips/shot-005_upscaled.mp4', ...files] });
  return { target, project };
}

/** Each AI shot drawn from the props the CLI renders with: its markup, and the videos and images it asked for. */
async function draw(target: KitWorkspace) {
  const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));
  return AI_SHOTS.map((id) => {
    videos.length = 0;
    images.length = 0;
    const shot = props.shots.find((candidate) => candidate.id === id)!;
    const markup = renderToStaticMarkup(
      createElement(ShotRenderer, { shot, timing: props.timing, style: props.style, width: props.width, height: props.height }),
    );
    return { id, placeholder: markup.includes('ASSET PENDING'), videos: [...videos], images: [...images] };
  });
}

const media = (path: string) => `/projects/demo/${path}`;

describe('what an AI shot plays', () => {
  it('a project whose asset packages ran through the queue renders no placeholder', async () => {
    const { target, project } = await workspace(['assets/keyframes/shot-002.png', 'assets/keyframes/shot-003.png', 'assets/keyframes/shot-006.png']);
    const deps: Partial<QueueDeps> = {
      async generate(loaded, entry) {
        const file = join(loaded.paths.assets, 'raw', `${entry.id.replace(/:/g, '-')}.mp4`);
        mkdirSync(join(loaded.paths.assets, 'raw'), { recursive: true });
        writeFileSync(file, entry.id);
        return { file, provider: 'mock' };
      },
      review: async () => ({ verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' }),
      clipSize: () => undefined,
      log: () => undefined,
    };

    await inWorkspace(target, async () => {
      // One runner per package, as /video-next dispatches them: queue the package's clips, run only its items.
      for (let round = 0; round < 5; round += 1) {
        const open = nextPackage(await assetsPlan(project.root, { batchSize: 2 }));
        if (!open) break;
        const loaded = await loadProject(project.root);
        const { items } = await buildShotItems(loaded, { kind: 'clip', shots: open.shots });
        // The keyframes are there already; the clips do not wait for a keyframe item.
        addToQueue(loaded, items.map((entry) => ({ ...entry, after: [] })));
        // A shot the queue builds no clip for (the still) still counts by an item of its own.
        addToQueue(loaded, open.shots.map((id) => ({ id: `keyframe:${id}`, out: `assets/keyframes/${id}.png`, operation: 'generateImage', role: 'image.keyframe', prompt: 'k' })));
        await runQueue(project.root, { deps, shots: open.shots });
      }
      expect((await assetsPlan(project.root, { batchSize: 2 })).map((entry) => [entry.id, entry.status, entry.reason])).toEqual([
        ['batch:1', 'done', ''],
        ['batch:2', 'done', ''],
        ['batch:3', 'done', ''],
      ]);
    });

    expect(await draw(target)).toEqual([
      { id: 'shot-002', placeholder: false, videos: [media('assets/clips/shot-002.mp4')], images: [] },
      { id: 'shot-003', placeholder: false, videos: [media('assets/clips/shot-003.mp4')], images: [] },
      { id: 'shot-004', placeholder: false, videos: [], images: [media('assets/stills/horizon.png')] },
      // Filed just now, so it replaces the restored clip the shot named before.
      { id: 'shot-005', placeholder: false, videos: [media('assets/clips/shot-005.mp4')], images: [] },
      { id: 'shot-006', placeholder: false, videos: [media('assets/clips/shot-006.mp4')], images: [] },
    ]);
  });

  it("a mixed shot's AI-clip layer without its own asset plays the shot's asset, as older storyboards wrote it", async () => {
    const { target, project } = await workspace(['assets/video/lipsync/take.mp4']);
    project.write(
      'storyboard.yaml',
      project.storyboard().replace(
        '    source: mixed\n    description: The grid opens',
        '    source: mixed\n    asset: assets/video/lipsync/take.mp4\n    description: The grid opens',
      ),
    );

    const mixed = (await draw(target)).find((shot) => shot.id === 'shot-003')!;
    expect(mixed).toEqual({ id: 'shot-003', placeholder: false, videos: [media('assets/video/lipsync/take.mp4')], images: [] });
  });

  it('the renderer does not look for a filed clip the storyboard does not name; `queue assets` names it', async () => {
    const clips = ['shot-002', 'shot-003', 'shot-006'].map((id) => `assets/clips/${id}.mp4`);
    const { target, project } = await workspace(clips);
    writePassedQueue(project, ['shot-002', 'shot-003', 'shot-006']);

    const before = await draw(target);
    expect(before.filter((shot) => shot.placeholder).map((shot) => shot.id)).toEqual(['shot-002', 'shot-003', 'shot-006']);
    expect(before.find((shot) => shot.id === 'shot-002')!.videos).toEqual([]);

    await inWorkspace(target, () => writeFiledClipAssets(project.root));

    const after = await draw(target);
    expect(after.filter((shot) => shot.placeholder)).toEqual([]);
    expect(after.flatMap((shot) => shot.videos)).toEqual([...clips.slice(0, 2), 'assets/clips/shot-005_upscaled.mp4', clips[2]!].map(media));
  });
});
