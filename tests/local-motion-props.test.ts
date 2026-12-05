// A local component's props (ADR 0065): `motion.local` and the entry of a local overlay are checked by the schema of
// the local manifest only, while `motion.props` keeps the built-in kit's meaning.
import { rm } from 'node:fs/promises';
import { ValidationError } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

/** A workspace whose local motion manifest has the given entries; `z` is zod. */
async function workspace(entries: string): Promise<KitWorkspace> {
  const created = await localMotionWorkspace({ 'local/motion/manifest.ts': `import { z } from 'zod';\n${manifestSource(entries)}` });
  workspaces.push(created);
  return created;
}

const validate = (target: KitWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

const PULSE_CARD = 'PulseCard: { props: z.object({ count: z.number() }) }';

describe('the props of a local motion component', () => {
  it("ST-109: A local component's props are checked by its schema", async () => {
    const target = await workspace(PULSE_CARD);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', local: { count: 'three' } } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Shot "shot-003" PulseCard motion.local.count: ');
  });

  it('ST-109: Upstream shot keys keep their meaning beside a local component', async () => {
    // PulseCard takes keys of the names upstream uses in motion.props, with shapes of its own.
    const target = await workspace(
      'PulseCard: { props: z.object({ world: z.string(), lyrics: z.object({ style: z.string() }) }) }',
    );
    const local = { world: 'hud', lyrics: { style: 'ticker' } };
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', local } } });

    const { resolved } = await validate(target);

    expect(resolved.shots[2]!.motion?.local).toEqual(local);
    expect(resolved.warnings).toEqual([]);

    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', props: { world: 'hud' }, local } } });
    await expect(validate(target)).rejects.toThrow('Shot "shot-003" motion.props.world: world must be real or skin');
  });

  it('ST-109: A local overlay is checked by its own schema', async () => {
    const target = await workspace('ScoreBug: { overlay: true, props: z.object({ label: z.string() }) }');
    const overlay = [{ component: 'ScoreBug', props: { label: 3 } }];
    await editShots(target, { 'shot-004': { source: 'footage', asset: 'assets/footage/street.mp4', motion: { props: { overlay } } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('ScoreBug overlay of shot "shot-004" motion.props.overlay.0.props.label: ');
  });
});
