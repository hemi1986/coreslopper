import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { initWorkspace } from '../packages/cli/src/init.ts';
import { compareVersions, printUpdateSummary, updateWorkspace, type UpdateAction } from '../packages/cli/src/update.ts';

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

async function runtimeFixture(version: string, files: Record<string, string>): Promise<string> {
  const runtime = await temporaryDir('coreslopper-runtime-');
  await mkdir(join(runtime, 'config'), { recursive: true });
  await cp(join(process.cwd(), 'config', 'defaults.yaml'), join(runtime, 'config', 'defaults.yaml'));
  await cp(join(process.cwd(), 'templates', 'project'), join(runtime, 'templates', 'project'), {
    recursive: true,
  });
  await put(runtime, 'package.json', `${JSON.stringify({ name: 'coreslopper', version, private: true })}\n`);
  await put(runtime, '.mcp.json', '{"mcpServers":{}}\n');
  for (const [path, content] of Object.entries(files)) await put(runtime, path, content);
  return runtime;
}

async function workspaceFrom(runtime: string): Promise<string> {
  const target = await temporaryDir('coreslopper-workspace-');
  await initWorkspace({ targetDir: target, runtimeDir: runtime, install: false, git: false });
  return target;
}

function actions(changes: { path: string; action: UpdateAction }[]): Record<string, UpdateAction> {
  // package.json carries the version, so it changes with every release.
  return Object.fromEntries(
    changes.filter((change) => change.path !== 'package.json').map((change) => [change.path, change.action]),
  );
}

