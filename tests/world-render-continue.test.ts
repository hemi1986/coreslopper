// ST-262: an episode's world render continues where the earlier episode ended, tested with a stand-in for Meridian.
import { existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ValidationError, WorldRenderRecordSchema } from '../packages/core/src/index.ts';
import { renderWorldShots } from '../packages/cli/src/world-render.ts';
import { meridianStand, type StageRecord, type Stand } from './helpers/meridian-stand.ts';
import { worldSeriesWorkspace, type Episode, type SeriesWorkspace } from './helpers/world-series-project.ts';

const workspaces: SeriesWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(): Promise<SeriesWorkspace> {
  const created = await worldSeriesWorkspace();
  workspaces.push(created);
  return created;
}

const quiet = { log: () => undefined, progress: () => undefined, platform: 'linux' as const, env: {} };

async function render(
  series: SeriesWorkspace,
  episode: Episode,
  options: Parameters<typeof renderWorldShots>[3] = {},
  meridian: Stand = meridianStand(),
) {
  const result = await renderWorldShots(series.root, episode.dir, { ...quiet, run: meridian.run }, options);
  return { result, meridian };
}

async function refused(promise: Promise<unknown>): Promise<ValidationError> {
  const error = await promise.then(() => undefined, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(ValidationError);
  return error as ValidationError;
}

const stageArgs =(meridian: Stand) => meridian.calls.find((call) => call.args[0] === 'stage')!.args;
const recordOf = (episode: Episode) =>
  WorldRenderRecordSchema.parse(JSON.parse(readFileSync(episode.file('assets/worlds/render.json'), 'utf8')));
const stageRecordOf = (episode: Episode) => JSON.parse(readFileSync(episode.file('assets/worlds/stage.json'), 'utf8')) as StageRecord;

/** An action that opens the door of the set and leaves it open. */
const OPEN_DOOR = { target: 'door', note: 'The door opens.', actions: [{ object: 'door', end: 30, pos: [0, 3, 0] }] };

describe('world render of an episode', () => {
  it('ST-262: An episode continues from the earlier episode', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await first.direction(OPEN_DOOR);
    await render(series, first);
    const second = await series.episode(2, 'hangar');

    const { meridian } = await render(series, second);

    // Meridian stages episode 2 from the stage record of episode 1 and carries its world state.
    expect(stageArgs(meridian)).toContain('--match');
    expect(stageArgs(meridian)).toContain('--carry');
    expect(meridian.match).toEqual(stageRecordOf(first));
    expect(stageRecordOf(second).sets.hangar!.state_in).toEqual({ door: { pos: [0, 3, 0], rot: [0, 0, 0] } });
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
    expect(recordOf(first).continuedFrom).toBeUndefined();
  });

  it('ST-262: An episode whose sets no earlier episode rendered starts at rest', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'bridge'));
    const second = await series.episode(2, 'hangar');

    const { meridian } = await render(series, second);

    expect(stageArgs(meridian)).not.toContain('--match');
    expect(stageArgs(meridian)).not.toContain('--carry');
    expect(recordOf(second).continuedFrom).toBeUndefined();
  });

  it('ST-262: A set that changed since the earlier episode is refused', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'hangar'));
    const second = await series.episode(2, 'hangar');
    writeFileSync(series.canon('sets/hangar/world/venue.yaml'), 'version: 1\nenvironment: {sun: [1, 1, 0]}\n');

    const refusal = await refused(render(series, second));

    expect(refusal.details).toEqual([
      "set hangar differs from orbit-e01's world render: render that episode again, or run with --fresh",
    ]);
    expect(readdirSync(second.file('assets/worlds'))).toEqual(['shot-001.yaml']);
    expect(existsSync(second.file('review/worlds/shots.html'))).toBe(false);
  });

  it('ST-262: A fresh run starts every part at rest', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await first.direction(OPEN_DOOR);
    await render(series, first);
    const second = await series.episode(2, 'hangar');

    const { meridian } = await render(series, second, { fresh: true });

    expect(stageArgs(meridian)).not.toContain('--match');
    expect(stageArgs(meridian)).not.toContain('--carry');
    expect(stageRecordOf(second).sets.hangar!.state_in).toEqual({});
    expect(recordOf(second).continuedFrom).toBeUndefined();
  });
});

