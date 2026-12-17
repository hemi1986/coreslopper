// `init` writes the example local motion kit (ADR 0065) of templates/local-motion/ into a workspace's local/motion/
// and leaves an existing local/ as it is. The example passes its own test there and validates in a storyboard.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { initWorkspace } from '../packages/cli/src/init.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { editShots, inWorkspace, localMotionWorkspace } from './helpers/local-motion-workspace.ts';

const repository = process.cwd();
const TEMPLATE = join(repository, 'templates', 'local-motion');
const KIT_FILES = ['ExampleCard.test.ts', 'ExampleCard.tsx', 'index.ts', 'manifest.ts'];
const temporary: string[] = [];

async function temporaryDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix));
  temporary.push(directory);
  return directory;
}

async function put(root: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

/** A runtime with the template and what a workspace's Vitest run reads. */
async function runtimeFixture(): Promise<string> {
  const runtime = await temporaryDir('coreslopper-runtime-');
  for (const path of ['config/defaults.yaml', 'templates/project', 'templates/local-motion', 'vitest.config.ts', 'tests/helpers/temp-root.ts', 'tsconfig.json']) {
    await mkdir(dirname(join(runtime, path)), { recursive: true });
    await cp(join(repository, path), join(runtime, path), { recursive: true });
  }
  await put(runtime, 'package.json', `${JSON.stringify({ name: 'coreslopper', type: 'module', private: true })}\n`);
  return runtime;
}

async function init(target: string, force = false): Promise<void> {
  await initWorkspace({ targetDir: target, runtimeDir: await runtimeFixture(), force, install: false, git: false });
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('the example local motion kit', () => {
  it('is written into local/motion/ at init, and the Vitest run of the workspace passes its tests', async () => {
    const target = await temporaryDir('coreslopper-workspace-');

    await init(target);

    expect((await readdir(join(target, 'local', 'motion'))).sort()).toEqual(KIT_FILES);
    for (const file of KIT_FILES) {
      expect(await readFile(join(target, 'local', 'motion', file), 'utf8')).toBe(await readFile(join(TEMPLATE, file), 'utf8'));
    }
    // What the runtime and `npm install` would put there. `packages/` is copied: as a link out of the workspace, Vitest
    // would not load the kit the way it does in a real one.
    await cp(join(repository, 'packages'), join(target, 'packages'), { recursive: true, filter: (source) => basename(source) !== 'node_modules' });
    await symlink(join(repository, 'node_modules'), join(target, 'node_modules'), 'dir');
    // The workspace's shipped tests load the kit as `validate` does, the board's with a stubbed `document`. A file time
    // with a fraction of a millisecond once ended the import's query like a file extension, so Vite did not load it.
    await utimes(join(target, 'local', 'motion', 'manifest.ts'), 1_700_000_000.0005, 1_700_000_000.0005);
    await put(
      target,
      'tests/kit.test.ts',
      `import { expect, it, vi } from 'vitest';
import { loadMotionRegistry } from '../packages/cli/src/local-motion.ts';

it('loads the kit', async () => {
  // As the board's tests stub it; with it, the tsx fallback of the loader cannot load either.
  vi.stubGlobal('document', {});
  expect((await loadMotionRegistry(process.cwd())).local).toEqual(['ExampleCard']);
});
`,
    );
    const output = execFileSync(process.execPath, [join(repository, 'node_modules', 'vitest', 'vitest.mjs'), 'run'], {
      cwd: target,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
    });
    expect(output).toContain('local/motion/ExampleCard.test.ts');
    expect(output).toContain('tests/kit.test.ts');
  }, 120_000);

  it('is not written into a folder whose local/ exists', async () => {
    const withKit = await temporaryDir('coreslopper-workspace-');
    await put(withKit, 'local/motion/manifest.ts', 'mine\n');
    const withoutKit = await temporaryDir('coreslopper-workspace-');
    await put(withoutKit, 'local/notes.md', 'mine\n');

    await init(withKit, true);
    await init(withoutKit, true);

    expect(await readdir(join(withKit, 'local', 'motion'))).toEqual(['manifest.ts']);
    expect(await readFile(join(withKit, 'local', 'motion', 'manifest.ts'), 'utf8')).toBe('mine\n');
    expect(await readdir(join(withoutKit, 'local'))).toEqual(['notes.md']);
    expect(existsSync(join(withoutKit, 'local', 'motion'))).toBe(false);
  });

  it('validates in a storyboard, and a wrong prop is refused', async () => {
    const files = Object.fromEntries(
      await Promise.all(KIT_FILES.map(async (file) => [`local/motion/${file}`, await readFile(join(TEMPLATE, file), 'utf8')] as const)),
    );
    const workspace = await localMotionWorkspace(files);
    temporary.push(workspace.root);
    const validate = () => inWorkspace(workspace, () => validateProject(workspace.projectDir, { write: false }));
    const shot = (title: unknown) => ({ 'shot-001': { motion: { component: 'ExampleCard', local: { title } } } });

    await editShots(workspace, shot('Hello'));
    expect((await validate()).motion.local).toEqual(['ExampleCard']);

    await editShots(workspace, shot(42));
    await expect(validate()).rejects.toThrow('Shot "shot-001" ExampleCard motion.local.title');
  });
});
