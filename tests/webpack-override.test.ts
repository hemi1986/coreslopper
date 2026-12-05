// The webpack override of the render bundle and Remotion Studio: `lottie-web` resolves to its light player (no
// expression engine, ST-090), core's NodeNext `./x.js` imports resolve to the TypeScript sources, and the two module
// names of the local motion kit resolve to the workspace's files (ADR 0065).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { webpackOverrideFor } from '../packages/remotion/webpack-override.ts';

const webpackOverride = webpackOverrideFor(process.cwd());

type Config = Parameters<typeof webpackOverride>[0];

describe('webpackOverride', () => {
  it('adds the light Lottie player beside the aliases of an alias map, and the .js extension alias', async () => {
    const { resolve } = await webpackOverride({ resolve: { alias: { react: '/react' }, extensions: ['.ts'] } } as Config);
    expect(resolve?.alias).toMatchObject({ react: '/react', 'lottie-web$': 'lottie-web/build/player/lottie_light.js' });
    expect(resolve?.extensionAlias).toEqual({ '.js': ['.ts', '.tsx', '.js'] });
    expect(resolve?.extensions).toEqual(['.ts']);
  });

  it('appends the light Lottie player to an alias list', async () => {
    const first = { name: 'react', alias: '/react' };
    const { resolve } = await webpackOverride({ resolve: { alias: [first] } } as Config);
    expect(resolve?.alias).toEqual(
      expect.arrayContaining([first, { name: 'lottie-web', alias: 'lottie-web/build/player/lottie_light.js', onlyModule: true }]),
    );
  });
});

describe('webpackOverrideFor, the local motion kit', () => {
  const roots: string[] = [];

  async function workspaceRoot(files: string[]): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-override-'));
    roots.push(root);
    await mkdir(join(root, 'local/motion'), { recursive: true });
    for (const file of files) await writeFile(join(root, file), '');
    return root;
  }

  afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  });

  /** The targets the override gives the two module names, by alias style. Every alias matches its exact name only. */
  async function targets(root: string) {
    const override = webpackOverrideFor(root);
    const map = (await override({ resolve: { alias: {} } } as Config)).resolve!.alias as Record<string, string>;
    const list = (await override({ resolve: { alias: [] } } as Config)).resolve!.alias as { name: string; alias: string; onlyModule?: boolean }[];
    const names = ['@coreslopper/local-motion', '@coreslopper/local-motion-manifest'];
    expect(Object.keys(map).filter((key) => key.startsWith('@coreslopper/'))).toEqual(names.map((name) => `${name}$`));
    const entries = list.filter((entry) => entry.name.startsWith('@coreslopper/'));
    expect(entries.map((entry) => [entry.name, entry.onlyModule])).toEqual(names.map((name) => [name, true]));
    const fromMap = names.map((name) => map[`${name}$`]);
    expect(entries.map((entry) => entry.alias)).toEqual(fromMap);
    return fromMap;
  }

  const empty = (root: string) => join(root, 'packages/remotion/src/motion/no-local-motion.ts');

  it('points each name at its file of local/motion/', async () => {
    const root = await workspaceRoot(['local/motion/index.ts', 'local/motion/manifest.ts']);

    expect(await targets(root)).toEqual([join(root, 'local/motion/index.ts'), join(root, 'local/motion/manifest.ts')]);
  });

  it('points a name whose file does not exist at the empty module', async () => {
    const none = await workspaceRoot([]);
    const manifestOnly = await workspaceRoot(['local/motion/manifest.ts']);

    expect(await targets(none)).toEqual([empty(none), empty(none)]);
    expect(await targets(manifestOnly)).toEqual([empty(manifestOnly), join(manifestOnly, 'local/motion/manifest.ts')]);
  });
});