const read = (root: string, path: string) => readFile(join(root, path), 'utf8');

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('workspace update', () => {
  it('merges upstream changes with local edits using the recorded baseline', async () => {
    const v1 = await runtimeFixture('9.9.0', {
      'skills/untouched.md': 'v1\n',
      'skills/local-only.md': 'v1\n',
      'skills/both.md': 'v1\n',
      'skills/obsolete.md': 'v1\n',
      'skills/obsolete-edited.md': 'v1\n',
      'skills/deleted-locally.md': 'v1\n',
      'projects/demo/state.json': 'v1\n',
      'package-lock.json': 'lock v1\n',
    });
    const target = await workspaceFrom(v1);

    await writeFile(join(target, 'skills/local-only.md'), 'mine\n');
    await writeFile(join(target, 'skills/both.md'), 'mine\n');
    await writeFile(join(target, 'skills/obsolete-edited.md'), 'mine\n');
    await rm(join(target, 'skills/deleted-locally.md'));
    await writeFile(join(target, 'projects/demo/state.json'), 'rendered locally\n');
    await writeFile(join(target, 'package-lock.json'), 'lock rewritten by npm\n');
    await writeFile(join(target, '.env'), 'FAL_KEY=secret\n');
    const mcpBefore = await read(target, '.mcp.json');

    const v2 = await runtimeFixture('9.10.0', {
      'skills/untouched.md': 'v2\n',
      'skills/local-only.md': 'v1\n',
      'skills/both.md': 'v2\n',
      'skills/deleted-locally.md': 'v2\n',
      'skills/new.md': 'v2\n',
      'projects/demo/state.json': 'v2\n',
      'projects/demo/new-file.md': 'v2\n',
      'package-lock.json': 'lock v2\n',
    });
    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });

    expect(result.hadBaseline).toBe(true);
    expect(result.toVersion).toBe('9.10.0');
    expect(actions(result.changes)).toEqual({
      'skills/untouched.md': 'updated',
      'skills/both.md': 'conflict',
      'skills/deleted-locally.md': 'skipped-deleted-locally',
      'skills/new.md': 'added',
      'projects/demo/new-file.md': 'added',
      'package-lock.json': 'updated',
      'skills/obsolete.md': 'removed',
      'skills/obsolete-edited.md': 'kept-removed-upstream',
    });
    expect(result.keptLocal).toEqual(['skills/local-only.md']);

    expect(await read(target, 'skills/untouched.md')).toBe('v2\n');
    expect(await read(target, 'skills/local-only.md')).toBe('mine\n');
    expect(await read(target, 'skills/both.md')).toBe('mine\n');
    expect(await read(target, 'skills/both.md.coreslopper-new')).toBe('v2\n');
    expect(existsSync(join(target, 'skills/obsolete.md'))).toBe(false);
    expect(await read(target, 'skills/obsolete-edited.md')).toBe('mine\n');
    expect(existsSync(join(target, 'skills/deleted-locally.md'))).toBe(false);
    expect(await read(target, 'projects/demo/state.json')).toBe('rendered locally\n');
    expect(await read(target, 'package-lock.json')).toBe('lock v2\n');
    expect(await read(target, '.env')).toBe('FAL_KEY=secret\n');
    expect(await read(target, '.mcp.json')).toBe(mcpBefore);

    const marker = JSON.parse(await read(target, 'coreslopper.workspace.json')) as {
      runtimeVersion: string;
      files: Record<string, string>;
      updated?: string;
    };
    expect(marker.runtimeVersion).toBe('9.10.0');
    expect(marker.updated).toBeTruthy();
    expect(marker.files['skills/obsolete.md']).toBeUndefined();

    // A second update with the same runtime is a no-op: the conflict was recorded as seen.
    const again = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });
    expect(again.changes).toEqual([]);
  });

  it('only adds missing files to the bench settings and cases, and keeps the README current', async () => {
    const v1 = await runtimeFixture('9.9.0', {
      'bench/README.md': 'v1\n',
      'bench/bench.yaml': 'budget v1\n',
      'bench/targets.yaml': 'targets v1\n',
      'bench/cases/example.yaml': 'v1\n',
      'bench/cases/leaves-upstream.yaml': 'v1\n',
    });
    const target = await workspaceFrom(v1);
    // The model-bench skill edits the targets and the budget, and the user adds a case of their own.
    await writeFile(join(target, 'bench/targets.yaml'), 'targets mine\n');
    await put(target, 'bench/cases/my-scene.yaml', 'mine\n');

    const v2 = await runtimeFixture('9.10.0', {
      'bench/README.md': 'v2\n',
      'bench/bench.yaml': 'budget v2\n',
      'bench/targets.yaml': 'targets v2\n',
      'bench/cases/example.yaml': 'v2\n',
      'bench/cases/new-example.yaml': 'v2\n',
    });
    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });

    expect(actions(result.changes)).toEqual({ 'bench/README.md': 'updated', 'bench/cases/new-example.yaml': 'added' });
    expect(await read(target, 'bench/README.md')).toBe('v2\n');
    expect(await read(target, 'bench/bench.yaml')).toBe('budget v1\n');
    expect(await read(target, 'bench/targets.yaml')).toBe('targets mine\n');
    expect(await read(target, 'bench/cases/example.yaml')).toBe('v1\n');
    expect(await read(target, 'bench/cases/leaves-upstream.yaml')).toBe('v1\n');
    expect(await read(target, 'bench/cases/my-scene.yaml')).toBe('mine\n');
    expect(existsSync(join(target, 'bench/targets.yaml.coreslopper-new'))).toBe(false);
  });

  it('leaves an existing set library entry untouched', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n' });
    const target = await workspaceFrom(v1);
    const entry = 'version: 1\nid: neon-bar\nname: Neon Bar\ndescription: A narrow bar in blue neon.\nprompt: narrow bar, blue neon\n';
    await put(target, 'library/sets/neon-bar/set.yaml', entry);
    await put(target, 'library/sets/neon-bar/bar.png', 'reference\n');
    await put(target, 'library/sets/neon-bar/plates/counter.png', 'plate\n');

    const v2 = await runtimeFixture('9.10.0', {
      'skills/a.md': 'v2\n',
      'library/sets/neon-bar/set.yaml': 'version: 1\nid: upstream\n',
    });
    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });

    expect(actions(result.changes)).toEqual({ 'skills/a.md': 'updated' });
    expect(await read(target, 'library/sets/neon-bar/set.yaml')).toBe(entry);
    expect(await read(target, 'library/sets/neon-bar/bar.png')).toBe('reference\n');
    expect(await read(target, 'library/sets/neon-bar/plates/counter.png')).toBe('plate\n');
    expect(existsSync(join(target, 'library/sets/neon-bar/set.yaml.coreslopper-new'))).toBe(false);
    expect((await readdir(join(target, 'library/sets/neon-bar'))).sort()).toEqual(['bar.png', 'plates', 'set.yaml']);
  });

  it('writes nothing in a dry run', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n' });
    const target = await workspaceFrom(v1);
    const markerBefore = await read(target, 'coreslopper.workspace.json');
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v2\n' });

    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, dryRun: true });

    expect(actions(result.changes)).toEqual({ 'skills/a.md': 'updated' });
    expect(await read(target, 'skills/a.md')).toBe('v1\n');
    expect(await read(target, 'coreslopper.workspace.json')).toBe(markerBefore);
  });

  it('names the workspace’s own edits, also in a dry run', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n', 'skills/b.md': 'v1\n', 'skills/c.md': 'v1\n' });
    const target = await workspaceFrom(v1);
    await writeFile(join(target, 'skills/b.md'), 'mine\n');
    await writeFile(join(target, 'skills/a.md'), 'mine\n');
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v1\n', 'skills/b.md': 'v1\n', 'skills/c.md': 'v2\n' });

    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, dryRun: true });

    expect([...result.keptLocal].sort()).toEqual(['skills/a.md', 'skills/b.md']);
  });

  it('says when the board container’s files changed and the image needs a build', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'docker/Dockerfile': 'FROM node:22\n', 'skills/a.md': 'v1\n' });
    const target = await workspaceFrom(v1);
    const unchanged = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.10.0', { 'docker/Dockerfile': 'FROM node:22\n', 'skills/a.md': 'v2\n' }), install: false });
    expect(unchanged.warnings.join('\n')).not.toContain('docker compose build');

    const v3 = await runtimeFixture('9.11.0', { 'docker/Dockerfile': 'FROM node:24\n', 'skills/a.md': 'v2\n' });
    const result = await updateWorkspace({ targetDir: target, runtimeDir: v3, install: false });
    expect(result.warnings.join('\n')).toContain('docker compose build');
  });

  it('treats differences as conflicts without a baseline and overwrites them with --force', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n' });
    const target = await workspaceFrom(v1);
    const marker = JSON.parse(await read(target, 'coreslopper.workspace.json')) as Record<string, unknown>;
    delete marker.files;
    await writeFile(join(target, 'coreslopper.workspace.json'), JSON.stringify(marker));
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v2\n' });

    const cautious = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, dryRun: true });
    expect(cautious.hadBaseline).toBe(false);
    expect(actions(cautious.changes)['skills/a.md']).toBe('conflict');

    const forced = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, force: true });
    expect(actions(forced.changes)['skills/a.md']).toBe('overwritten');
    expect(await read(target, 'skills/a.md')).toBe('v2\n');
  });

  it('refuses a downgrade without --force', async () => {
    const v2 = await runtimeFixture('9.10.0', {});
    const target = await workspaceFrom(v2);
    const marker = JSON.parse(await read(target, 'coreslopper.workspace.json')) as Record<string, unknown>;
    marker.runtimeVersion = '9.10.0';
    await writeFile(join(target, 'coreslopper.workspace.json'), JSON.stringify(marker));
    const v1 = await runtimeFixture('9.9.0', {});

    await expect(updateWorkspace({ targetDir: target, runtimeDir: v1, install: false })).rejects.toThrow(
      /newer than 9\.9\.0/,
    );
  });

  it('refuses a directory that is not a workspace', async () => {
    const runtime = await runtimeFixture('9.9.0', {});
    const target = await temporaryDir('coreslopper-plain-');
    await expect(updateWorkspace({ targetDir: target, runtimeDir: runtime, install: false })).rejects.toThrow(
      /No coreslopper workspace/,
    );
  });

  it('compares versions numerically', () => {
    expect(compareVersions('0.10.0', '0.9.1')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.0.0-stage', '0.1.0')).toBe(-1);
  });
});

