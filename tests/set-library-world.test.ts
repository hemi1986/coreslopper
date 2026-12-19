// ST-271: a set import brings the set world into the library (CMD-ImportSets, AGG-LibrarySet, ADR 0052).
import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { parse, stringify } from 'yaml';
import { z } from 'zod';
import { LibrarySetSchema } from '../packages/core/src/index.ts';
import { importSets, setEntryDir } from '../packages/cli/src/set-library.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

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

describe('the library set schema', () => {
  it('the committed JSON schema is the generated one', async () => {
    const committed = JSON.parse(await readFile(join(process.cwd(), 'schema/library-set.schema.json'), 'utf8'));
    expect(committed).toEqual(JSON.parse(JSON.stringify(z.toJSONSchema(LibrarySetSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }))));
  });
});
