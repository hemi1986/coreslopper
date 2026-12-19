// ST-262: an episode's world render continues where the earlier episode ended, tested with a stand-in for Meridian.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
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
