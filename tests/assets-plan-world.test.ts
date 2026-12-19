// assets-plan and the world shots (ST-267, RM-AssetPackages): one package `world` for all of them, because one world
// render covers them all (ADR 0075 decision 5). Its status comes from the world directions, the world render and the
// art director's verdicts on the current final one.
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_MOTION, StoryboardSchema } from '../packages/core/src/index.ts';
import { assetPackages, assetsPlan, type AssetPlanInput } from '../packages/cli/src/assets-plan.ts';
import { renderWorldShots } from '../packages/cli/src/world-render.ts';
import { reviewWorldShot, type WorldReviewDeps } from '../packages/cli/src/world-review.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { SIMPLE_DIRECTION, worldRenderWorkspace, type WorldRenderOptions, type WorldRenderWorkspace } from './helpers/world-render-project.ts';

function shot(n: number, fields: Record<string, unknown>) {
  const id = `shot-${String(n).padStart(3, '0')}`;
  return { id, section: 'verse', start: { type: 'time', seconds: n }, end: { type: 'time', seconds: n + 1 }, description: `shot ${n}`, ...fields };
}

const motionShot = (n: number) => shot(n, { source: 'motion', motion: { component: 'TitleCard' } });
const worldShot = (n: number) => shot(n, { source: 'world', refs: { sets: ['hangar'] } });

const storyboardOf = (...shots: ReturnType<typeof shot>[]) => StoryboardSchema.parse({ version: 1, shots });

function plan(fields: Partial<AssetPlanInput> & Pick<AssetPlanInput, 'storyboard'>) {
  return assetPackages({ registry: BUILTIN_MOTION, verdicts: [], queue: { items: [] }, batchSize: 5, ...fields });
}

// A project with the world shots shot-003 and shot-007, rendered by the Meridian stand-in and judged by a fake art
// director, so the record and the verdict log are the ones the two commands write.
const workspaces: WorldRenderWorkspace[] = [];
afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

async function workspace(options: WorldRenderOptions = {}): Promise<WorldRenderWorkspace> {
  const created = await worldRenderWorkspace(options);
  workspaces.push(created);
  return created;
}

const render = (target: WorldRenderWorkspace, options: { draft?: boolean } = {}) =>
  renderWorldShots(
    target.root,
    target.projectDir,
    { run: meridianStand().run, log: () => undefined, progress: () => undefined, platform: 'linux', env: {} },
    options,
  );

const written = async (_input: unknown, output: string) => {
  await writeFile(output, 'png');
  return output;
};

async function judge(target: WorldRenderWorkspace, shotId: string, verdict: 'pass' | 'fail' = 'pass'): Promise<void> {
  const answer = { verdict, score: verdict === 'pass' ? 8 : 3, issues: verdict === 'pass' ? [] : ['the door is hidden -> move the camera'], fix_prompt: 'none' };
  const deps: WorldReviewDeps = {
    frame: (clip, _position, output) => written(clip, output),
    sheet: async (tiles, output) => void (await written(tiles, output)),
    runner: async () => JSON.stringify({ structured_output: answer }),
  };
  await reviewWorldShot(target.projectDir, { shot: shotId, deps });
}

const worldPackage = async (target: WorldRenderWorkspace) => (await assetsPlan(target.projectDir)).find((entry) => entry.kind === 'world');

describe('assets-plan world package', () => {
  it('has exactly one package of kind world that names the world shots, and none without world shots', () => {
    const packages = plan({ storyboard: storyboardOf(worldShot(1), motionShot(2), worldShot(3)) });
    expect(packages.filter((entry) => entry.kind === 'world')).toMatchObject([{ id: 'world', shots: ['shot-001', 'shot-003'] }]);
    expect(plan({ storyboard: storyboardOf(motionShot(1)) })).toEqual([]);
  });

  it('puts no world shot into a generation batch or a component package, on a storyboard that mixes all sources', () => {
    const prompts = { keyframe: 'k', video: 'v' };
    const storyboard = StoryboardSchema.parse({
      version: 1,
      components: [{ name: 'A', purpose: 'The planned component.' }],
      shots: [
        worldShot(1),
        shot(2, { source: 'motion', motion: { component: 'A' } }),
        shot(3, { source: 'ai-clip', prompts }),
        shot(4, { source: 'footage', asset: 'assets/footage/room.mp4' }),
        shot(5, { source: 'mixed', prompts, layers: [{ type: 'ai-clip', zIndex: 0 }, { type: 'motion', component: 'A', zIndex: 1 }] }),
        worldShot(6),
      ],
    });
    expect(plan({ storyboard, batchSize: 1 }).map((entry) => [entry.kind, entry.shots])).toEqual([
      ['component', ['shot-002', 'shot-005']],
      ['batch', ['shot-003']],
      ['batch', ['shot-005']],
      ['world', ['shot-001', 'shot-006']],
    ]);
  });

  it('is open while a world direction is missing, and names the shot without one', async () => {
    const target = await workspace({ directions: { 'shot-003': SIMPLE_DIRECTION } });

    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'no world direction: shot-007' });
  });

  it('is open while the world render is not rendered, a draft, or changed', async () => {
    const target = await workspace();
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'world render not rendered' });

    await render(target, { draft: true });
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'world render is a draft' });

    await render(target);
    await target.direction('shot-003', { target: 'door', note: 'The door rises slowly.' });
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'world render changed' });
    expect(existsSync(target.file('timing.effective.json'))).toBe(false);
  });

  it('is open while a world shot has no verdict on the current final world render', async () => {
    const target = await workspace();
    await render(target, { draft: true });
    await judge(target, 'shot-003');
    await judge(target, 'shot-007');
    await render(target);
    // The verdicts on the draft do not count for the final world render.
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'no verdict on the current world render: shot-003, shot-007' });

    await judge(target, 'shot-003');
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'no verdict on the current world render: shot-007' });

    // Neither does a verdict on an earlier final world render.
    await judge(target, 'shot-007');
    await target.direction('shot-003', { target: 'door', note: 'The door rises slowly.' });
    await render(target);
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'no verdict on the current world render: shot-003, shot-007' });
  });

  it('is done when the world render is final and current and every world shot has a passing verdict on it', async () => {
    const target = await workspace();
    await render(target);
    await judge(target, 'shot-003');
    await judge(target, 'shot-007');

    expect(await worldPackage(target)).toMatchObject({ status: 'done', reason: '' });
  });

  it('counts failed verdicts of every world render, as the other packages do: done after three, naming the shot', async () => {
    const target = await workspace();
    await render(target, { draft: true });
    await judge(target, 'shot-003', 'fail');
    await render(target);
    await judge(target, 'shot-003', 'fail');
    await judge(target, 'shot-007');
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'last verdict failed: shot-003 (2 of 3)' });

    await target.direction('shot-003', { target: 'door', note: 'The door rises slowly.' });
    await render(target);
    await judge(target, 'shot-007');
    // Three failed verdicts accept the shot as it is only once the current world render has been judged.
    await judge(target, 'shot-003', 'fail');
    expect(await worldPackage(target)).toMatchObject({ status: 'done', reason: 'accepted after 3 failed verdicts: shot-003' });

    await target.direction('shot-003', { target: 'door', note: 'The door rises fast.' });
    await render(target);
    await judge(target, 'shot-007');
    expect(await worldPackage(target)).toMatchObject({ status: 'open', reason: 'no verdict on the current world render: shot-003' });
  });
});
