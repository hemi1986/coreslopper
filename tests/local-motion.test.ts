// A workspace's local motion kit (ADR 0065): `local/motion/manifest.ts` joins the built-in motion registry, which
// validation reads. The refusals of the render bundle are covered here at their pure functions, and in real renders by
// local-motion-render.test.ts. The fixture workspace (tests/fixtures/local-motion-workspace/) is checked end to end:
// it validates, renders a still of each shot (CORESLOPPER_RENDER_TESTS=1, which needs the Remotion browser:
// `npx remotion browser ensure`), and an update leaves it without a conflict.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, cp, mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { ValidationError, defineMotionManifest } from '@coreslopper/core';
import { afterEach, describe, expect, it } from 'vitest';
import { renderStills, stillPath } from '../packages/cli/src/contact-sheet-stills.ts';
import { initWorkspace } from '../packages/cli/src/init.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { buildVideoProps } from '../packages/cli/src/render.ts';
import { CONFLICT_SUFFIX, updateWorkspace } from '../packages/cli/src/update.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { BUILTIN_REGISTRY } from '../packages/remotion/src/motion/builtins.tsx';
import NONE from '../packages/remotion/src/motion/no-local-motion.ts';
import { motionComponent, overlayComponent, withLocalMotion } from '../packages/remotion/src/motion/registry.ts';
import {
  FIXTURE_PROJECT,
  FIXTURE_WORKSPACE,
  editShots,
  fixtureWorkspace,
  inWorkspace,
  localMotionWorkspace,
  manifestSource,
  type KitWorkspace,
} from './helpers/local-motion-workspace.ts';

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


const KIT = ['TitlePlate', 'SpinBox', 'LevelChart', 'PictureCard'];

/** Every file below `directory`, by its path relative to it, with its content. */
async function contents(directory: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    files[relative(directory, file)] = await readFile(file, 'utf8');
  }
  return files;
}

describe('the local motion fixture workspace', () => {
  it('validates: each shot draws a local component, with its data and its files', async () => {
    const target = await fixtureWorkspace();
    workspaces.push(target);

    const { motion, resolved } = await validate(target);
    const { props } = await inWorkspace(target, () => buildVideoProps({ projectDir: target.projectDir }));

    expect(motion.local).toEqual(KIT);
    expect(resolved.shots.map((shot) => shot.motion?.component)).toEqual(KIT);
    expect(resolved.warnings).toEqual([]);
    const image = `${FIXTURE_PROJECT}/assets/local/picture.svg`;
    expect(props.localData).toEqual({ levels: { colour: '#0000ff', levels: [0.4, 1, 0.7] } });
    expect(props.localProps).toMatchObject({
      'shot-001': { TitlePlate: { title: 'Local motion' } },
      'shot-002': { SpinBox: { colour: '#00ff00' } },
      'shot-004': { PictureCard: { image } },
    });
    expect(props.localFiles).toEqual([image]);
  });
});

describe('an update of a workspace with the fixture kit', () => {
  const temporary: string[] = [];
  /** The shipped files a workspace had to edit for its own components before the registry (ADR 0065). */
  const CHANGED_UPSTREAM = [
    'packages/cli/src/render.ts',
    'packages/core/src/timing.ts',
    'packages/remotion/src/components/ShotRenderer.tsx',
  ];

  async function temporaryDir(prefix: string): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), prefix));
    temporary.push(directory);
    return directory;
  }

  /** A runtime of this repository's files that init and update need here, and the three that upstream changes. */
  async function runtime(version: string): Promise<string> {
    const target = await temporaryDir('coreslopper-runtime-');
    const files = ['config/defaults.yaml', 'templates/project', 'templates/local-motion', 'tsconfig.json', ...CHANGED_UPSTREAM];
    for (const path of files) {
      await mkdir(dirname(join(target, path)), { recursive: true });
      await cp(join(process.cwd(), path), join(target, path), { recursive: true });
    }
    await writeFile(join(target, 'package.json'), `${JSON.stringify({ name: 'coreslopper', version, private: true })}\n`);
    return target;
  }

  afterEach(async () => {
    for (const directory of temporary.splice(0)) await rm(directory, { recursive: true, force: true });
  });

  it('writes no conflict copy and leaves local/ and the project as they are', async () => {
    const older = await runtime('9.9.0');
    const target = await temporaryDir('coreslopper-workspace-');
    await initWorkspace({ targetDir: target, runtimeDir: older, install: false, git: false });
    // The user's kit in place of the example kit `init` wrote, and their project.
    await rm(join(target, 'local'), { recursive: true });
    await cp(FIXTURE_WORKSPACE, target, { recursive: true });
    const kit = await contents(join(target, 'local'));
    const project = await contents(join(target, FIXTURE_PROJECT));

    const newer = await runtime('9.10.0');
    for (const path of CHANGED_UPSTREAM) await appendFile(join(newer, path), '// changed upstream\n');
    const result = await updateWorkspace({ targetDir: target, runtimeDir: newer, install: false });

    expect(result.hadBaseline).toBe(true);
    const changes = result.changes.filter((change) => change.path !== 'package.json');
    expect(changes).toEqual(expect.arrayContaining(CHANGED_UPSTREAM.map((path) => ({ path, action: 'updated' }))));
    expect(changes).toHaveLength(CHANGED_UPSTREAM.length);
    for (const path of CHANGED_UPSTREAM) {
      expect(await readFile(join(target, path), 'utf8')).toBe(await readFile(join(newer, path), 'utf8'));
    }
    expect(Object.keys(await contents(target)).filter((path) => path.endsWith(CONFLICT_SUFFIX))).toEqual([]);
    expect(await contents(join(target, 'local'))).toEqual(kit);
    expect(await contents(join(target, FIXTURE_PROJECT))).toEqual(project);
    expect(existsSync(join(target, 'local/motion/ExampleCard.tsx'))).toBe(false);
  });
});

/** The colour at the centre of an image, averaged over a 20x20 crop. */
function centreColour(file: string): number[] {
  const raw = execFileSync(resolveBinary('ffmpeg'), [
    ...['-v', 'error', '-i', file, '-vf', 'crop=20:20,scale=1:1:flags=area'],
    ...['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  ]);
  return [...raw.subarray(0, 3)];
}

describe.runIf(process.env.CORESLOPPER_RENDER_TESTS === '1')('stills of the local motion fixture workspace', () => {
  it('draw each shot with its local component', async () => {
    const target = await fixtureWorkspace();
    workspaces.push(target);
    const failures: string[] = [];

    // One bundle, a still of every shot's middle frame; the box needs software GL, which the bundle's render picks.
    const summary = await inWorkspace(target, () =>
      renderStills(target.projectDir, { progress: (event) => event.error && failures.push(`${event.shot}: ${event.error}`) }),
    );

    expect(failures).toEqual([]);
    expect(summary).toEqual({ rendered: 4, current: 0, failed: 0 });
    // The centre of each still: the plate, the box, the middle bar and the picture, in their own colours.
    const colours = ['shot-001', 'shot-002', 'shot-003', 'shot-004'].map((shot) =>
      centreColour(join(target.projectDir, stillPath(shot))).map((channel) => (channel > 150 ? 1 : channel < 100 ? 0 : channel)),
    );
    expect(colours).toEqual([
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
    ]);
  }, 480_000);
});
