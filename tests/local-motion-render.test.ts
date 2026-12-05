// A workspace's local motion kit in the render bundle (ADR 0065): a manifest and a component module that do not name
// the same components refuse the render at load, and without `local/motion/` the demo renders as before. Needs the
// Remotion browser (`npx remotion browser ensure`).
import { rm, stat } from 'node:fs/promises';
import { BUILTIN_MOTION } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { renderProject } from '../packages/cli/src/render.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import {
  componentsSource,
  inWorkspace,
  localMotionWorkspace,
  manifestSource,
  type TestWorkspace,
} from './helpers/local-motion-workspace.ts';

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('renders with a local motion kit', () => {
  const workspaces: TestWorkspace[] = [];

  async function workspace(files?: Record<string, string>): Promise<TestWorkspace> {
    const created = await localMotionWorkspace(files);
    workspaces.push(created);
    return created;
  }

  const still = (target: TestWorkspace) =>
    inWorkspace(target, () => renderProject({ projectDir: target.projectDir, stillFrame: 130, stillScale: 0.25 }));

  afterEach(async () => {
    for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
  });

  it('ST-108: A manifest name without a component is refused', async () => {
    const target = await workspace({
      'local/motion/manifest.ts': manifestSource('PulseCard: {}, ScoreBug: {}'),
      'local/motion/index.ts': componentsSource(['PulseCard']),
    });

    await expect(still(target)).rejects.toThrow('"ScoreBug" has no component in local/motion/index.ts');
  }, 240_000);

  it('ST-108: Without a local motion kit nothing changes', async () => {
    const target = await workspace();

    const { motion } = await inWorkspace(target, () => validateProject(target.projectDir));
    const output = await still(target);

    expect(motion).toEqual({ manifest: BUILTIN_MOTION, local: [] });
    expect((await stat(output)).size).toBeGreaterThan(0);
  }, 240_000);
});