describe('world render of an episode beyond the scenarios', () => {
  it('renders a continued episode again after the earlier one was rendered anew, and only then', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await render(series, first);
    const second = await series.episode(2, 'hangar');
    await render(series, second);

    const same = await render(series, second);
    expect(same.result.kind).toBe('current');
    expect(same.meridian.calls).toEqual([]);

    await first.direction(OPEN_DOOR);
    await render(series, first);
    const again = await render(series, second);
    expect(again.result.kind).toBe('rendered');
    expect(stageRecordOf(second).sets.hangar!.state_in).toHaveProperty('door');
  });

  it('renders an episode again once an earlier episode has a world render', async () => {
    const series = await workspace();
    const second = await series.episode(2, 'hangar');
    await render(series, second);
    await render(series, await series.episode(1, 'hangar'));

    expect((await render(series, second)).result.kind).toBe('rendered');
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
  });

  it('keeps a fresh world render current for --fresh, and continues it again without', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await render(series, first);
    const second = await series.episode(2, 'hangar');
    await render(series, second, { fresh: true });

    await first.direction(OPEN_DOOR);
    await render(series, first);

    const fresh = await render(series, second, { fresh: true });
    expect(fresh.result.kind).toBe('current');
    expect(fresh.meridian.calls).toEqual([]);

    expect((await render(series, second)).result.kind).toBe('rendered');
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
  });

  it('keeps a fresh world render current without --fresh while there is no earlier episode to continue from', async () => {
    const series = await workspace();
    const second = await series.episode(2, 'hangar');
    await render(series, second, { fresh: true });

    const again = await render(series, second);
    expect(again.result.kind).toBe('current');
    expect(again.meridian.calls).toEqual([]);
  });

  it('renders a continued world render again with --fresh, and continues again without it', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'hangar'));
    const second = await series.episode(2, 'hangar');
    await render(series, second);

    expect((await render(series, second, { fresh: true })).result.kind).toBe('rendered');
    expect(recordOf(second).continuedFrom).toBeUndefined();

    expect((await render(series, second)).result.kind).toBe('rendered');
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
  });

  it('records a --fresh run on an episode that was rendered at rest before an earlier one appeared', async () => {
    const series = await workspace();
    const second = await series.episode(2, 'hangar');
    await render(series, second);
    await render(series, await series.episode(1, 'hangar'));

    expect((await render(series, second, { fresh: true })).result.kind).toBe('rendered');
    expect(recordOf(second).fresh).toBe(true);
    expect((await render(series, second, { fresh: true })).result.kind).toBe('current');
  });

  it('continues from the highest earlier episode whose stage record names one of its sets', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'hangar'));
    await render(series, await series.episode(2, 'hangar'), { fresh: true });
    await render(series, await series.episode(3, 'bridge'));
    await render(series, await series.episode(5, 'hangar'), { fresh: true });
    const fourth = await series.episode(4, 'hangar');

    await render(series, fourth);

    expect(recordOf(fourth).continuedFrom).toBe('orbit-e02');
  });

  it('matches the earlier episode for a plan and a draft too', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'hangar'));
    const second = await series.episode(2, 'hangar');

    for (const options of [{ plan: true }, { draft: true }]) {
      const { meridian } = await render(series, second, options);
      expect(stageArgs(meridian)).toContain('--match');
      expect(stageArgs(meridian)).toContain('--carry');
    }
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
  });

  it('refuses an earlier stage record that cannot be read, and runs fresh all the same', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    const second = await series.episode(2, 'hangar');
    for (const broken of ['{"sets":', 'null', '{"version":1}']) {
      writeFileSync(first.file('assets/worlds/stage.json'), broken);
      const meridian = meridianStand();
      const refusal = await refused(render(series, second, {}, meridian));
      expect(refusal.details).toEqual([
        "orbit-e01's assets/worlds/stage.json cannot be read: render that episode again, or run with --fresh",
      ]);
      expect(meridian.calls.filter((call) => call.args[0] === 'stage')).toEqual([]);
    }

    expect((await render(series, second, { fresh: true })).result.kind).toBe('rendered');
  });

  /** A stand-in for a Meridian of this version; `generator` says whether its sets have the same signatures. */
  const meridianOf = (version: string, generator?: string): Stand => {
    const meridian = meridianStand();
    meridian.doctor = [0, { ok: true, version, gpu: 'NVIDIA GeForce RTX 5070 Ti', opengl: '4.6' }];
    meridian.generator = generator;
    return meridian;
  };
  const differs = "set hangar differs from orbit-e01's world render: render that episode again, or run with --fresh";

  it('renders the earlier episode again after the pinned Meridian changed, and the later one then continues', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    // Rendered with the version pinned before: the workspace's installation is the pinned one now.
    await render(series, first, {}, meridianOf('0.2.0', 'old'));
    const second = await series.episode(2, 'hangar');
    expect((await refused(render(series, second, {}, meridianOf('0.6.0', 'new')))).details).toEqual([differs]);

    expect((await render(series, first, {}, meridianOf('0.6.0', 'new'))).result.kind).toBe('rendered');
    expect(recordOf(first).meridianVersion).toBe('0.6.0');
    expect((await render(series, second, {}, meridianOf('0.6.0', 'new'))).result.kind).toBe('rendered');
    expect(recordOf(second).continuedFrom).toBe('orbit-e01');
  });

  it('renders again after an own Meridian checkout changed its version', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await render(series, first);
    const meridian = meridianOf('0.4.0');

    const env = { MERIDIAN_DIR: join(series.root, '.tools', 'meridian') };
    const result = await renderWorldShots(series.root, first.dir, { ...quiet, env, run: meridian.run });

    expect(result.kind).toBe('rendered');
    expect(recordOf(first).meridianVersion).toBe('0.4.0');
    // One doctor answers both questions: which version is installed, and whether it is ready.
    expect(meridian.calls.filter((call) => call.args[0] === 'doctor')).toHaveLength(1);
  });

  it('keeps a world render of the installed Meridian current, also when that is not the pinned one', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await render(series, first, {}, meridianOf('0.2.0'));

    const again = await render(series, first, {}, meridianOf('0.2.0'));

    expect(again.result.kind).toBe('current');
    expect(again.meridian.calls.map((call) => call.args[0])).toEqual(['doctor']);
  });

  it('renders the earlier episode again when its stage record is broken or gone, and the later one then continues', async () => {
    const series = await workspace();
    const first = await series.episode(1, 'hangar');
    await render(series, first);
    const second = await series.episode(2, 'hangar');
    const file = first.file('assets/worlds/stage.json');

    for (const damage of [() => writeFileSync(file, '{"sets":'), () => unlinkSync(file)]) {
      damage();
      expect((await render(series, first)).result.kind).toBe('rendered');
      await render(series, second);
      expect(recordOf(second).continuedFrom).toBe('orbit-e01');
    }
  });

  it('gives another refusal of Meridian as Meridian says it', async () => {
    const series = await workspace();
    await render(series, await series.episode(1, 'hangar'));
    const meridian = meridianStand();
    meridian.stage = [2, { ok: false, error: 'ValueError', message: 'no matching set names in --match' }];

    const refusal = await refused(render(series, await series.episode(2, 'hangar'), {}, meridian));

    expect(refusal.details).toEqual(['no matching set names in --match']);
  });
});
