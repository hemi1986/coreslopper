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

describe('motion.local beyond the story scenarios', () => {
  const MIXED = [
    { type: 'motion', component: 'Grid', zIndex: 0 },
    { type: 'motion', component: 'PulseCard', zIndex: 1 },
    { type: 'motion', component: 'Billboard', zIndex: 2 },
  ];
  const BOTH = `${PULSE_CARD}, Billboard: { props: z.object({ title: z.string() }) }`;

  it('checks motion.local against the schema of every local component of a shot', async () => {
    const target = await workspace(BOTH);
    const shot = (local: Record<string, unknown>) => ({ 'shot-003': { source: 'mixed', motion: { local }, layers: MIXED } });

    await editShots(target, shot({ count: 3, title: 'Final' }));
    await expect(validate(target)).resolves.toBeDefined();

    await editShots(target, shot({ count: 3, title: 4 }));
    await expect(validate(target)).rejects.toThrow('Shot "shot-003" Billboard motion.local.title: ');
  });

  // A dropped promise that rejects would end the process; Vitest reports one as an unhandled error and fails the run.
  it.each([
    ['a refinement', 'z.object({}).refine(async () => { throw new Error("offline"); })'],
    ['a super refinement', 'z.object({}).superRefine(async () => { throw new Error("offline"); })'],
    ['a field transform', 'z.object({ note: z.number().optional().transform(async () => { throw new Error("offline"); }) })'],
    ['a check after a wait', 'z.object({}).refine(async () => { await new Promise((done) => setTimeout(done, 5)); throw new Error("offline"); })'],
  ])('refuses %s that is asynchronous and rejects, and leaves no unhandled rejection', async (_kind, schema) => {
    const target = await workspace(`PulseCard: { props: ${schema} }`);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard' } } });

    await expect(validate(target)).rejects.toThrow('Shot "shot-003" PulseCard motion.local: its props schema failed');
    await new Promise((done) => setTimeout(done, 30));
  });

  it('checks a shot without motion.local as an empty one', async () => {
    const target = await workspace(PULSE_CARD);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard' } } });

    await expect(validate(target)).rejects.toThrow('Shot "shot-003" PulseCard motion.local.count: ');
  });

  it('accepts any motion.local and overlay props for a component without a schema', async () => {
    const target = await workspace('PulseCard: {}, ScoreBug: { overlay: true }');
    const overlay = [{ component: 'ScoreBug', props: { box: 'left', boxes: 1, formats: 'all', color: 'teal', at: 'never' } }];
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', props: { overlay }, local: { count: 'three' } } } });

    await expect(validate(target)).resolves.toMatchObject({ resolved: { warnings: [] } });
  });

  it('refuses a motion.local that is no map of props', async () => {
    const target = await workspace('PulseCard: {}');
    for (const local of ['three', null, [1]]) {
      await editShots(target, { 'shot-003': { motion: { component: 'PulseCard', local } } });
      await expect(validate(target)).rejects.toThrow(ValidationError);
    }
  });

  it('refuses a string of overlay names, built in or local', async () => {
    const target = await workspace('ScoreBug: { overlay: true }');
    await editShots(target, { 'shot-003': { motion: { component: 'TitleCard', props: { overlay: 'InkStamp + ScoreBug' } } } });

    await expect(validate(target)).rejects.toThrow('Shot "shot-003" motion.props.overlay: ');
  });

  it.each([
    ['a check that throws', "z.object({}).refine(() => { throw new Error('boom'); })", 'boom'],
    ['an async check', 'z.object({}).refine(async () => true)', 'Promise'],
  ])('refuses the shot when the schema has %s', async (_case, schema, reason) => {
    const target = await workspace(`PulseCard: { props: ${schema} }`);
    await editShots(target, { 'shot-003': { motion: { component: 'PulseCard' } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Shot "shot-003" PulseCard motion.local: its props schema failed: ');
    await expect(refused).rejects.toThrow(reason);
  });
});