describe('update and the workspace’s local/ folder (ADR 0065)', () => {
  const baselineOf = async (root: string) =>
    (JSON.parse(await read(root, 'coreslopper.workspace.json')) as { files: Record<string, string> }).files;
  const belowLocal = (paths: string[]) => paths.filter((path) => path.startsWith('local/'));

  it('ST-113: A workspace with a local motion kit updates without a conflict', async () => {
    const renderer = 'packages/remotion/src/components/ShotRenderer.tsx';
    const timing = 'packages/core/src/timing.ts';
    const target = await workspaceFrom(await runtimeFixture('9.9.0', { [renderer]: 'v1\n', [timing]: 'v1\n' }));
    const kit = {
      'local/motion/manifest.ts': 'export default { PulseCard: {} };\n',
      'local/motion/index.ts': "export { default as manifest } from './manifest';\n",
      'local/motion/PulseCard.tsx': 'export const PulseCard = () => null;\n',
    };
    for (const [path, content] of Object.entries(kit)) await put(target, path, content);
    await put(target, 'projects/mine/storyboard.yaml', 'shots:\n  - id: shot-001\n    motion: { component: PulseCard }\n');
    const v2 = await runtimeFixture('9.10.0', { [renderer]: 'v2\n', [timing]: 'v2\n' });
    const printed: string[] = [];
    const capture = (line: unknown) => void printed.push(String(line));
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);

    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });
    printUpdateSummary(result);

    expect(actions(result.changes)).toEqual({ [renderer]: 'updated', [timing]: 'updated' });
    expect((await readdir(target, { recursive: true })).filter((path) => path.endsWith('.coreslopper-new'))).toEqual([]);
    expect((await readdir(join(target, 'local'), { recursive: true })).sort()).toEqual(
      ['motion', ...Object.keys(kit).map((path) => path.slice('local/'.length))].sort(),
    );
    for (const [path, content] of Object.entries(kit)) expect(await readFile(join(target, path))).toEqual(Buffer.from(content));
    expect(printed.join('\n')).toContain(renderer);
    expect(printed.join('\n')).not.toContain('local/');
  });

  it('ST-113: A runtime file below local/ is never installed', async () => {
    const target = await workspaceFrom(await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n' }));
    await put(target, 'local/motion/manifest.ts', 'mine\n');
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v2\n', 'local/motion/manifest.ts': 'upstream\n' });

    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, force: true });

    expect(await read(target, 'local/motion/manifest.ts')).toBe('mine\n');
    expect(belowLocal(Object.keys(await baselineOf(target)))).toEqual([]);
    expect(actions(result.changes)).toEqual({ 'skills/a.md': 'updated' });
  });

  it('neither adds, removes nor reports a file below local/ that a runtime carried, also in a dry run', async () => {
    // init records what its runtime holds, so this baseline has entries below local/.
    const carried = { 'local/motion/dropped.ts': 'v1\n', 'local/motion/edited.ts': 'v1\n', 'local/motion/deleted.ts': 'v1\n' };
    const target = await workspaceFrom(await runtimeFixture('9.9.0', carried));
    await put(target, 'local/motion/edited.ts', 'mine\n');
    await rm(join(target, 'local/motion/deleted.ts'));
    const v2 = await runtimeFixture('9.10.0', {
      'local/motion/edited.ts': 'v2\n',
      'local/motion/deleted.ts': 'v2\n',
      'local/motion/new.ts': 'v2\n',
    });

    for (const dryRun of [true, false]) {
      const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, dryRun });

      expect(actions(result.changes)).toEqual({});
      expect(result.keptLocal).toEqual([]);
      expect((await readdir(join(target, 'local/motion'))).sort()).toEqual(['dropped.ts', 'edited.ts']);
      expect(await read(target, 'local/motion/dropped.ts')).toBe('v1\n');
      expect(await read(target, 'local/motion/edited.ts')).toBe('mine\n');
    }
    expect(belowLocal(Object.keys(await baselineOf(target)))).toEqual([]);
  });
});

