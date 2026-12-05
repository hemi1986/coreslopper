// Which browser GL the render command asks for, and which files it serves (ADR 0065). The Remotion bundler and renderer
// are stubbed: they record what the command passes them and stop it at the first segment, so no browser and no ffmpeg
// are needed.
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVideoProps, renderProject } from '../packages/cli/src/render.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const { segments, bundled } = vi.hoisted(() => ({
  segments: [] as { concurrency: number; chromiumOptions: { gl: string } }[],
  bundled: { serves: (_publicDir: string): void => undefined },
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async ({ publicDir }: { publicDir: string }) => {
    bundled.serves(publicDir);
    return `${publicDir}-bundle`;
  },
}));
vi.mock('@remotion/renderer', () => ({
  selectComposition: async () => ({}),
  renderStill: async () => undefined,
  renderMedia: async (options: (typeof segments)[number]) => {
    segments.push(options);
    throw new Error('stopped after the first segment');
  },
}));

const workspaces: KitWorkspace[] = [];

async function workspace(files?: Record<string, string>): Promise<KitWorkspace> {
  const created = await localMotionWorkspace(files);
  workspaces.push(created);
  return created;
}

/** Starts a render of the master and returns what its first segment was rendered with. */
async function renderMaster(target: KitWorkspace) {
  segments.length = 0;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await expect(inWorkspace(target, () => renderProject({ projectDir: target.projectDir }))).rejects.toThrow(
    'stopped after the first segment',
  );
  return { gl: segments[0]!.chromiumOptions.gl, concurrency: segments[0]!.concurrency };
}

afterEach(async () => {
  vi.restoreAllMocks();
  bundled.serves = () => undefined;
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

describe('the GL of the master render', () => {
  it('is software GL at concurrency 1 for the demo, which has a NeonTorus shot', async () => {
    await expect(renderMaster(await workspace())).resolves.toEqual({ gl: 'swangle', concurrency: 1 });
  });

  it('is angle for a project without a 3D component', async () => {
    const target = await workspace();
    await editShots(target, { 'shot-003': { motion: { component: 'Grid' } } });

    const { gl, concurrency } = await renderMaster(target);

    expect(gl).toBe('angle');
    expect(concurrency).toBeGreaterThan(1);
  });
});

describe('the public directory of a render', () => {
  it('serves a file a local component names, whatever its type', async () => {
    const target = await workspace({
      'local/motion/manifest.ts': manifestSource("Crate3D: { assets: ['model'] }"),
      'projects/demo/assets/local/crate.glb': 'glb',
    });
    await editShots(target, { 'shot-003': { motion: { component: 'Crate3D', local: { model: 'assets/local/crate.glb' } } } });
    let served = false;
    bundled.serves = (publicDir) => {
      served = existsSync(join(publicDir, 'projects/demo/assets/local/crate.glb'));
    };

    await renderMaster(target);

    expect(served).toBe(true);
  });
});

describe('the props of a workspace without a local motion kit', () => {
  // The render record hashes the props: a new key would make every recorded render stale.
  it('are the keys the demo has always had', async () => {
    const target = await workspace();

    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));

    expect(Object.keys(props)).toEqual([
      'project',
      'format',
      'width',
      'height',
      'fps',
      'durationInFrames',
      'audioSrc',
      'style',
      'characters',
      'timing',
      'shots',
      'fonts',
    ]);
  });
});
