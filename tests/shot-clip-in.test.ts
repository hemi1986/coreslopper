// ST-217: the render refuses a shot whose clip ends before the shot does when it has a clip in-point.
import { rm } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ValidationError } from '@coreslopper/core';
import { buildVideoProps, renderProject } from '../packages/cli/src/render.ts';
import { clipWorkspace } from './helpers/shot-clip-in.ts';
import { inWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const { renderer } = vi.hoisted(() => ({
  renderer: {
    bundles: [] as string[],
    compositions: [] as Record<string, unknown>[],
    stills: [] as Record<string, unknown>[],
    media: [] as Record<string, unknown>[],
  },
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async (options: Record<string, unknown>) => {
    renderer.bundles.push(String(options.entryPoint));
    return '/tmp/opencode/coreslopper-no-serve';
  },
}));

vi.mock('@remotion/renderer', () => ({
  selectComposition: async (options: Record<string, unknown>) => {
    renderer.compositions.push(options);
    return { id: 'MusicVideo' };
  },
  renderStill: async (options: Record<string, unknown>) => {
    renderer.stills.push(options);
  },
  renderMedia: async (options: Record<string, unknown>) => {
    renderer.media.push(options);
    throw new Error('render started');
  },
}));

const workspaces: KitWorkspace[] = [];
afterEach(async () => {
  for (const workspace of workspaces.splice(0)) await rm(workspace.root, { recursive: true, force: true });
});

beforeEach(() => {
  renderer.bundles.length = 0;
  renderer.compositions.length = 0;
  renderer.stills.length = 0;
  renderer.media.length = 0;
});

async function workspace(options: Parameters<typeof clipWorkspace>[0] = {}): Promise<KitWorkspace> {
  const created = await clipWorkspace(options);
  workspaces.push(created);
  return created;
}

describe('a shot with a clip in-point', () => {
  it('ST-217: A clip too short for its in-point is refused', async () => {
    const target = await workspace({ clipIn: 4, clipSeconds: 5.17 });

    const error = await inWorkspace(target, () => renderProject({ projectDir: target.projectDir })).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).message).toBe('shot-004: its clip ends 1.83 s before the shot does (clipIn 4)');
    expect(renderer.bundles).toEqual([]);
    expect(renderer.media).toEqual([]);
  });

  it('accepts a clip that reaches the end of the shot', async () => {
    const target = await workspace({ clipIn: 2, clipSeconds: 5 });

    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));

    expect(props.shots[0]!.clipIn).toBe(2);
  });

  it('leaves a clip without an in-point as it was', async () => {
    const target = await workspace({ clipIn: undefined, clipSeconds: 1 });

    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));

    expect(props.shots[0]!.clipIn).toBeUndefined();
  });
});
