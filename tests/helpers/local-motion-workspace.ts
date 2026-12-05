// Workspaces in a temp folder: one with the demo project and, when given, files of a local motion kit
// (`local/motion/`), and a copy of the committed fixture workspace.
// The repository's packages and node_modules are linked in, so the kit's imports resolve as in a real workspace.
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { parse, stringify } from 'yaml';

export interface KitWorkspace {
  root: string;
  projectDir: string;
}

/** Folders of the demo project that hold media or derived files, which the copy leaves out. */
const DEMO_MEDIA = new Set(['assets', 'audio', 'renders', 'review']);

export async function localMotionWorkspace(files: Record<string, string> = {}): Promise<KitWorkspace> {
  const root = await emptyWorkspace();
  const demo = join(process.cwd(), 'projects', 'demo');
  const projectDir = join(root, 'projects', basename(demo));
  // The prefix also leaves out the temporary file another test may be writing the timing through right now.
  await cp(demo, projectDir, {
    recursive: true,
    filter: (source) => !DEMO_MEDIA.has(relative(demo, source).split(sep)[0]!) && !basename(source).startsWith('timing.effective.json'),
  });
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  }
  return { root, projectDir };
}

/** The committed fixture workspace: a local motion kit, and a project whose storyboard uses its four components. */
export const FIXTURE_WORKSPACE = join(process.cwd(), 'tests', 'fixtures', 'local-motion-workspace');
export const FIXTURE_PROJECT = 'projects/local-motion';

/** A copy of the fixture workspace in a temp folder; what a render left in the fixture is not copied. */
export async function fixtureWorkspace(): Promise<KitWorkspace> {
  const root = await emptyWorkspace();
  await cp(FIXTURE_WORKSPACE, root, { recursive: true, filter: (source) => !isDerived(basename(source)) });
  return { root, projectDir: join(root, FIXTURE_PROJECT) };
}

const isDerived = (name: string) => name === 'renders' || name === 'review' || name === 'timing.effective.json';

/** A workspace without projects, with the repository's packages, brand and config. */
async function emptyWorkspace(): Promise<string> {
  const repository = process.cwd();
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-motion-'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'coreslopper', type: 'module' }));
  for (const name of ['node_modules', 'packages']) await symlink(join(repository, name), join(root, name), 'dir');
  for (const name of ['brand', 'config', 'tsconfig.json']) await cp(join(repository, name), join(root, name), { recursive: true });
  return root;
}

/** Runs `action` with the workspace as the working directory, as the CLI does. */
export async function inWorkspace<T>(workspace: KitWorkspace, action: () => Promise<T>): Promise<T> {
  const cwd = process.cwd();
  process.chdir(workspace.root);
  try {
    return await action();
  } finally {
    process.chdir(cwd);
  }
}

/** Changes shots of the workspace's demo storyboard, by shot id. */
export async function editShots(workspace: KitWorkspace, changes: Record<string, Record<string, unknown>>): Promise<void> {
  const file = join(workspace.projectDir, 'storyboard.yaml');
  const storyboard = parse(await readFile(file, 'utf8')) as { shots: Record<string, unknown>[] };
  storyboard.shots = storyboard.shots.map((shot) => ({ ...shot, ...changes[shot.id as string] }));
  await writeFile(file, stringify(storyboard));
}

/** `local/motion/manifest.ts` with the given entries, written as TypeScript source. */
export function manifestSource(entries: string): string {
  return `import { defineMotionManifest } from '@coreslopper/core/browser';\n\nexport default defineMotionManifest({ ${entries} });\n`;
}

/** What a module in `local/motion/` imports the Remotion side of the registry from. */
export const REGISTRY_MODULE = '../../packages/remotion/src/motion/registry';

/** `local/motion/index.ts` that pairs the manifest with a component per name: a red box, and no type check of the names. */
export function componentsSource(names: string[]): string {
  const pairs = names.map((name) => `${name}: Box`).join(', ');
  return [
    `import { createElement } from 'react';`,
    `import { defineMotionComponents } from '${REGISTRY_MODULE}';`,
    `import manifest from './manifest';`,
    ``,
    `const Box = () => createElement('div', { style: { width: 100, height: 100, background: 'red' } });`,
    ``,
    `export default defineMotionComponents(manifest, { ${pairs} } as never);`,
    ``,
  ].join('\n');
}
