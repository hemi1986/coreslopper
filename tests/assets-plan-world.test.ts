// assets-plan and the world shots (ST-267, RM-AssetPackages): one package `world` for all of them, because one world
// render covers them all (ADR 0075 decision 5). Its status comes from the world directions, the world render and the
// art director's verdicts on the current final one.
import { describe, expect, it } from 'vitest';
import { BUILTIN_MOTION, StoryboardSchema } from '../packages/core/src/index.ts';
import { assetPackages, type AssetPlanInput } from '../packages/cli/src/assets-plan.ts';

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

describe('assets-plan world package', () => {
  it('has exactly one package of kind world that names the world shots, and none without world shots', () => {
    const packages = plan({ storyboard: storyboardOf(worldShot(1), motionShot(2), worldShot(3)) });
    expect(packages.filter((entry) => entry.kind === 'world')).toMatchObject([{ id: 'world', shots: ['shot-001', 'shot-003'] }]);
    expect(plan({ storyboard: storyboardOf(motionShot(1)) })).toEqual([]);
  });
});
