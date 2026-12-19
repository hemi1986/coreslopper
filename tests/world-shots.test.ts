// ST-263: `world shots <project>` lists the world shots with their frames, their world direction and the state of the
// world render. The fixture plays at 30 fps: "shot-003" runs from 6 to 10 s, "shot-007" from 15 to 18 s.
import { spawnSync } from 'node:child_process';
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkWorldDirection } from '../packages/cli/src/world-direction.ts';
import { listWorldShots, renderWorldShots, worldShotLines } from '../packages/cli/src/world-render.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { TIMING } from './helpers/world-direction-project.ts';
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

/** The workspace's command line, run in the workspace. */
const cli = (target: WorldRenderWorkspace, ...args: string[]) =>
  spawnSync(join(process.cwd(), 'node_modules', '.bin', 'tsx'), [join(target.root, 'packages', 'cli', 'src', 'index.ts'), ...args], {
    cwd: target.root,
    encoding: 'utf8',
  });

/** A timing with beats, downbeats, lines and a section start in and around the two world shots. */
async function knownTiming(target: WorldRenderWorkspace): Promise<void> {
  const section = (id: string, start: number, end: number) => ({ id, label: id, start, end, confidence: 1, sources: ['fixture'] });
  const line = (id: string, start: number, end: number) => ({ id, section: 'scene', start, end, text: id, words: [] });
  const timing = {
    ...TIMING,
    beats: [5.5, 6, 6.5, 9.98, 10],
    downbeats: [6, 10, 15],
    sections: [section('scene', 0, 16), section('drop', 16, 20)],
    lines: [line('line-1', 5, 7), line('line-2', 7, 8)],
  };
  await writeFile(target.file('timing.json'), JSON.stringify(timing));
}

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

  it('lists every beat, downbeat, lyric line start and section start inside a shot, with its frame in the shot', async () => {
    const target = await workspace();
    await knownTiming(target);

    const [third, seventh] = await list(target);

    // "shot-003" holds the frames 180 to 299 of the film. 9.98 s is its last frame but one (119); 10 s is already the
    // next shot's, and so are the beat at 5.5 s and the line that starts at 5 s, which are the shot before.
    expect(third!.anchors).toEqual([
      { time: 6, frame: 0, anchor: { type: 'downbeat', index: 0 } },
      { time: 6, frame: 0, anchor: { type: 'beat', index: 1 } },
      { time: 6.5, frame: 15, anchor: { type: 'beat', index: 2 } },
      { time: 7, frame: 30, anchor: { type: 'line', id: 'line-2', edge: 'start' } },
      { time: 9.98, frame: 119, anchor: { type: 'beat', index: 3 } },
    ]);
    // "shot-007" holds the frames 450 to 539.
    expect(seventh!.anchors).toEqual([
      { time: 15, frame: 0, anchor: { type: 'downbeat', index: 2 } },
      { time: 16, frame: 30, anchor: { type: 'section', id: 'drop', edge: 'start' } },
    ]);
  });

  it('lists anchors a world direction takes and resolves to the listed frames', async () => {
    const target = await workspace();
    await knownTiming(target);
    const [third] = await list(target);
    // An action's end is after its start at frame 0.
    const inside = third!.anchors.filter((entry) => entry.frame > 0);

    await target.direction('shot-003', { target: 'door', actions: inside.map((entry) => ({ object: 'door', end: entry.anchor })) });
    const checked = await checkWorldDirection({ projectDir: target.projectDir, shot: 'shot-003' });

    expect(checked.actions.map((action) => action.end)).toEqual([15, 30, 119]);
  });

  it('prints "no world shots" for a project without a world shot and exits 0', async () => {
    const target = await workspace({ worldShots: [], directions: {} });

    for (const args of [[], ['--json']]) {
      const result = cli(target, 'world', 'shots', target.projectDir, ...args);
      expect([result.status, result.stdout]).toEqual([0, 'no world shots\n']);
    }
  });

  it('refuses a storyboard that does not validate as validate refuses it', async () => {
    const target = await workspace();
    await writeFile(target.file('storyboard.yaml'), 'version: 1\nshots: []\n');

    const result = cli(target, 'world', 'shots', target.projectDir);
    const validate = cli(target, 'validate', target.projectDir, '--no-write');

    expect([result.status, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('✖');
    expect(result.stderr).toBe(validate.stderr);
  });

  it('prints the world shots as JSON with --json', async () => {
    const target = await workspace();
    await knownTiming(target);

    const result = cli(target, 'world', 'shots', target.projectDir, '--json');

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(await list(target));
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
