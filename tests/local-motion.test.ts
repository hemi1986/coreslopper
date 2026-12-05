// A workspace's local motion kit (ADR 0065): `local/motion/manifest.ts` joins the built-in motion registry, which
// validation reads. The refusals of the render bundle are covered here at their pure functions, and in real renders by
// local-motion-render.test.ts.
import { rm } from 'node:fs/promises';
import { ValidationError } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type TestWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: TestWorkspace[] = [];

async function workspace(files?: Record<string, string>): Promise<TestWorkspace> {
  const created = await localMotionWorkspace(files);
  workspaces.push(created);
  return created;
}

const validate = (target: TestWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

afterEach(async () => {
  for (const created of workspaces.splice(0)) await rm(created.root, { recursive: true, force: true });
});

describe('validation with a local motion kit', () => {
  it('ST-108: A local component is a known motion component', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('PulseCard: {}') });
    await editShots(target, { 'shot-001': { motion: { component: 'PulseCard', props: {} } } });

    const { motion, resolved } = await validate(target);

    expect(resolved.shots[0]!.motion?.component).toBe('PulseCard');
    expect(motion.local).toEqual(['PulseCard']);
    expect(Object.keys(motion.manifest)).toEqual(expect.arrayContaining(['TitleCard', 'NeonSign', 'PulseCard']));
  });

  it('ST-108: A local component with a built-in name is refused', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('TitleCard: {}') });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Motion component "TitleCard" is built in: local/motion/manifest.ts must not name it');
  });

  it('accepts a local component in a motion layer, and one with overlay true in motion.props.overlay', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('PulseCard: {}, ScoreBug: { overlay: true }') });
    await editShots(target, {
      'shot-001': {
        source: 'mixed',
        motion: { props: { overlay: [{ component: 'ScoreBug', props: { label: 3 } }, { component: 'InkStamp', props: { text: 'OK', box: { x: 0, y: 0, w: 0.2, h: 0.1 } } }] } },
        layers: [
          { type: 'motion', component: 'Grid', zIndex: 0 },
          { type: 'motion', component: 'PulseCard', zIndex: 1 },
        ],
      },
    });

    await expect(validate(target)).resolves.toMatchObject({ motion: { local: ['PulseCard', 'ScoreBug'] } });
  });

  it('keeps overlays and motion components apart for local ones too', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('PulseCard: {}, ScoreBug: { overlay: true }') });
    await editShots(target, { 'shot-001': { motion: { component: 'ScoreBug', props: {} } } });
    await expect(validate(target)).rejects.toThrow(/unknown component "ScoreBug"\. Known: TitleCard, .*, KineticLyrics, PulseCard\.$/);

    await editShots(target, { 'shot-001': { motion: { component: 'TitleCard', props: { overlay: [{ component: 'PulseCard' }] } } } });
    await expect(validate(target)).rejects.toThrow(/component must be one of NeonSign, .*, EndCard, ScoreBug; got "PulseCard"/);
  });
});
