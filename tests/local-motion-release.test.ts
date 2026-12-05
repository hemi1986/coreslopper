// The render record of a project that reads a local motion kit's data file (ADR 0065): its inputs hash covers the parsed
// file, so `release` renders the format again after a change.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadProject, saveState } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { buildRelease } from '../packages/cli/src/release.ts';
import { buildVideoProps, renderArtifactKeys, renderInputsHash } from '../packages/cli/src/render.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';
import { fakeDeps } from './helpers/release-fixture.ts';

const workspaces: KitWorkspace[] = [];

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const KIT = `import { z } from 'zod';
${manifestSource(`PulseCard: { dataFiles: { scoreboard: {
  file: 'scoreboard.yaml',
  schema: z.object({ teams: z.array(z.object({ name: z.string(), score: z.number() })) }),
} } }`)}`;

/** The demo with a PulseCard shot that reads scoreboard.yaml, and a recorded render of its 16:9 master. */
async function recordedMaster(): Promise<KitWorkspace> {
  const target = await localMotionWorkspace({ 'local/motion/manifest.ts': KIT });
  workspaces.push(target);
  await writeScore(target, 3);
  await editShots(target, { 'shot-005': { motion: { component: 'PulseCard' } } });
  await inWorkspace(target, async () => {
    const { props, paths } = await buildVideoProps({ projectDir: target.projectDir, format: '16x9' });
    await mkdir(paths.renders, { recursive: true });
    await writeFile(join(paths.renders, '16x9.mp4'), 'the master');
    const project = await loadProject(target.projectDir);
    project.state.artifacts[renderArtifactKeys('renders/16x9.mp4').inputs] = await renderInputsHash(props);
    await saveState(project.paths.state, project.state);
  });
  return target;
}

const writeScore = (target: KitWorkspace, score: number) =>
  writeFile(join(target.projectDir, 'scoreboard.yaml'), `teams:\n  - { name: Reds, score: ${score} }\n`);

/** The formats a release run renders: fake media tools, and the inputs hash that is release's own. */
async function releaseRenders(target: KitWorkspace): Promise<string[]> {
  const { inputsHash: _fake, ...deps } = fakeDeps();
  await inWorkspace(target, () => buildRelease({ projectDir: target.projectDir, root: target.root, stills: false, deps }));
  return deps.renders;
}

describe('the release of a recorded master that reads a data file', () => {
  it('ST-111: A changed data file makes the render stale', async () => {
    const target = await recordedMaster();
    await writeScore(target, 4);

    expect(await releaseRenders(target)).toContain('16x9');
  });

  it('keeps the master current while the data file is unchanged', async () => {
    const renders = await releaseRenders(await recordedMaster());

    // The demo's other formats were never rendered: only the master has a record to be current by.
    expect(renders).not.toContain('16x9');
    expect(renders).toContain('9x16');
  });
});