describe('update and the workspace’s learnings/ folder (ST-140)', () => {
  it('ST-140: update leaves learnings/shorts.md alone, also when a runtime carried one', async () => {
    const target = await workspaceFrom(await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n', 'learnings/shorts.md': 'old\n' }));
    await put(target, 'learnings/shorts.md', '# Short learnings\n\nGenerated here.\n');
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v2\n', 'learnings/shorts.md': 'upstream\n', 'learnings/new.md': 'upstream\n' });

    for (const dryRun of [true, false]) {
      const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false, dryRun, force: true });
      expect(actions(result.changes)).toEqual({ 'skills/a.md': 'updated' });
      expect(result.keptLocal).toEqual([]);
    }
    expect(await read(target, 'learnings/shorts.md')).toBe('# Short learnings\n\nGenerated here.\n');
    expect(existsSync(join(target, 'learnings', 'new.md'))).toBe(false);
    const files = (JSON.parse(await read(target, 'coreslopper.workspace.json')) as { files: Record<string, string> }).files;
    expect(Object.keys(files).filter((path) => path.startsWith('learnings/'))).toEqual([]);
  });

  it('ST-140: a workspace without a learnings/ folder gets none from update', async () => {
    const target = await workspaceFrom(await runtimeFixture('9.9.0', { 'skills/a.md': 'v1\n' }));
    const v2 = await runtimeFixture('9.10.0', { 'skills/a.md': 'v2\n', 'learnings/shorts.md': 'upstream\n' });
    await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });
    expect(existsSync(join(target, 'learnings'))).toBe(false);
  });
});

