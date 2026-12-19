// ST-263: `world shots <project>` lists the world shots with their frames, their world direction and the state of the
// world render. The fixture plays at 30 fps: "shot-003" runs from 6 to 10 s, "shot-007" from 15 to 18 s.
import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { listWorldShots, renderWorldShots, worldShotLines } from '../packages/cli/src/world-render.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';
import { worldSeriesWorkspace } from './helpers/world-series-project.ts';

const workspaces: { root: string }[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

const list = (target: WorldRenderWorkspace) => listWorldShots(target.root, target.projectDir);

/** `world render` with a stand-in for Meridian. */
const render = (target: { root: string; projectDir: string }, options: Parameters<typeof renderWorldShots>[3] = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

describe('world shots', () => {
  it('lists every world shot in storyboard order with its set, its frames, its world direction and the world render', async () => {
    const target = await workspace({ directions: { 'shot-003': { target: 'door' } } });

    const shots = await list(target);

    expect(shots).toMatchObject([
      { shot: 'shot-003', set: 'hangar', startFrame: 180, frames: 120, fps: 30, worldDirection: true, worldRender: 'not-rendered' },
      { shot: 'shot-007', set: 'hangar', startFrame: 450, frames: 90, fps: 30, worldDirection: false, worldRender: 'not-rendered' },
    ]);
    expect(worldShotLines(shots)).toEqual([
      'shot-003  set hangar  starts at frame 180  120 frames at 30 fps  world direction: yes  world render: not rendered',
      'shot-007  set hangar  starts at frame 450  90 frames at 30 fps  world direction: no  world render: not rendered',
    ]);
  });

  it('lists the world render as draft, current and changed', async () => {
    const target = await workspace();
    const states = async () => (await list(target)).map((shot) => shot.worldRender);

    await render(target, { draft: true });
    expect(await states()).toEqual(['draft', 'draft']);

    await render(target);
    expect(await states()).toEqual(['current', 'current']);

    await target.direction('shot-003', { target: 'deck' });
    expect(await states()).toEqual(['changed', 'changed']);

    await render(target);
    await rm(target.file('assets/worlds/shot-007.yaml'));
    expect((await list(target)).map((shot) => [shot.worldDirection, shot.worldRender])).toEqual([
      [true, 'changed'],
      [false, 'changed'],
    ]);

    await rm(target.file('assets/worlds/shot-003.16x9.mp4'));
    expect(await states()).toEqual(['not-rendered', 'not-rendered']);
  });

  it('lists a world render that continued an earlier episode as current, until that episode is rendered anew', async () => {
    const series = await worldSeriesWorkspace();
    workspaces.push(series);
    const first = await series.episode(1, 'hangar');
    await render({ root: series.root, projectDir: first.dir });
    const second = await series.episode(2, 'hangar');
    await render({ root: series.root, projectDir: second.dir });
    const state = async () => (await listWorldShots(series.root, second.dir))[0]!.worldRender;

    expect(await state()).toBe('current');

    await first.direction({ target: 'door', actions: [{ object: 'door', end: 30, pos: [0, 3, 0] }] });
    await render({ root: series.root, projectDir: first.dir });
    expect(await state()).toBe('changed');
  });
});
