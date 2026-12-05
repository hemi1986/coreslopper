// A workspace's local motion kit (ADR 0065): `local/motion/manifest.ts` joins the built-in motion registry, which
// validation reads. The refusals of the render bundle are covered here at their pure functions, and in real renders by
// local-motion-render.test.ts.
import { rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ValidationError, defineMotionManifest } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { validateProject } from '../packages/cli/src/validate.ts';
import { BUILTIN_REGISTRY } from '../packages/remotion/src/motion/builtins.tsx';
import NONE from '../packages/remotion/src/motion/no-local-motion.ts';
import { motionComponent, overlayComponent, withLocalMotion } from '../packages/remotion/src/motion/registry.ts';
import { editShots, inWorkspace, localMotionWorkspace, manifestSource, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const workspaces: KitWorkspace[] = [];

async function workspace(files?: Record<string, string>): Promise<KitWorkspace> {
  const created = await localMotionWorkspace(files);
  workspaces.push(created);
  return created;
}

const validate = (target: KitWorkspace) => inWorkspace(target, () => validateProject(target.projectDir, { write: false }));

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

  it('refuses a local name with surrounding whitespace, which would read as a built-in one', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource("'TitleCard ': {}, '\\tPulseCard': {}") });
    await editShots(target, { 'shot-001': { motion: { component: 'TitleCard ', props: {} } } });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('local/motion/manifest.ts does not export a motion manifest');
    await expect(refused).rejects.toThrow('"TitleCard " has surrounding whitespace; "\\tPulseCard" has surrounding whitespace');
  });

  it('refuses a local name that differs from a built-in one in case only', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('titlecard: {}, NEONSIGN: { overlay: true }, PulseCard: {}') });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('Motion component "titlecard", "NEONSIGN" is built in: local/motion/manifest.ts must not name it');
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

describe('a local motion kit that is not one', () => {
  it.each([
    ['no default export', 'export const manifest = { PulseCard: {} };'],
    ['a list', 'export default ["PulseCard"];'],
    ['an entry that is no object', 'export default { PulseCard: true };'],
    ['a misspelt flag', 'export default { PulseCard: { overly: true } };'],
    ['props that are no schema', 'export default { PulseCard: { props: { count: 1 } } };'],
    ['a paired registry', 'export default { manifest: { PulseCard: {} }, components: {} };'],
    ['an empty paired registry', 'export default { manifest: {}, components: {} };'],
    ['props with a shape but no safeParse', 'export default { PulseCard: { props: { shape: {} } } };'],
    ['a data file schema without safeParse', "export default { PulseCard: { dataFiles: { board: { file: 'a.yaml', schema: {} } } } };"],
  ])('refuses a manifest module with %s, naming the file', async (_case, source) => {
    const target = await workspace({ 'local/motion/manifest.ts': source });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('local/motion/manifest.ts does not export a motion manifest by default');
  });

  it('refuses a manifest module that cannot be loaded, naming the file', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': "throw new Error('boom');" });

    const refused = validate(target);

    await expect(refused).rejects.toThrow(ValidationError);
    await expect(refused).rejects.toThrow('local/motion/manifest.ts could not be loaded: boom');
  });

  it('refuses a component module without a manifest', async () => {
    const target = await workspace({ 'local/motion/index.ts': 'export default null;' });

    await expect(validate(target)).rejects.toThrow('local/motion/index.ts needs local/motion/manifest.ts');
  });

  it('reads a changed manifest again, as the running board does', async () => {
    const target = await workspace({ 'local/motion/manifest.ts': manifestSource('PulseCard: {}') });
    await validate(target);

    const file = join(target.root, 'local/motion/manifest.ts');
    await writeFile(file, manifestSource('ScoreBug: {}'));
    await utimes(file, new Date(), new Date(Date.now() + 5_000));

    await expect(validate(target)).resolves.toMatchObject({ motion: { local: ['ScoreBug'] } });
  });

  it('accepts every option of a manifest entry', async () => {
    const entries = `PulseCard: { props: z.object({ title: z.string() }), threeD: true, wrapsMedia: 'one', drawsText: true,
      staticProps: { tone: 'warm' }, assets: ['image'], dataFiles: { board: { file: 'scoreboard.yaml', schema: z.object({}), assets: ['logo'] } } }`;
    const target = await workspace({ 'local/motion/manifest.ts': `import { z } from 'zod';\n${manifestSource(entries)}` });

    await expect(validate(target)).resolves.toMatchObject({ motion: { local: ['PulseCard'] } });
  });
});

