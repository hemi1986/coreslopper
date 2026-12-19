// `qa` of a project with world shots: the "World render" row fails on a missing, draft or outdated world render.
// Meridian is a stand-in; "shot-003" and "shot-007" are the fixture's world shots.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runQa } from '../packages/cli/src/qa.ts';
import { renderWorldShots } from '../packages/cli/src/world-render.ts';
import { inWorkspace } from './helpers/local-motion-workspace.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

/** `world render` with a stand-in for Meridian. */
const render = (target: WorldRenderWorkspace, options: Parameters<typeof renderWorldShots>[3] = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

/** The "World render" rows of the report `qa` writes; the fixture has no song and no film, so `qa` itself fails. */
async function rows(target: WorldRenderWorkspace): Promise<string[]> {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await inWorkspace(target, () => expect(runQa({ projectDir: target.projectDir })).rejects.toThrow(/QA failed/));
  const report = await readFile(join(target.projectDir, 'review', 'report.md'), 'utf8');
  return report.split('\n').filter((line) => line.startsWith('| World render |'));
}

const fail = (...reasons: string[]) => [`| World render | FAIL | ${reasons.join('; ')} |`];
const OUT_OF_DATE = 'the world render is out of date – run world render';

describe('qa of the world render', () => {
  it('fails a missing world render, naming the shots', async () => {
    const target = await workspace();

    expect(await rows(target)).toEqual(fail('world render missing for shot-003, shot-007 – run world render'));
  });

  it('fails a recorded clip that is gone, naming its shot and orientation', async () => {
    const target = await workspace();
    await render(target);
    await rm(target.file('assets/worlds/shot-007.16x9.mp4'));

    expect(await rows(target)).toEqual(fail('world render missing for shot-007 (16x9) – run world render'));
  });

  it('fails a draft world render', async () => {
    const target = await workspace();
    await render(target, { draft: true });

    expect(await rows(target)).toEqual(fail('the world render is a draft – run world render'));
  });

  it('fails a world render that is out of date', async () => {
    const target = await workspace();
    await render(target);
    await target.direction('shot-003', { target: 'deck' });

    expect(await rows(target)).toEqual(fail(OUT_OF_DATE));
  });
});