describe('update with the old series layout', () => {
  it('adds no projects/<slug>/ copy of a canon that still lives in series/<slug>/, and says to migrate', async () => {
    const v1 = await runtimeFixture('9.9.0', { 'series/night/series.yaml': 'slug: night\n' });
    const target = await workspaceFrom(v1);
    const v2 = await runtimeFixture('9.9.1', { 'projects/night/series.yaml': 'slug: night\n', 'projects/other/README.md': 'new\n' });
    const result = await updateWorkspace({ targetDir: target, runtimeDir: v2, install: false });
    expect(existsSync(join(target, 'projects', 'night'))).toBe(false);
    expect(existsSync(join(target, 'projects', 'other', 'README.md'))).toBe(true);
    expect(await read(target, 'series/night/series.yaml')).toBe('slug: night\n');
    expect(result.warnings.join('\n')).toMatch(/migrate-layout/);
  });
});

describe('update with scripts from before the spoken-text rename', () => {
  const legacy = {
    'projects/prank/project.yaml': 'version: 1\nslug: prank\nkind: meme\nsubtitles: de # burned in\n',
    'projects/prank/script.yaml': 'version: 1\nscenes:\n  - lines:\n      - id: l1   # the joke\n        text_de: Hallo.\n',
  };

  it('renames text_de to text and subtitles: de to spoken in every project (ADR 0064)', async () => {
    const target = await workspaceFrom(await runtimeFixture('9.9.0', legacy));
    const result = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', legacy), install: false });

    expect(await read(target, 'projects/prank/script.yaml')).toBe('version: 1\nscenes:\n  - lines:\n      - id: l1   # the joke\n        text: Hallo.\n');
    expect(await read(target, 'projects/prank/project.yaml')).toContain('subtitles: spoken # burned in\n');
    expect(result.migrated).toEqual([
      'projects/prank/project.yaml: renamed subtitles: de → spoken',
      'projects/prank/script.yaml: renamed text_de → text (1 line)',
    ]);
    const again = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', legacy), install: false });
    expect(again.migrated).toEqual([]);
  });

  it('warns about a file it cannot rename safely and writes nothing to it', async () => {
    const odd = { 'projects/odd/project.yaml': 'version: 1\nslug: odd\n"subtitles": de\n' };
    const target = await workspaceFrom(await runtimeFixture('9.9.0', odd));
    const result = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', odd), install: false });

    expect(result.migrated).toEqual([]);
    expect(result.warnings).toContain(
      'projects/odd/project.yaml was left as it is (a subtitles: de the migration cannot rewrite as spoken); rename text_de to text and subtitles: de to spoken by hand, then run `npm run cli -- migrate-spoken-text` again.',
    );
    expect(await read(target, 'projects/odd/project.yaml')).toBe(odd['projects/odd/project.yaml']);
  });

  it('lists a legacy demo script upstream ships renamed once, as a rename, in a dry run as in the real run', async () => {
    // Under projects/ update only adds missing files: upstream's renamed script never replaces the workspace's,
    // so the migration renames it in place, and the dry run says exactly that.
    const v1 = { 'projects/demo/script.yaml': 'version: 1\nscenes:\n  - lines:\n      - id: l1\n        text_de: Hallo.\n' };
    const target = await workspaceFrom(await runtimeFixture('9.9.0', v1));
    const v2 = { 'projects/demo/script.yaml': v1['projects/demo/script.yaml'].replace('text_de', 'text') };

    const plan = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', v2), install: false, dryRun: true });
    expect(actions(plan.changes)).toEqual({});
    expect(plan.migrated).toEqual(['projects/demo/script.yaml: would rename text_de → text (1 line)']);
    expect(await read(target, 'projects/demo/script.yaml')).toBe(v1['projects/demo/script.yaml']);

    const run = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', v2), install: false });
    expect(actions(run.changes)).toEqual({});
    expect(run.migrated).toEqual(['projects/demo/script.yaml: renamed text_de → text (1 line)']);
    expect(await read(target, 'projects/demo/script.yaml')).toBe(v2['projects/demo/script.yaml']);
  });

  it('only reports the rename in a dry run', async () => {
    const target = await workspaceFrom(await runtimeFixture('9.9.0', legacy));
    const result = await updateWorkspace({ targetDir: target, runtimeDir: await runtimeFixture('9.9.1', legacy), install: false, dryRun: true });

    expect(result.migrated).toHaveLength(2);
    expect(await read(target, 'projects/prank/script.yaml')).toBe(legacy['projects/prank/script.yaml']);
  });
});