// What the render bundle does with the two default exports; NONE stands for a file the workspace does not have.
describe('the render registry with a local motion kit', () => {
  const Component = () => null;
  const manifest = defineMotionManifest({ PulseCard: {}, ScoreBug: { overlay: true } });
  const kit = (components: Record<string, unknown>) => ({ manifest, components });

  it('is the built-in registry without local/motion/', () => {
    expect(withLocalMotion(BUILTIN_REGISTRY, NONE, NONE)).toBe(BUILTIN_REGISTRY);
  });

  it('adds the local components beside the built-in ones', () => {
    const registry = withLocalMotion(BUILTIN_REGISTRY, manifest, kit({ PulseCard: Component, ScoreBug: Component }));

    expect(motionComponent(registry, 'PulseCard')).toBe(Component);
    expect(overlayComponent(registry, 'ScoreBug')).toBe(Component);
    expect(motionComponent(registry, 'TitleCard')).toBe(BUILTIN_REGISTRY.components.TitleCard);
  });

  it('names every manifest name without a component and every component without a manifest entry', () => {
    const load = () => withLocalMotion(BUILTIN_REGISTRY, manifest, kit({ PulseCard: undefined, Billboard: Component, TitleCard: Component }));

    expect(load).toThrow(ValidationError);
    expect(load).toThrow(
      '"PulseCard" has no component in local/motion/index.ts; "ScoreBug" has no component in local/motion/index.ts; "Billboard" in local/motion/index.ts is not in local/motion/manifest.ts; "TitleCard" in local/motion/index.ts is not in local/motion/manifest.ts',
    );
  });

  it('names every manifest name when there is no component module', () => {
    expect(() => withLocalMotion(BUILTIN_REGISTRY, manifest, NONE)).toThrow(
      '"PulseCard" has no component in local/motion/index.ts; "ScoreBug" has no component in local/motion/index.ts',
    );
  });

  it('refuses a component module without a manifest, or without paired components by default', () => {
    expect(() => withLocalMotion(BUILTIN_REGISTRY, NONE, kit({}))).toThrow('local/motion/index.ts needs local/motion/manifest.ts');
    for (const notPaired of [undefined, null, Component, { PulseCard: Component }]) {
      expect(() => withLocalMotion(BUILTIN_REGISTRY, manifest, notPaired)).toThrow(
        'local/motion/index.ts does not export its components by default',
      );
    }
  });

  it('refuses a built-in name and a default export that is no manifest', () => {
    expect(() => withLocalMotion(BUILTIN_REGISTRY, { TitleCard: {} }, NONE)).toThrow('Motion component "TitleCard" is built in');
    expect(() => withLocalMotion(BUILTIN_REGISTRY, undefined, NONE)).toThrow('local/motion/manifest.ts does not export a motion manifest');
  });

  it('reads a default export of null as what a file exports, not as a missing file', () => {
    for (const components of [NONE, null, kit({})]) {
      expect(() => withLocalMotion(BUILTIN_REGISTRY, null, components)).toThrow('local/motion/manifest.ts does not export a motion manifest');
    }
    expect(() => withLocalMotion(BUILTIN_REGISTRY, NONE, null)).toThrow('local/motion/index.ts needs local/motion/manifest.ts');
  });
});

