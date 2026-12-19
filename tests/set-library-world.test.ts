// ST-271: a set import brings the set world into the library (CMD-ImportSets, AGG-LibrarySet, ADR 0052).
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { LibrarySetSchema, ValidationError } from '../packages/core/src/index.ts';
import { createSeriesCanon } from '../packages/cli/src/board-wizard.ts';
import { createProject } from '../packages/cli/src/new-project.ts';
import { addLibrarySet, addLibrarySetFile, importSets, setEntryDir, useSet } from '../packages/cli/src/set-library.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-set-world-library-'));
  temporary.push(dir);
  return dir;
}

async function put(dir: string, files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
}

/** A production in the workspace with a set bible and its files, as `set import <production>` finds it. */
async function production(ws: string, slug: string, sets: unknown[], files: Record<string, string>): Promise<string> {
  const dir = join(ws, 'projects', slug);
  await mkdir(dir, { recursive: true });
  await put(dir, files);
  await writeFile(join(dir, 'sets.yaml'), stringify({ version: 1, sets }));
  return dir;
}

const venue = 'version: 1\nlibraries: [dock]\n';
const prefabs = 'version: 1\nprefabs:\n  crate: {}\n';
const doorView = { target: 'door', yaw: 20 };

/** The set "hangar" of a production with a set world and one rendered plate. */
const hangar = (extra: Record<string, unknown> = {}) => ({
  id: 'hangar',
  name: 'Hangar',
  description: 'A hangar with a door.',
  prompt: 'hangar, door',
  world: 'sets/hangar/world/venue.yaml',
  plates: [{ id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png', view: doorView }],
  ...extra,
});

/** The files of that set: its plate, its venue file with a prefab library beside it, and Meridian's cache. */
const hangarFiles = (changed: Record<string, string> = {}): Record<string, string> => ({
  'sets/hangar/plates/door-wide.png': 'door-wide',
  'sets/hangar/world/venue.yaml': venue,
  'sets/hangar/world/studio/prefabs/dock.yaml': prefabs,
  'sets/hangar/world/.meridian/light/cache.bin': 'cache',
  ...changed,
});

/** A workspace the CLI and the project commands run in. */
async function cliWorkspace(): Promise<string> {
  const ws = await workspace();
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  await writeFile(join(ws, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  return ws;
}

/** Every file below a folder, as sorted `/` paths. */
async function filesBelow(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .sort();
}

const entryYaml = async (ws: string, id: string) => parse(await readFile(join(setEntryDir(ws, id), 'set.yaml'), 'utf8'));

describe('taking set worlds into the library', () => {
  it('ST-271: An imported set brings its set world', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar()], hangarFiles());

    const [result] = await importSets(ws, dir);

    expect(result).toMatchObject({ set: 'hangar', id: 'hangar', created: true, missing: [] });
    expect(result!.added).toEqual(expect.arrayContaining(['world/studio/prefabs/dock.yaml', 'world/venue.yaml']));
    const entryDir = setEntryDir(ws, 'hangar');
    expect(await filesBelow(entryDir)).toEqual(['door-wide.png', 'set.yaml', 'world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(await readFile(join(entryDir, 'world', 'venue.yaml'), 'utf8')).toBe(venue);
    expect(await readFile(join(entryDir, 'world', 'studio', 'prefabs', 'dock.yaml'), 'utf8')).toBe(prefabs);
    const written = await entryYaml(ws, 'hangar');
    expect(written.world).toBe('world/venue.yaml');
    expect(written.world_files).toEqual(['world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(await validateChangedFile(join(entryDir, 'set.yaml'))).toBe('library set');
  });

  it('ST-271: A library set with a set world keeps its own', async () => {
    const ws = await workspace();
    await importSets(ws, await production(ws, 'neon-rain', [hangar()], hangarFiles()));
    const entryDir = setEntryDir(ws, 'hangar');
    const canon = await production(
      ws,
      'harbor',
      [hangar({ library: 'hangar' })],
      hangarFiles({ 'sets/hangar/world/venue.yaml': 'version: 1\nseed: 7\n', 'sets/hangar/world/studio/prefabs/crane.yaml': 'version: 1\n' }),
    );
    await writeFile(join(canon, 'series.yaml'), 'version: 1\n');

    const [result] = await importSets(ws, canon, { now: new Date('2026-12-19T10:00:00Z') });

    expect(result).toMatchObject({ set: 'hangar', id: 'hangar', created: false, added: [] });
    expect(await filesBelow(entryDir)).toEqual(['door-wide.png', 'set.yaml', 'world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(await readFile(join(entryDir, 'world', 'venue.yaml'), 'utf8')).toBe(venue);
    const written = await entryYaml(ws, 'hangar');
    expect(written.world).toBe('world/venue.yaml');
    expect(written.world_files).toEqual(['world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(written.history).toEqual([{ at: '2026-12-19T10:00:00.000Z', from: 'projects/harbor', added: [], world: 'kept' }]);
  });

  it('ST-271: A plate keeps its plate view', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar()], hangarFiles());

    await importSets(ws, dir);

    expect((await entryYaml(ws, 'hangar')).plates).toEqual([{ id: 'door-wide', angle: 'door, wide', file: 'door-wide.png', view: doorView }]);
  });
});

/** A workspace whose library set "hangar" came from the music video "neon-rain", and a music video "harbor" without it. */
async function libraryAndTarget(files: Record<string, string> = hangarFiles()): Promise<{ ws: string; entryDir: string; target: string }> {
  const ws = await cliWorkspace();
  await importSets(ws, await production(ws, 'neon-rain', [hangar()], files));
  const target = await createProject({ root: ws, slug: 'harbor', budget: 40 });
  return { ws, entryDir: setEntryDir(ws, 'hangar'), target };
}

const bibleSet = async (dir: string) => parse(await readFile(join(dir, 'sets.yaml'), 'utf8')).sets[0];

describe('using a library set with a set world', () => {
  it("ST-272: A library set's world is copied into the production", async () => {
    const { ws, target } = await libraryAndTarget();

    const used = await useSet(ws, target, 'hangar');

    expect(await readFile(join(target, 'sets', 'hangar', 'world', 'venue.yaml'), 'utf8')).toBe(venue);
    expect(await readFile(join(target, 'sets', 'hangar', 'world', 'studio', 'prefabs', 'dock.yaml'), 'utf8')).toBe(prefabs);
    expect(await filesBelow(join(target, 'sets', 'hangar'))).toEqual(['plates/door-wide.png', 'world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(used.files).toEqual(['sets/hangar/plates/door-wide.png', 'sets/hangar/world/studio/prefabs/dock.yaml', 'sets/hangar/world/venue.yaml']);
    const set = await bibleSet(target);
    expect(set.world).toBe('sets/hangar/world/venue.yaml');
    expect(set.plates).toEqual([{ id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png', view: doorView }]);
    expect(await validateChangedFile(join(target, 'sets.yaml'))).toBe('sets');
  });

  it('ST-272: A set that already names a set world keeps its own', async () => {
    const { ws, entryDir, target } = await libraryAndTarget();
    await useSet(ws, target, 'hangar');
    const world = join(target, 'sets', 'hangar', 'world');
    await writeFile(join(world, 'venue.yaml'), 'version: 1\nseed: 7\n');
    await rm(join(world, 'studio'), { recursive: true });
    // The library set has a file the copy never had.
    await put(entryDir, { 'world/crane.yaml': 'version: 1\n' });
    const entry = await entryYaml(ws, 'hangar');
    await writeFile(join(entryDir, 'set.yaml'), stringify({ ...entry, world_files: [...entry.world_files, 'world/crane.yaml'] }));
    const bible = await readFile(join(target, 'sets.yaml'), 'utf8');

    const again = await useSet(ws, target, 'hangar');

    expect(again).toMatchObject({ set: 'hangar', updated: true, files: [], plates: [] });
    expect(await filesBelow(world)).toEqual(['venue.yaml']);
    expect(await readFile(join(world, 'venue.yaml'), 'utf8')).toBe('version: 1\nseed: 7\n');
    expect(await readFile(join(target, 'sets.yaml'), 'utf8')).toBe(bible);
  });

  it("ST-272: The plan lists the world's files", async () => {
    const { ws, target } = await libraryAndTarget(hangarFiles({ 'sets/hangar/world/references/door.jpg': 'door' }));
    const before = await filesBelow(target);

    const result = spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), 'set', 'use', 'projects/harbor', 'hangar', '--plan'], { cwd: ws, encoding: 'utf8' });

    expect(result.status, result.stderr).toBe(0);
    const lines = result.stdout.split('\n').map((line) => line.trim());
    expect(lines.filter((line) => line.startsWith('sets/hangar/world/'))).toEqual([
      'sets/hangar/world/references/door.jpg',
      'sets/hangar/world/studio/prefabs/dock.yaml',
      'sets/hangar/world/venue.yaml',
    ]);
    expect(lines).toContain('sets/hangar/plates/door-wide.png');
    expect(await filesBelow(target)).toEqual(before);
    expect(existsSync(join(target, 'sets', 'hangar'))).toBe(false);
  });
});

describe('set worlds at the edges of a use', () => {
  const nothingUsed = (target: string) => {
    expect(existsSync(join(target, 'sets', 'hangar'))).toBe(false);
    expect(existsSync(join(target, 'sets.yaml'))).toBe(false);
  };

  it('refuses an entry whose set world files are not there, as after a fresh checkout', async () => {
    const { ws, entryDir, target } = await libraryAndTarget();
    await rm(join(entryDir, 'world'), { recursive: true });

    await expect(useSet(ws, target, 'hangar')).rejects.toThrow(/library files of hangar are missing: world\/studio\/prefabs\/dock\.yaml, world\/venue\.yaml/);

    nothingUsed(target);
  });

  it.each([
    ['a file of the set world', 'world/venue.yaml'],
    ['a folder of the set world', 'world/studio'],
  ])('refuses a link in the library set as %s and copies nothing from it', async (_what, path) => {
    const { ws, entryDir, target } = await libraryAndTarget();
    const secret = join(ws, 'secret');
    await put(secret, { 'venue.yaml': 'token: 123', 'studio/prefabs/dock.yaml': 'token: 123' });
    await rm(join(entryDir, path), { recursive: true });
    await symlink(join(secret, path.slice('world/'.length)), join(entryDir, path));

    const refused = await useSet(ws, target, 'hangar').catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/holds a link or non-file at "world\//);
    nothingUsed(target);
  });

  it('refuses to overwrite a set world file of the target that the set does not name', async () => {
    const { ws, target } = await libraryAndTarget();
    await put(target, { 'sets/hangar/world/venue.yaml': 'by hand' });

    const refused = await useSet(ws, target, 'hangar').catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/holds another sets\/hangar\/world\/venue\.yaml/);
    expect(await filesBelow(join(target, 'sets', 'hangar'))).toEqual(['world/venue.yaml']);
    expect(await readFile(join(target, 'sets', 'hangar', 'world', 'venue.yaml'), 'utf8')).toBe('by hand');
    expect(existsSync(join(target, 'sets.yaml'))).toBe(false);
  });

  it('writes nothing through a world folder of the target that is a link', async () => {
    const { ws, target } = await libraryAndTarget();
    const elsewhere = join(ws, 'elsewhere');
    await mkdir(elsewhere);
    await mkdir(join(target, 'sets', 'hangar'), { recursive: true });
    await symlink(elsewhere, join(target, 'sets', 'hangar', 'world'));

    await expect(useSet(ws, target, 'hangar')).rejects.toThrow(ValidationError);

    expect(await readdir(elsewhere)).toEqual([]);
    expect(existsSync(join(target, 'sets.yaml'))).toBe(false);
  });

  it('takes a set world that already lies in the target with the same content', async () => {
    const { ws, target } = await libraryAndTarget();
    await put(target, { 'sets/hangar/world/venue.yaml': venue });

    const used = await useSet(ws, target, 'hangar');

    expect(used.files).toEqual(['sets/hangar/plates/door-wide.png', 'sets/hangar/world/studio/prefabs/dock.yaml']);
    expect((await bibleSet(target)).world).toBe('sets/hangar/world/venue.yaml');
  });

  it.skipIf(process.getuid?.() === 0)('leaves no part of the set behind when a set world file cannot be copied', async () => {
    const { ws, entryDir, target } = await libraryAndTarget();
    await chmod(join(entryDir, 'world', 'venue.yaml'), 0o000);

    await expect(useSet(ws, target, 'hangar')).rejects.toThrow(/EACCES|permission/i);

    nothingUsed(target);
  });

  /** A target that took "hangar" while the entry had no set world yet; the entry has its world again afterwards. */
  async function takenBeforeTheWorld() {
    const made = await libraryAndTarget();
    const file = join(made.entryDir, 'set.yaml');
    const entry = await entryYaml(made.ws, 'hangar');
    const { world, world_files, ...without } = entry;
    await writeFile(file, stringify(without));
    await useSet(made.ws, made.target, 'hangar');
    await writeFile(file, stringify(entry));
    return { ...made, world: world as string, worldFiles: world_files as string[] };
  }

  const plateWithoutView = { id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png' };

  const setUseCli = (ws: string, ...options: string[]) =>
    spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), 'set', 'use', 'projects/harbor', 'hangar', ...options], { cwd: ws, encoding: 'utf8' });

  it('gives a set taken before the entry had a set world that world and the plate views on the next use', async () => {
    const { ws, target, world, worldFiles } = await takenBeforeTheWorld();

    const again = await useSet(ws, target, 'hangar');

    expect(again).toMatchObject({ updated: true, changed: true, world: true, plates: [], files: worldFiles.map((path) => `sets/hangar/${path}`) });
    const set = await bibleSet(target);
    expect(set.world).toBe(`sets/hangar/${world}`);
    expect(set.plates).toEqual([{ ...plateWithoutView, view: doorView }]);
    expect(await validateChangedFile(join(target, 'sets.yaml'))).toBe('sets');
  });

  it('gives no plate view to a plate whose image in the target is another one', async () => {
    const { ws, target } = await takenBeforeTheWorld();
    await writeFile(join(target, 'sets', 'hangar', 'plates', 'door-wide.png'), 'painted over');

    await useSet(ws, target, 'hangar');

    expect((await bibleSet(target)).plates).toEqual([plateWithoutView]);
  });

  it('leaves the plates of a set that already names a set world without the views they lack', async () => {
    const { ws, target } = await libraryAndTarget();
    await useSet(ws, target, 'hangar');
    const bible = parse(await readFile(join(target, 'sets.yaml'), 'utf8'));
    delete bible.sets[0].plates[0].view;
    await writeFile(join(target, 'sets.yaml'), stringify(bible));

    const again = await useSet(ws, target, 'hangar');

    expect(again).toMatchObject({ changed: false, world: false });
    expect((await bibleSet(target)).plates).toEqual([plateWithoutView]);
  });

  it('says that the set world is written when a use changes only sets.yaml', async () => {
    const { ws, target } = await takenBeforeTheWorld();
    await put(target, { 'sets/hangar/world/venue.yaml': venue, 'sets/hangar/world/studio/prefabs/dock.yaml': prefabs });

    const planned = setUseCli(ws, '--plan');
    const used = setUseCli(ws);
    const again = setUseCli(ws);

    expect(planned.stdout).toContain('0 files to copy, 0 plates to add. sets.yaml would name its set world. Nothing is written.');
    expect(used.stdout).toContain('hangar updated in harbor: 0 files, 0 plates; sets.yaml now names its set world');
    expect(again.stdout).toContain('hangar is already in harbor');
  });

  it('names the cause when the library id cannot hold a set world, and writes nothing', async () => {
    const { ws, target } = await libraryAndTarget();
    await addLibrarySet(ws, { name: '7th Hangar', description: 'a hangar', prompt: 'hangar' });
    await importSets(ws, join(ws, 'projects', 'neon-rain'), { set: 'hangar', into: '7th-hangar' });

    await expect(useSet(ws, target, '7th-hangar')).rejects.toThrow(/the library id "7th-hangar" cannot hold a set world/);

    expect(existsSync(join(target, 'sets', '7th-hangar'))).toBe(false);
    expect(existsSync(join(target, 'sets.yaml'))).toBe(false);
  });

  it('gives an imported set with a set world a new library id that can hold it', async () => {
    const { ws, target } = await libraryAndTarget();
    await addLibrarySet(ws, { name: 'Dock', description: 'a dock', prompt: 'dock' });
    const slug = 'a-music-video-with-a-very-long-name-about-a-harbor-at-night';
    const dock = {
      ...hangar({ id: 'dock', world: 'sets/dock/world/venue.yaml', plates: [] }),
    };
    const dir = await production(ws, slug, [dock], { 'sets/dock/world/venue.yaml': venue });

    const [result] = await importSets(ws, dir);

    expect(result!.id).toBe(`dock-${slug}`.slice(0, 48));
    await useSet(ws, target, result!.id!);
    expect((await bibleSet(target)).world).toBe(`sets/${result!.id}/world/venue.yaml`);
  });

  it('leaves the plate views of an entry without a set world in the library', async () => {
    const { ws, entryDir, target } = await libraryAndTarget();
    const { world: _world, world_files: _files, ...without } = await entryYaml(ws, 'hangar');
    await writeFile(join(entryDir, 'set.yaml'), stringify(without));

    await useSet(ws, target, 'hangar');

    const set = await bibleSet(target);
    expect(set).not.toHaveProperty('world');
    expect(set.plates).toEqual([{ id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png' }]);
  });
});

describe('set worlds at the edges of an import', () => {
  /** A library whose set "hangar" came from the music video "neon-rain", with its set world. */
  async function libraryWithWorld(): Promise<{ ws: string; entryDir: string }> {
    const ws = await workspace();
    await importSets(ws, await production(ws, 'neon-rain', [hangar()], hangarFiles()));
    return { ws, entryDir: setEntryDir(ws, 'hangar') };
  }

  it('gives an entry without a set world the imported one, and the history names its files', async () => {
    const ws = await workspace();
    await importSets(ws, await production(ws, 'neon-rain', [hangar({ world: undefined, plates: [{ id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png' }] })], hangarFiles()));

    const [result] = await importSets(ws, await production(ws, 'harbor', [hangar({ library: 'hangar' })], hangarFiles()), { now: new Date('2026-12-19T11:00:00Z') });

    expect(result!.added).toEqual(['plate:door-wide', 'world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    const written = await entryYaml(ws, 'hangar');
    expect(written.world).toBe('world/venue.yaml');
    expect(written.plates[0].view).toEqual(doorView);
    expect(written.history).toEqual([{ at: '2026-12-19T11:00:00.000Z', from: 'projects/harbor', added: result!.added }]);
  });

  it('refuses a library set that names a set world file which is not there', async () => {
    const { entryDir } = await libraryWithWorld();
    await rm(join(entryDir, 'world', 'studio', 'prefabs', 'dock.yaml'));

    await expect(validateChangedFile(join(entryDir, 'set.yaml'))).rejects.toThrow(/names files that are missing: world\/studio\/prefabs\/dock\.yaml/);
  });

  it('does not say the entry kept its set world when the imported venue file is missing', async () => {
    const { ws } = await libraryWithWorld();
    const canon = await production(ws, 'harbor', [hangar({ library: 'hangar' })], { 'sets/hangar/plates/door-wide.png': 'door-wide' });

    const [result] = await importSets(ws, canon, { now: new Date('2026-12-19T12:00:00Z') });

    expect(result!.missing).toEqual(['sets/hangar/world/venue.yaml']);
    expect((await entryYaml(ws, 'hangar')).history).toEqual([{ at: '2026-12-19T12:00:00.000Z', from: 'projects/harbor', added: [] }]);
  });

  it('takes in a set that brings only its set world, and finds its entry again', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar({ plates: [] })], hangarFiles());

    const [first] = await importSets(ws, dir);
    const [second] = await importSets(ws, dir);

    expect(first).toMatchObject({ id: 'hangar', created: true });
    expect(second).toMatchObject({ id: 'hangar', created: false, added: [] });
    expect(await readdir(join(ws, 'library', 'sets'))).toEqual(['hangar']);
  });

  it('reports a venue file that does not exist and takes the rest of the set', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar()], { 'sets/hangar/plates/door-wide.png': 'door-wide' });

    const [result] = await importSets(ws, dir);

    expect(result).toMatchObject({ created: true, missing: ['sets/hangar/world/venue.yaml'] });
    expect(await filesBelow(setEntryDir(ws, 'hangar'))).toEqual(['door-wide.png', 'set.yaml']);
    expect(await entryYaml(ws, 'hangar')).not.toHaveProperty('world');
  });

  it.each([
    ['a file of the set world', 'sets/hangar/world/studio/stolen.yaml'],
    ['the world folder', 'sets/hangar/world'],
  ])('refuses a link as %s and writes nothing', async (_what, link) => {
    const ws = await workspace();
    const secret = join(ws, 'secret');
    await put(secret, { 'venue.yaml': 'token: 123' });
    const dir = await production(ws, 'neon-rain', [hangar()], link === 'sets/hangar/world' ? { 'sets/hangar/plates/door-wide.png': 'door-wide' } : hangarFiles());
    await symlink(link === 'sets/hangar/world' ? secret : join(secret, 'venue.yaml'), join(dir, link));

    const refused = await importSets(ws, dir).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/set hangar: its set world holds a link/);
    expect(existsSync(join(ws, 'library', 'sets', 'hangar'))).toBe(false);
  });

  it.skipIf(process.platform === 'win32')('refuses a set world file whose name the entry cannot hold', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar()], hangarFiles({ 'sets/hangar/world/a\\b.yaml': 'odd' }));

    const refused = await importSets(ws, dir).catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/a name with a backslash or a control character/);
    expect(existsSync(join(ws, 'library', 'sets', 'hangar'))).toBe(false);
  });

  it('takes the set world again when the entry has lost its world folder', async () => {
    const { ws, entryDir } = await libraryWithWorld();
    await rm(join(entryDir, 'world'), { recursive: true });

    const [result] = await importSets(ws, join(ws, 'projects', 'neon-rain'));

    expect(result!.added).toEqual(['world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
    expect(await readFile(join(entryDir, 'world', 'venue.yaml'), 'utf8')).toBe(venue);
    expect((await entryYaml(ws, 'hangar')).history.at(-1)).not.toHaveProperty('world');
  });

  it('refuses a world folder in the entry that set.yaml does not name', async () => {
    const ws = await workspace();
    await importSets(ws, await production(ws, 'neon-rain', [hangar({ world: undefined, plates: [{ id: 'door-wide', angle: 'door, wide', ref: 'sets/hangar/plates/door-wide.png' }] })], hangarFiles()));
    const entryDir = setEntryDir(ws, 'hangar');
    await put(entryDir, { 'world/own.yaml': 'by hand' });

    await expect(importSets(ws, await production(ws, 'harbor', [hangar({ library: 'hangar' })], hangarFiles()))).rejects.toThrow(/world\/ its set\.yaml does not name/);

    expect(await filesBelow(entryDir)).toEqual(['door-wide.png', 'set.yaml', 'world/own.yaml']);
    expect(await entryYaml(ws, 'hangar')).not.toHaveProperty('world');
  });

  it.skipIf(process.getuid?.() === 0)('leaves no part of a set world behind when a file cannot be copied', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [hangar()], hangarFiles());
    await chmod(join(dir, 'sets/hangar/world/venue.yaml'), 0o000);

    await expect(importSets(ws, dir)).rejects.toThrow(/EACCES|permission/i);

    expect(await readdir(setEntryDir(ws, 'hangar'))).toEqual([]);
  });

  it('keeps set add-file and set use working on an entry with a set world', async () => {
    const ws = await cliWorkspace();
    await importSets(ws, await production(ws, 'neon-rain', [hangar()], hangarFiles()));
    const entryDir = setEntryDir(ws, 'hangar');
    await writeFile(join(ws, 'bay.png'), 'bay');

    await addLibrarySetFile(ws, 'hangar', join(ws, 'bay.png'), { role: 'ref' });
    await createSeriesCanon(ws, { slug: 'harbor', title: 'Harbor', budget: 50, format: '9x16', imageProvider: 'mock', videoProvider: 'mock', audioProvider: 'mock' } as never);
    const used = await useSet(ws, join(ws, 'projects', 'harbor'), 'hangar');

    expect(used.files).toEqual(['sets/hangar/bay.png', 'sets/hangar/plates/door-wide.png', 'sets/hangar/world/studio/prefabs/dock.yaml', 'sets/hangar/world/venue.yaml']);
    expect(await readFile(join(entryDir, 'world', 'venue.yaml'), 'utf8')).toBe(venue);
  });

  it('brings the set world in when style-character is done (POL-ImportFinishedSets)', async () => {
    const ws = await cliWorkspace();
    const dir = await createProject({ root: ws, slug: 'neon-rain', budget: 40 });
    await production(ws, 'neon-rain', [hangar()], hangarFiles());

    const result = spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), 'stage-done', dir, 'style-character'], { cwd: ws, encoding: 'utf8' });

    expect(result.status, result.stderr).toBe(0);
    expect(await filesBelow(setEntryDir(ws, 'hangar'))).toEqual(['door-wide.png', 'set.yaml', 'world/studio/prefabs/dock.yaml', 'world/venue.yaml']);
  });
});

describe('the library set schema', () => {
  it.each(['world/../venue.yaml', 'world/./dock.yaml', '../venue.yaml', '/etc/passwd', 'world\\venue.yaml', 'studio/venue.yaml'])('refuses %s as a set world file', (path) => {
    const entry = { version: 1, id: 'hangar', name: 'Hangar', description: 'a hangar', prompt: 'hangar', origin: 'manual', added: '2026-12-19', world: 'world/venue.yaml' };

    expect(LibrarySetSchema.safeParse({ ...entry, world_files: ['world/venue.yaml'] }).success).toBe(true);
    expect(LibrarySetSchema.safeParse({ ...entry, world_files: ['world/venue.yaml', path] }).success).toBe(false);
  });

  it('refuses a world that world_files does not list', () => {
    const entry = { version: 1, id: 'hangar', name: 'Hangar', description: 'a hangar', prompt: 'hangar', origin: 'manual', added: '2026-12-19' };

    expect(LibrarySetSchema.safeParse({ ...entry, world: 'world/venue.yaml' }).success).toBe(false);
    expect(LibrarySetSchema.safeParse({ ...entry, world_files: ['world/venue.yaml'] }).success).toBe(false);
    expect(LibrarySetSchema.safeParse(entry).success).toBe(true);
  });

  it('the committed JSON schema is the generated one', async () => {
    const committed = JSON.parse(await readFile(join(process.cwd(), 'schema/library-set.schema.json'), 'utf8'));
    expect(committed).toEqual(JSON.parse(JSON.stringify(z.toJSONSchema(LibrarySetSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }))));
  });
});
