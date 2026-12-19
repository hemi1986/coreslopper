import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { ValidationError, loadProject } from '@coreslopper/core';
import { addLibrarySet, addLibrarySetFile, importSets, listLibrarySets, loadLibrarySet, removeLibrarySet, removeLibrarySetFile, setEntryDir, setListLines, updateLibrarySet, useSet } from '../packages/cli/src/set-library.ts';
import { createProject } from '../packages/cli/src/new-project.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { createEpisode, createSeriesCanon } from '../packages/cli/src/board-wizard.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';

const root = process.cwd();
const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'coreslopper-set-library-'));
  temporary.push(dir);
  return dir;
}

const neonBar = {
  name: 'Neon Bar',
  description: 'a narrow bar in blue neon',
  prompt: 'narrow bar, blue neon, wet counter',
};

describe('adding a library set by hand', () => {
  it('ST-024: A set is added by hand', async () => {
    const ws = await workspace();
    const entry = await addLibrarySet(ws, neonBar, new Date('2026-11-23T10:00:00Z'));

    expect(entry).toMatchObject({ id: 'neon-bar', name: 'Neon Bar', description: 'a narrow bar in blue neon', prompt: 'narrow bar, blue neon, wet counter', origin: 'manual', refs: [], plates: [] });
    expect(await loadLibrarySet(ws, 'neon-bar')).toMatchObject({ id: 'neon-bar', name: 'Neon Bar', description: 'a narrow bar in blue neon', prompt: 'narrow bar, blue neon, wet counter', origin: 'manual', added: '2026-11-23T10:00:00.000Z', refs: [], plates: [], tags: [], history: [] });
    expect(await validateChangedFile(join(setEntryDir(ws, 'neon-bar'), 'set.yaml'))).toBe('library set');
  });

  it('ST-024: A taken id is refused', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, neonBar);
    await expect(addLibrarySet(ws, { name: 'Neon Bar', description: 'another bar', prompt: 'bar' })).rejects.toThrow(/already/);
    expect(await readdir(join(ws, 'library', 'sets'))).toEqual(['neon-bar']);
    expect((await loadLibrarySet(ws, 'neon-bar')).description).toBe('a narrow bar in blue neon');
  });

  it('refuses a folder with unnamed files, but reuses an empty one', async () => {
    const ws = await workspace();
    await mkdir(join(ws, 'library', 'sets', 'neon-bar'), { recursive: true });
    await expect(addLibrarySet(ws, neonBar)).resolves.toMatchObject({ id: 'neon-bar' });

    const other = await workspace();
    await mkdir(join(other, 'library', 'sets', 'neon-bar'), { recursive: true });
    await writeFile(join(other, 'library', 'sets', 'neon-bar', 'stray.png'), 'not named by set.yaml');
    await expect(addLibrarySet(other, neonBar)).rejects.toThrow(/holds files/);
  });

  it('ST-024: A set without a prompt is refused', async () => {
    const ws = await workspace();
    await expect(addLibrarySet(ws, { name: 'Neon Bar', description: 'a narrow bar in blue neon' })).rejects.toThrow(/prompt is required/);
    expect(existsSync(join(ws, 'library', 'sets', 'neon-bar'))).toBe(false);
  });
});

describe('updating a library set', () => {
  async function withBar(): Promise<string> {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'bar', description: 'a bar', prompt: 'narrow bar, blue neon' });
    return ws;
  }

  it('ST-029: The description is corrected', async () => {
    const ws = await withBar();

    const entry = await updateLibrarySet(ws, 'bar', { description: 'a narrow bar in blue neon' });

    expect(entry).toMatchObject({ id: 'bar', name: 'bar', description: 'a narrow bar in blue neon', prompt: 'narrow bar, blue neon' });
    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({ id: 'bar', description: 'a narrow bar in blue neon' });
    expect(await validateChangedFile(join(setEntryDir(ws, 'bar'), 'set.yaml'))).toBe('library set');
  });

  it('ST-029: An emptied prompt is refused', async () => {
    const ws = await withBar();

    await expect(updateLibrarySet(ws, 'bar', { prompt: '' })).rejects.toThrow(/prompt is required/);

    expect((await loadLibrarySet(ws, 'bar')).prompt).toBe('narrow bar, blue neon');
  });

  it('changes the name and the tags, and keeps the id', async () => {
    const ws = await withBar();

    const entry = await updateLibrarySet(ws, 'bar', { name: 'Neon Bar', tags: 'bar, night,neon' });

    expect(entry).toMatchObject({ id: 'bar', name: 'Neon Bar', tags: ['bar', 'night', 'neon'] });
    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({ id: 'bar', name: 'Neon Bar', description: 'a bar', prompt: 'narrow bar, blue neon', tags: ['bar', 'night', 'neon'] });
    expect(existsSync(join(ws, 'library', 'sets', 'neon-bar'))).toBe(false);
  });

  it('writes a new prompt', async () => {
    const ws = await withBar();

    const entry = await updateLibrarySet(ws, 'bar', { prompt: 'narrow bar, blue neon, wet counter' });

    expect(entry.prompt).toBe('narrow bar, blue neon, wet counter');
    expect((await loadLibrarySet(ws, 'bar')).prompt).toBe('narrow bar, blue neon, wet counter');
  });

  it('refuses an empty name or description', async () => {
    const ws = await withBar();

    await expect(updateLibrarySet(ws, 'bar', { name: '  ' })).rejects.toThrow(/name is required/);
    await expect(updateLibrarySet(ws, 'bar', { description: '' })).rejects.toThrow(/description is required/);

    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({ name: 'bar', description: 'a bar' });
  });

  it('keeps the files, plates and history', async () => {
    const ws = await withBar();
    const image = join(ws, 'counter.png');
    await writeFile(image, 'counter');
    await addLibrarySetFile(ws, 'bar', image, { role: 'ref' });
    await addLibrarySetFile(ws, 'bar', image, { role: 'plate', angle: 'counter, frontal' });
    const before = await loadLibrarySet(ws, 'bar');

    const entry = await updateLibrarySet(ws, 'bar', { description: 'a narrow bar in blue neon' });

    expect(entry.refs).toEqual(['counter.png']);
    expect(entry.plates).toEqual(before.plates);
    expect(entry.history).toEqual(before.history);
    expect(entry).toMatchObject({ id: 'bar', origin: 'manual', added: before.added });
    expect(existsSync(join(setEntryDir(ws, 'bar'), 'counter.png'))).toBe(true);
  });

  it('refuses a change that is not an object', async () => {
    const ws = await withBar();

    await expect(updateLibrarySet(ws, 'bar', null as never)).rejects.toThrow(/an update takes/);

    expect((await loadLibrarySet(ws, 'bar')).description).toBe('a bar');
  });
});

describe('adding a file to a library set', () => {
  async function withSet(): Promise<{ ws: string; dir: string; source: (name: string, content?: string) => Promise<string> }> {
    const ws = await workspace();
    await addLibrarySet(ws, neonBar);
    return {
      ws,
      dir: setEntryDir(ws, 'neon-bar'),
      async source(name, content = name) {
        const path = join(ws, name);
        await writeFile(path, content);
        return path;
      },
    };
  }

  it('ST-025: A plate is added with its angle', async () => {
    const { ws, dir, source } = await withSet();
    const image = await source('counter.png');

    await addLibrarySetFile(ws, 'neon-bar', image, { role: 'plate', angle: 'counter, frontal, waist height' });

    const entry = await loadLibrarySet(ws, 'neon-bar');
    expect(entry.plates).toEqual([{ id: 'counter-frontal-waist-height', angle: 'counter, frontal, waist height', file: 'counter.png' }]);
    expect(existsSync(join(dir, 'counter.png'))).toBe(true);
    expect(await validateChangedFile(join(dir, 'set.yaml'))).toBe('library set');
  });

  it('ST-025: A plate without an angle is refused', async () => {
    const { ws, dir, source } = await withSet();
    const image = await source('counter.png');

    await expect(addLibrarySetFile(ws, 'neon-bar', image, { role: 'plate' })).rejects.toThrow(/camera angle/);

    expect(await readdir(dir)).toEqual(['set.yaml']);
    expect((await loadLibrarySet(ws, 'neon-bar')).plates).toEqual([]);
  });

  it('ST-025: The same image twice is stored once', async () => {
    const { ws, dir, source } = await withSet();
    const original = await source('bar.jpg', 'the same bytes');
    const copy = await source('bar-copy.jpg', 'the same bytes');
    await addLibrarySetFile(ws, 'neon-bar', original, { role: 'ref' });

    await addLibrarySetFile(ws, 'neon-bar', copy, { role: 'ref' });

    expect((await loadLibrarySet(ws, 'neon-bar')).refs).toEqual(['bar.jpg']);
    expect((await readdir(dir)).sort()).toEqual(['bar.jpg', 'set.yaml']);
  });

  it('ST-025: A file of another type is refused', async () => {
    const { ws, dir, source } = await withSet();
    const animated = await source('bar.gif');

    await expect(addLibrarySetFile(ws, 'neon-bar', animated, { role: 'ref' })).rejects.toThrow(/\.png \.jpg \.jpeg \.webp/);

    expect((await loadLibrarySet(ws, 'neon-bar')).refs).toEqual([]);
    expect(await readdir(dir)).toEqual(['set.yaml']);
  });

  it('takes a plate id given with --plate', async () => {
    const { ws, source } = await withSet();
    const image = await source('counter.png');

    await addLibrarySetFile(ws, 'neon-bar', image, { role: 'plate', angle: 'counter, frontal', plate: 'wide-shot' });

    expect((await loadLibrarySet(ws, 'neon-bar')).plates).toMatchObject([{ id: 'wide-shot', angle: 'counter, frontal', file: 'counter.png' }]);
  });

  it('refuses a file over 512 MB', async () => {
    const { ws, dir } = await withSet();
    const huge = join(ws, 'huge.png');
    await writeFile(huge, '');
    await truncate(huge, 512 * 1024 * 1024 + 1);

    await expect(addLibrarySetFile(ws, 'neon-bar', huge, { role: 'ref' })).rejects.toThrow(/at most 512 MB/);

    expect(await readdir(dir)).toEqual(['set.yaml']);
  });

  it('stores a source name the entry schema accepts, not an unnamed file', async () => {
    const { ws, dir, source } = await withSet();
    const odd = await source('_bar.png');

    await addLibrarySetFile(ws, 'neon-bar', odd, { role: 'ref' });

    expect((await loadLibrarySet(ws, 'neon-bar')).refs).toEqual(['bar.png']);
    expect((await readdir(dir)).sort()).toEqual(['bar.png', 'set.yaml']);
    expect(await validateChangedFile(join(dir, 'set.yaml'))).toBe('library set');
    await expect(addLibrarySetFile(ws, 'neon-bar', odd, { role: 'ref' })).resolves.toMatchObject({ changed: false, added: [] });
  });

  it('refuses a source that is not a file', async () => {
    const { ws, dir } = await withSet();
    const folder = join(ws, 'bar.png');
    await mkdir(folder);

    await expect(addLibrarySetFile(ws, 'neon-bar', folder, { role: 'ref' })).rejects.toThrow(/not a file/);

    expect(await readdir(dir)).toEqual(['set.yaml']);
  });
});

describe('removing a file from a library set', () => {
  async function withPlates(): Promise<{ ws: string; dir: string }> {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'bar', description: 'a bar', prompt: 'narrow bar, blue neon' });
    for (const [id, angle] of [
      ['counter', 'counter, frontal'],
      ['door', 'door, from inside'],
    ] as const) {
      await writeFile(join(ws, `${id}.png`), `plate:${id}`);
      await addLibrarySetFile(ws, 'bar', join(ws, `${id}.png`), { role: 'plate', angle, plate: id });
    }
    return { ws, dir: setEntryDir(ws, 'bar') };
  }

  it('ST-030: A plate is removed with its file', async () => {
    const { ws, dir } = await withPlates();
    const door = (await loadLibrarySet(ws, 'bar')).plates.find((plate) => plate.id === 'door')!;

    const entry = await removeLibrarySetFile(ws, 'bar', door.file);

    expect(entry.plates).toEqual([{ id: 'counter', angle: 'counter, frontal', file: 'counter.png' }]);
    expect(entry.refs).toEqual([]);
    expect(existsSync(join(dir, door.file!))).toBe(false);
    expect((await readdir(dir)).sort()).toEqual(['counter.png', 'set.yaml']);
    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({ plates: [{ id: 'counter', angle: 'counter, frontal', file: 'counter.png' }] });
    expect(await validateChangedFile(join(dir, 'set.yaml'))).toBe('library set');
  });

  it('ST-030: A file the set does not name is refused', async () => {
    const { ws, dir } = await withPlates();
    const before = await readFile(join(dir, 'set.yaml'), 'utf8');

    await expect(removeLibrarySetFile(ws, 'bar', 'old.png')).rejects.toThrow(/"bar" has no file "old\.png"/);

    expect(await readFile(join(dir, 'set.yaml'), 'utf8')).toBe(before);
    expect((await readdir(dir)).sort()).toEqual(['counter.png', 'door.png', 'set.yaml']);
  });

  it('removes a reference and keeps the plates', async () => {
    const { ws, dir } = await withPlates();
    await writeFile(join(ws, 'start.png'), 'ref:start');
    await addLibrarySetFile(ws, 'bar', join(ws, 'start.png'), { role: 'ref' });

    const entry = await removeLibrarySetFile(ws, 'bar', 'start.png');

    expect(entry.refs).toEqual([]);
    expect(entry.plates.map((plate) => plate.id)).toEqual(['counter', 'door']);
    expect(existsSync(join(dir, 'start.png'))).toBe(false);
    expect(existsSync(join(dir, 'counter.png'))).toBe(true);
    expect(await validateChangedFile(join(dir, 'set.yaml'))).toBe('library set');
  });

  it('removes a file both a reference and a plate name', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'bar', description: 'a bar', prompt: 'narrow bar, blue neon' });
    const image = join(ws, 'counter.png');
    await writeFile(image, 'counter');
    await addLibrarySetFile(ws, 'bar', image, { role: 'ref' });
    await addLibrarySetFile(ws, 'bar', image, { role: 'plate', angle: 'counter, frontal', plate: 'counter' });

    const entry = await removeLibrarySetFile(ws, 'bar', 'counter.png');

    expect(entry.refs).toEqual([]);
    expect(entry.plates).toEqual([]);
    expect(await readdir(setEntryDir(ws, 'bar'))).toEqual(['set.yaml']);
  });

  it('removes both plates that name one stored image', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'bar', description: 'a bar', prompt: 'narrow bar, blue neon' });
    const image = join(ws, 'counter.png');
    await writeFile(image, 'counter');
    await addLibrarySetFile(ws, 'bar', image, { role: 'plate', angle: 'counter, frontal', plate: 'counter' });
    await addLibrarySetFile(ws, 'bar', image, { role: 'plate', angle: 'counter, wide', plate: 'wide' });
    expect((await loadLibrarySet(ws, 'bar')).plates.map((plate) => plate.file)).toEqual(['counter.png', 'counter.png']);

    const entry = await removeLibrarySetFile(ws, 'bar', 'counter.png');

    expect(entry.plates).toEqual([]);
    expect(await readdir(setEntryDir(ws, 'bar'))).toEqual(['set.yaml']);
  });

  it('repairs an entry whose named file is already gone', async () => {
    const { ws, dir } = await withPlates();
    await rm(join(dir, 'counter.png'));

    const entry = await removeLibrarySetFile(ws, 'bar', 'counter.png');

    expect(entry.plates.map((plate) => plate.id)).toEqual(['door']);
    expect(existsSync(join(dir, 'counter.png'))).toBe(false);
    expect(await validateChangedFile(join(dir, 'set.yaml'))).toBe('library set');
  });

  it('refuses a name that is not a plain file of the entry', async () => {
    const { ws, dir } = await withPlates();

    await expect(removeLibrarySetFile(ws, 'bar', 'set.yaml')).rejects.toThrow(/name a file of the entry/);
    await expect(removeLibrarySetFile(ws, 'bar', '../bar/counter.png')).rejects.toThrow(/name a file of the entry/);
    await expect(removeLibrarySetFile(ws, 'bar', '.incoming-1.png')).rejects.toThrow(/name a file of the entry/);

    expect((await readdir(dir)).sort()).toEqual(['counter.png', 'door.png', 'set.yaml']);
    expect((await loadLibrarySet(ws, 'bar')).plates).toHaveLength(2);
  });

  const guarded = process.getuid?.() === 0;
  it.skipIf(guarded)('keeps the entry and the file when the folder refuses the move', async () => {
    const { ws, dir } = await withPlates();
    const before = await readFile(join(dir, 'set.yaml'), 'utf8');
    await chmod(dir, 0o500);
    try {
      await expect(removeLibrarySetFile(ws, 'bar', 'counter.png')).rejects.toThrow(/EACCES|permission/i);
    } finally {
      await chmod(dir, 0o700);
    }

    expect(await readFile(join(dir, 'set.yaml'), 'utf8')).toBe(before);
    expect((await readdir(dir)).sort()).toEqual(['counter.png', 'door.png', 'set.yaml']);
  });
});

describe('deleting a library set', () => {
  it('ST-031: A used set is deleted and its copies stay', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = await production(
      ws,
      'neon-rain',
      [bar({ library: 'bar', plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/plates/counter.png': 'counter' },
    );
    const bible = await readFile(join(dir, 'sets.yaml'), 'utf8');

    const removed = await removeLibrarySet(ws, 'bar');

    expect(removed).toMatchObject({ id: 'bar', set: { id: 'bar', name: 'Bar' } });
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(false);
    expect(await readdir(join(ws, 'library', 'sets'))).toEqual([]);
    expect(await readFile(join(dir, 'sets.yaml'), 'utf8')).toBe(bible);
    expect(await readFile(join(dir, 'sets', 'bar', 'plates', 'counter.png'), 'utf8')).toBe('counter');
  });

  it('ST-031: An unknown set is refused', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'bar', description: 'a bar', prompt: 'narrow bar, blue neon' });

    const refused = await removeLibrarySet(ws, 'garage').catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(ValidationError);
    expect((refused as Error).message).toMatch(/no library set "garage"/);
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(true);
  });

  it('removes a folder whose set.yaml does not load', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    await writeFile(join(setEntryDir(ws, 'bar'), 'set.yaml'), 'version: 1\nid: bar\n');

    const removed = await removeLibrarySet(ws, 'bar');

    expect(removed.set).toBeUndefined();
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(false);
  });

  it('removes a folder that never held an entry', async () => {
    const ws = await workspace();
    const leftover = join(ws, 'library', 'sets', 'leftover');
    await mkdir(leftover, { recursive: true });
    await writeFile(join(leftover, 'stray.png'), 'not named by set.yaml');

    await removeLibrarySet(ws, 'leftover');

    expect(existsSync(leftover)).toBe(false);
  });

  it('refuses a plain file where the set folder should be', async () => {
    const ws = await workspace();
    const stray = join(ws, 'library', 'sets', 'garage');
    await mkdir(dirname(stray), { recursive: true });
    await writeFile(stray, 'not a folder');

    await expect(removeLibrarySet(ws, 'garage')).rejects.toThrow(/is not a folder/);

    expect(await readFile(stray, 'utf8')).toBe('not a folder');
  });

  const guarded = process.getuid?.() === 0;
  it.skipIf(guarded)('keeps the entry out of the library when its folder cannot be deleted', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = setEntryDir(ws, 'bar');
    const locked = join(dir, 'plates');
    await mkdir(locked);
    await writeFile(join(locked, 'keep.txt'), 'x');
    await chmod(locked, 0o500);
    const leftovers = async () => (await readdir(join(ws, 'library', 'sets'))).filter((name) => name.startsWith('.removing-'));
    try {
      await expect(removeLibrarySet(ws, 'bar')).rejects.toThrow(/could not be deleted.*delete it by hand/);
      // The entry is gone from the library; only a hidden leftover holds what could not be deleted.
      expect(existsSync(dir)).toBe(false);
      const [leftover] = await leftovers();
      expect(leftover).toBeDefined();
    } finally {
      for (const name of await leftovers()) await chmod(join(ws, 'library', 'sets', name, 'plates'), 0o700);
    }
  });

  it('refuses an id that is not a library set id', async () => {
    const ws = await workspace();
    await libraryBar(ws);

    for (const id of ['../bar', '/etc', 'Vine Bar']) {
      await expect(removeLibrarySet(ws, id)).rejects.toThrow(/not a library set id/);
    }
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(true);
  });
});

function runSetCli(ws: string, args: string[]) {
  return spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), 'set', ...args], { cwd: ws, encoding: 'utf8' });
}

describe('the set command', () => {
  it('set list prints every set with its files and where it is used', async () => {
    const ws = await cliWorkspace();
    await libraryBar(ws);

    const result = runSetCli(ws, ['list']);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('bar                  Bar');
    expect(result.stdout).toContain('0 refs · 1 plate: counter');
  });

  it('set remove <id> deletes the set from the library', async () => {
    const ws = await cliWorkspace();
    await libraryBar(ws);

    const result = runSetCli(ws, ['remove', 'bar']);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/bar removed from the library/);
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(false);
  });

  it('set remove <id> --file removes only that file', async () => {
    const ws = await cliWorkspace();
    await libraryBar(ws);

    const result = runSetCli(ws, ['remove', 'bar', '--file', 'counter.png']);

    expect(result.status, result.stderr).toBe(0);
    expect((await loadLibrarySet(ws, 'bar')).plates).toEqual([]);
    expect(existsSync(join(setEntryDir(ws, 'bar'), 'counter.png'))).toBe(false);
  });
});

const bar = (extra: Record<string, unknown> = {}) => ({
  id: 'bar',
  name: 'The bar',
  description: 'A narrow bar in blue neon.',
  prompt: 'narrow bar, blue neon, wet counter',
  ...extra,
});

/** A production in the workspace with a set bible and its files, as `set import <production>` finds it. */
async function production(ws: string, slug: string, sets: unknown[], files: Record<string, string>): Promise<string> {
  const dir = join(ws, 'projects', slug);
  await mkdir(dir, { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  await writeFile(join(dir, 'sets.yaml'), stringify({ version: 1, sets }));
  return dir;
}

/** The library holds "bar" with the plate "counter", its image the given bytes. */
async function libraryBar(ws: string, counter = 'counter'): Promise<void> {
  await addLibrarySet(ws, { name: 'Bar', description: 'A narrow bar in blue neon.', prompt: 'narrow bar, blue neon, wet counter' });
  const image = join(ws, 'counter.png');
  await writeFile(image, counter);
  await addLibrarySetFile(ws, 'bar', image, { role: 'plate', angle: 'counter, frontal', plate: 'counter' });
}

describe('taking sets into the library', () => {
  it('ST-026: The sets of a music video become library sets', async () => {
    const ws = await workspace();
    const dir = await production(
      ws,
      'neon-rain',
      [bar({ refs: ['sets/bar/start.png'], plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/start.png': 'start', 'sets/bar/plates/counter.png': 'counter' },
    );

    const results = await importSets(ws, dir, { now: new Date('2026-11-23T10:00:00Z') });

    expect(results).toEqual([{ set: 'bar', id: 'bar', created: true, added: ['start.png', 'counter.png', 'plate:counter'], missing: [] }]);
    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({
      id: 'bar',
      name: 'The bar',
      description: 'A narrow bar in blue neon.',
      prompt: 'narrow bar, blue neon, wet counter',
      refs: ['start.png'],
      plates: [{ id: 'counter', angle: 'counter, frontal', file: 'counter.png' }],
      tags: [],
      origin: 'projects/neon-rain',
      added: '2026-11-23T10:00:00.000Z',
      history: [],
    });
    expect(await validateChangedFile(join(setEntryDir(ws, 'bar'), 'set.yaml'))).toBe('library set');
  });

  it('ST-026: A set taken from the library extends its entry', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = await production(
      ws,
      'after-midnight',
      [
        bar({
          library: 'bar',
          plates: [
            { id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' },
            { id: 'door', angle: 'door, from inside', ref: 'sets/bar/plates/door.png' },
          ],
        }),
      ],
      { 'sets/bar/plates/counter.png': 'counter', 'sets/bar/plates/door.png': 'door' },
    );

    const [result] = await importSets(ws, dir, { now: new Date('2026-11-23T11:00:00Z') });

    expect(result).toEqual({ set: 'bar', id: 'bar', created: false, added: ['door.png', 'plate:door'], missing: [] });
    const entry = await loadLibrarySet(ws, 'bar');
    expect(entry.name).toBe('Bar');
    expect(entry.description).toBe('A narrow bar in blue neon.');
    expect(entry.prompt).toBe('narrow bar, blue neon, wet counter');
    expect(entry.plates).toEqual([
      { id: 'counter', angle: 'counter, frontal', file: 'counter.png' },
      { id: 'door', angle: 'door, from inside', file: 'door.png' },
    ]);
    expect(entry.history.at(-1)).toEqual({ at: '2026-11-23T11:00:00.000Z', from: 'projects/after-midnight', added: ['door.png', 'plate:door'] });
  });

  it('ST-026: A plate id with another image is renamed', async () => {
    const ws = await workspace();
    await libraryBar(ws, 'counter');
    const dir = await production(
      ws,
      'after-midnight',
      [bar({ library: 'bar', plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/plates/counter.png': 'another image of the counter' },
    );

    await importSets(ws, dir);

    const entry = await loadLibrarySet(ws, 'bar');
    expect(entry.plates.map((plate) => plate.id)).toEqual(['counter', 'counter-after-midnight']);
    expect(entry.plates[1]).toMatchObject({ angle: 'counter, frontal' });
    expect(existsSync(join(setEntryDir(ws, 'bar'), entry.plates[1]!.file!))).toBe(true);
  });

  it('ST-026: A different set with a taken id becomes its own entry', async () => {
    const ws = await workspace();
    const first = await production(
      ws,
      'neon-rain',
      [bar({ refs: ['sets/bar/start.png'], plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/start.png': 'neon-start', 'sets/bar/plates/counter.png': 'neon-counter' },
    );
    await importSets(ws, first);
    const second = await production(
      ws,
      'after-midnight',
      [bar({ refs: ['sets/bar/start.png'], plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/start.png': 'midnight-start', 'sets/bar/plates/counter.png': 'midnight-counter' },
    );

    const [result] = await importSets(ws, second);

    expect(result).toMatchObject({ set: 'bar', id: 'bar-after-midnight', created: true });
    expect((await loadLibrarySet(ws, 'bar')).origin).toBe('projects/neon-rain');
    expect((await loadLibrarySet(ws, 'bar-after-midnight')).origin).toBe('projects/after-midnight');
    expect((await readdir(join(ws, 'library', 'sets'))).sort()).toEqual(['bar', 'bar-after-midnight']);
  });

  it('skips a set without files, but refuses it when it was named', async () => {
    const ws = await workspace();
    const dir = await production(
      ws,
      'neon-rain',
      [bar(), bar({ id: 'lobby', name: 'Lobby', refs: ['sets/lobby/start.png'] })],
      { 'sets/lobby/start.png': 'lobby' },
    );

    const results = await importSets(ws, dir);
    expect(results.find((result) => result.set === 'bar')).toMatchObject({ skipped: true, created: false, added: [] });
    expect(results.find((result) => result.set === 'lobby')).toMatchObject({ id: 'lobby', created: true });
    await expect(importSets(ws, dir, { set: 'bar' })).rejects.toThrow(/no files/);
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(false);
  });

  it('reports a missing file without failing the import', async () => {
    const ws = await workspace();
    const dir = await production(
      ws,
      'neon-rain',
      [bar({ refs: ['sets/bar/start.png'], plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/start.png': 'start' },
    );

    const [result] = await importSets(ws, dir);

    expect(result!.missing).toEqual(['sets/bar/plates/counter.png']);
    expect((await loadLibrarySet(ws, 'bar')).plates).toEqual([{ id: 'counter', angle: 'counter, frontal' }]);
  });

  it('refuses a set file outside the production', async () => {
    const ws = await workspace();
    await writeFile(join(ws, 'outside.png'), 'outside');
    const dir = await production(ws, 'neon-rain', [bar({ refs: ['../outside.png'] })], {});

    expect(await importSets(ws, dir)).toEqual([{ set: 'bar', created: false, skipped: true, added: [], missing: ['../outside.png'] }]);
    const named = await production(ws, 'named', [bar({ refs: ['../outside.png'] })], {});
    await expect(importSets(ws, named, { set: 'bar' })).rejects.toThrow(/no files/);
  });

  it('puts a set into the entry the user names', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = await production(
      ws,
      'after-midnight',
      [bar({ plates: [{ id: 'door', angle: 'door, from inside', ref: 'sets/bar/plates/door.png' }] })],
      { 'sets/bar/plates/door.png': 'door' },
    );

    const [result] = await importSets(ws, dir, { set: 'bar', into: 'bar' });

    expect(result).toMatchObject({ id: 'bar', created: false, added: ['door.png', 'plate:door'] });
    await expect(importSets(ws, dir, { set: 'bar', into: 'no-such-set' })).rejects.toThrow(/no library set/);
    await expect(importSets(ws, dir, { into: 'bar' })).rejects.toThrow(/--id/);
  });

  it('matches a same-id entry that shares a file', async () => {
    const ws = await workspace();
    const first = await production(ws, 'neon-rain', [bar({ refs: ['sets/bar/start.png'] })], { 'sets/bar/start.png': 'the bar' });
    await importSets(ws, first);
    // The same place in a second video: no library link, but its start frame is the same image.
    const second = await production(
      ws,
      'after-midnight',
      [bar({ refs: ['sets/bar/start.png'], plates: [{ id: 'door', angle: 'door, from inside', ref: 'sets/bar/plates/door.png' }] })],
      { 'sets/bar/start.png': 'the bar', 'sets/bar/plates/door.png': 'door' },
    );

    const [result] = await importSets(ws, second);

    expect(result).toMatchObject({ set: 'bar', id: 'bar', created: false, added: ['door.png', 'plate:door'] });
    expect((await readdir(join(ws, 'library', 'sets'))).sort()).toEqual(['bar']);
  });

  it('adds a reference whose image the entry already holds', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = await production(ws, 'after-midnight', [bar({ library: 'bar', refs: ['sets/bar/counter.png'] })], { 'sets/bar/counter.png': 'counter' });

    const [result] = await importSets(ws, dir, { now: new Date('2026-11-23T12:00:00Z') });

    expect(result).toMatchObject({ created: false, added: ['counter.png'] });
    const entry = await loadLibrarySet(ws, 'bar');
    expect(entry.refs).toEqual(['counter.png']);
    expect(entry.history.at(-1)).toEqual({ at: '2026-11-23T12:00:00.000Z', from: 'projects/after-midnight', added: ['counter.png'] });
  });

  it('fills the image of a plate the entry holds without one', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'Bar', description: 'A narrow bar in blue neon.', prompt: 'narrow bar, blue neon, wet counter' });
    await writeFile(
      join(setEntryDir(ws, 'bar'), 'set.yaml'),
      stringify({
        version: 1,
        id: 'bar',
        name: 'Bar',
        description: 'A narrow bar in blue neon.',
        prompt: 'narrow bar, blue neon, wet counter',
        plates: [{ id: 'counter', angle: 'counter, frontal' }],
        origin: 'manual',
        added: '2026-11-23T09:00:00.000Z',
      }),
    );
    const dir = await production(ws, 'neon-rain', [bar({ library: 'bar', plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })], {
      'sets/bar/plates/counter.png': 'counter',
    });

    const [result] = await importSets(ws, dir);

    expect(result).toMatchObject({ created: false, added: ['counter.png', 'plate:counter'] });
    expect((await loadLibrarySet(ws, 'bar')).plates).toEqual([{ id: 'counter', angle: 'counter, frontal', file: 'counter.png' }]);
  });

  it('repairs a plate whose named image is missing on disk', async () => {
    const ws = await workspace();
    await addLibrarySet(ws, { name: 'Bar', description: 'A narrow bar in blue neon.', prompt: 'narrow bar, blue neon, wet counter' });
    await writeFile(
      join(setEntryDir(ws, 'bar'), 'set.yaml'),
      stringify({
        version: 1,
        id: 'bar',
        name: 'Bar',
        description: 'A narrow bar in blue neon.',
        prompt: 'narrow bar, blue neon, wet counter',
        plates: [{ id: 'counter', angle: 'counter, frontal', file: 'gone.png' }],
        origin: 'manual',
        added: '2026-11-23T09:00:00.000Z',
      }),
    );
    const dir = await production(ws, 'neon-rain', [bar({ library: 'bar', plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/door.png' }] })], {
      'sets/bar/plates/door.png': 'door',
    });

    const [result] = await importSets(ws, dir);

    expect(result).toMatchObject({ created: false, added: ['door.png', 'plate:counter'] });
    expect((await loadLibrarySet(ws, 'bar')).plates).toEqual([{ id: 'counter', angle: 'counter, frontal', file: 'door.png' }]);
    expect(existsSync(join(setEntryDir(ws, 'bar'), 'door.png'))).toBe(true);
  });

  it('records every later import, even one that brings nothing new', async () => {
    const ws = await workspace();
    await libraryBar(ws);
    const dir = await production(ws, 'after-midnight', [bar({ library: 'bar', plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })], {
      'sets/bar/plates/counter.png': 'counter',
    });

    const [result] = await importSets(ws, dir, { now: new Date('2026-11-23T13:00:00Z') });

    expect(result).toMatchObject({ created: false, added: [] });
    expect((await loadLibrarySet(ws, 'bar')).history.at(-1)).toEqual({ at: '2026-11-23T13:00:00.000Z', from: 'projects/after-midnight', added: [] });
  });

  it('treats a folder named as a set file as missing', async () => {
    const ws = await workspace();
    const dir = await production(ws, 'neon-rain', [bar({ refs: ['sets/bar/start.png'] })], { 'sets/bar/start.png/keep': 'a folder, not an image' });

    const [result] = await importSets(ws, dir);

    expect(result).toMatchObject({ skipped: true, missing: ['sets/bar/start.png'] });
  });

  it('refuses a production without a set bible or an unknown set', async () => {
    const ws = await workspace();
    const dir = join(ws, 'projects', 'neon-rain');
    await mkdir(dir, { recursive: true });
    await expect(importSets(ws, dir)).rejects.toThrow(/no sets\.yaml/);

    const other = await production(ws, 'other', [bar()], {});
    await expect(importSets(ws, other, { set: 'lobby' })).rejects.toThrow(/no set "lobby"/);
  });
});

async function cliWorkspace(): Promise<string> {
  const ws = await workspace();
  for (const folder of ['config', 'templates', 'brand']) await cp(join(root, folder), join(ws, folder), { recursive: true });
  await writeFile(join(ws, 'package.json'), JSON.stringify({ name: 'coreslopper', version: '0.0.0' }));
  return ws;
}

async function video(ws: string, slug: string): Promise<string> {
  return createProject({ root: ws, slug, budget: 40 });
}

function stageDone(ws: string, dir: string) {
  return spawnSync(join(root, 'node_modules', '.bin', 'tsx'), [join(root, 'packages', 'cli', 'src', 'index.ts'), 'stage-done', dir, 'style-character'], {
    cwd: ws,
    encoding: 'utf8',
  });
}

describe('finished set bibles enter the library', () => {
  it('ST-027: Finishing style-character takes the sets in', async () => {
    const ws = await cliWorkspace();
    const dir = await video(ws, 'neon-rain');
    await production(
      ws,
      'neon-rain',
      [bar({ plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })],
      { 'sets/bar/plates/counter.png': 'counter' },
    );

    const result = stageDone(ws, dir);

    expect(result.status, result.stderr).toBe(0);
    expect((await loadProject(dir)).state.stages['style-character']?.status).toBe('done');
    expect(result.stdout).toMatch(/bar → new entry bar/);
    expect(await loadLibrarySet(ws, 'bar')).toMatchObject({
      id: 'bar',
      name: 'The bar',
      plates: [{ id: 'counter', angle: 'counter, frontal', file: 'counter.png' }],
      origin: 'projects/neon-rain',
    });
    expect(existsSync(join(setEntryDir(ws, 'bar'), 'counter.png'))).toBe(true);
  });

  it('ST-027: A failed import does not fail the stage', async () => {
    const ws = await cliWorkspace();
    const dir = await video(ws, 'neon-rain');
    await production(ws, 'neon-rain', [bar({ plates: [{ id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' }] })], {});

    const result = stageDone(ws, dir);

    expect(result.status, result.stderr).toBe(0);
    expect((await loadProject(dir)).state.stages['style-character']?.status).toBe('done');
    expect(result.stderr).toMatch(/⚠.*bar.*sets\/bar\/plates\/counter\.png/);
    expect(existsSync(join(ws, 'library', 'sets', 'bar'))).toBe(false);
  });

  it('warns and keeps the stage done when the set import rejects', async () => {
    const ws = await cliWorkspace();
    const dir = await video(ws, 'neon-rain');
    await production(ws, 'neon-rain', [bar({ refs: ['sets/bar/start.png'] })], { 'sets/bar/start.png': 'start' });
    await mkdir(join(ws, 'library'), { recursive: true });
    await writeFile(join(ws, 'library', 'sets'), 'not a directory');

    const result = stageDone(ws, dir);

    expect(result.status, result.stderr).toBe(0);
    expect((await loadProject(dir)).state.stages['style-character']?.status).toBe('done');
    expect(result.stderr).toMatch(/⚠ set library:/);
    expect(await readFile(join(ws, 'library', 'sets'), 'utf8')).toBe('not a directory');
  });

  it('ST-027: A music video without a set bible takes nothing in', async () => {
    const ws = await cliWorkspace();
    await libraryBar(ws);
    const dir = await video(ws, 'neon-rain');
    const entryDir = setEntryDir(ws, 'bar');
    const before = await readFile(join(entryDir, 'set.yaml'), 'utf8');
    const beforeFiles = await readdir(entryDir);
    const beforeImage = await readFile(join(entryDir, 'counter.png'));
    expect(existsSync(join(dir, 'sets.yaml'))).toBe(false);

    const result = stageDone(ws, dir);

    expect(result.status, result.stderr).toBe(0);
    expect((await loadProject(dir)).state.stages['style-character']?.status).toBe('done');
    expect(await readFile(join(entryDir, 'set.yaml'), 'utf8')).toBe(before);
    expect(await readdir(entryDir)).toEqual(beforeFiles);
    expect(await readFile(join(entryDir, 'counter.png'))).toEqual(beforeImage);
    expect(await readdir(join(ws, 'library', 'sets'))).toEqual(['bar']);
  });
});

/** The library holds "bar" with the given references and plates, each image its own bytes. */
async function libraryBarWith(ws: string, refs: string[], plates: { id: string; angle: string }[]): Promise<void> {
  await addLibrarySet(ws, { name: 'Bar', description: 'A narrow bar in blue neon.', prompt: 'narrow bar, blue neon, wet counter' });
  for (const name of refs) {
    await writeFile(join(ws, name), `ref:${name}`);
    await addLibrarySetFile(ws, 'bar', join(ws, name), { role: 'ref' });
  }
  for (const plate of plates) {
    await writeFile(join(ws, `${plate.id}.png`), `plate:${plate.id}`);
    await addLibrarySetFile(ws, 'bar', join(ws, `${plate.id}.png`), { role: 'plate', angle: plate.angle, plate: plate.id });
  }
}

describe('using a library set', () => {
  it('ST-028: A library set is copied with every plate', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [
      { id: 'counter', angle: 'counter, frontal' },
      { id: 'door', angle: 'door, from inside' },
    ]);
    const dir = await video(ws, 'neon-rain');
    expect(existsSync(join(dir, 'sets.yaml'))).toBe(false);

    const result = await useSet(ws, dir, 'bar');

    expect(result).toEqual({
      set: 'bar',
      updated: false,
      changed: true,
      world: false,
      files: ['sets/bar/start.png', 'sets/bar/plates/counter.png', 'sets/bar/plates/door.png'],
      plates: ['counter', 'door'],
    });
    const bible = parse(await readFile(join(dir, 'sets.yaml'), 'utf8'));
    expect(bible.sets).toEqual([
      {
        id: 'bar',
        name: 'Bar',
        description: 'A narrow bar in blue neon.',
        prompt: 'narrow bar, blue neon, wet counter',
        refs: ['sets/bar/start.png'],
        plates: [
          { id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' },
          { id: 'door', angle: 'door, from inside', ref: 'sets/bar/plates/door.png' },
        ],
        library: 'bar',
      },
    ]);
    expect(await readFile(join(dir, 'sets/bar/start.png'), 'utf8')).toBe('ref:start.png');
    expect(await readFile(join(dir, 'sets/bar/plates/counter.png'), 'utf8')).toBe('plate:counter');
    expect(await readFile(join(dir, 'sets/bar/plates/door.png'), 'utf8')).toBe('plate:door');
    expect(await validateChangedFile(join(dir, 'sets.yaml'))).toBe('sets');
  });

  it('ST-028: A second use adds only what is missing', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, [], [{ id: 'counter', angle: 'counter, frontal' }]);
    const dir = await video(ws, 'neon-rain');
    await useSet(ws, dir, 'bar');
    await writeFile(join(ws, 'door.png'), 'plate:door');
    await addLibrarySetFile(ws, 'bar', join(ws, 'door.png'), { role: 'plate', angle: 'door, from inside', plate: 'door' });

    const result = await useSet(ws, dir, 'bar');

    expect(result).toEqual({ set: 'bar', updated: true, changed: true, world: false, files: ['sets/bar/plates/door.png'], plates: ['door'] });
    const bible = parse(await readFile(join(dir, 'sets.yaml'), 'utf8'));
    expect(bible.sets).toHaveLength(1);
    expect(bible.sets[0].plates).toEqual([
      { id: 'counter', angle: 'counter, frontal', ref: 'sets/bar/plates/counter.png' },
      { id: 'door', angle: 'door, from inside', ref: 'sets/bar/plates/door.png' },
    ]);
    expect(await validateChangedFile(join(dir, 'sets.yaml'))).toBe('sets');
  });

  it('ST-028: A set of the same id that is not from the library refuses the use', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], []);
    const dir = await video(ws, 'neon-rain');
    await writeFile(
      join(dir, 'sets.yaml'),
      stringify({ version: 1, sets: [{ id: 'bar', name: 'Their bar', description: 'Their own bar, not the library.', prompt: 'their own bar' }] }),
    );
    const before = await readFile(join(dir, 'sets.yaml'), 'utf8');

    await expect(useSet(ws, dir, 'bar')).rejects.toThrow(/its own set "bar"/);

    expect(await readFile(join(dir, 'sets.yaml'), 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'sets', 'bar'))).toBe(false);
  });

  it('ST-028: An episode refuses the use', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], []);
    await createSeriesCanon(ws, { slug: 'night-desk', title: 'Night Desk', budget: 50, format: '9x16', imageProvider: 'mock', videoProvider: 'mock', audioProvider: 'mock' } as never);
    const dir = await createEpisode(ws, { series: 'night-desk', episode: 2, slug: 'night-desk-02', budget: 10 });

    await expect(useSet(ws, dir, 'bar')).rejects.toThrow(/series canon/);

    expect(existsSync(join(dir, 'sets.yaml'))).toBe(false);
    expect(existsSync(join(dir, 'sets', 'bar'))).toBe(false);
  });

  it('leaves nothing behind when the target sets.yaml refuses the result', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    const dir = await video(ws, 'neon-rain');
    await writeFile(join(dir, 'sets.yaml'), 'version: 2\nsets: []\n');
    const before = await readFile(join(dir, 'sets.yaml'), 'utf8');

    await expect(useSet(ws, dir, 'bar')).rejects.toThrow(/sets.yaml would be invalid/);

    expect(await readFile(join(dir, 'sets.yaml'), 'utf8')).toBe(before);
    expect(existsSync(join(dir, 'sets', 'bar'))).toBe(false);
  });

  it('copies a set into a series canon', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    await createSeriesCanon(ws, { slug: 'harbor', title: 'Harbor', budget: 50, format: '9x16', imageProvider: 'mock', videoProvider: 'mock', audioProvider: 'mock' } as never);
    const dir = join(ws, 'projects', 'harbor');

    const result = await useSet(ws, dir, 'bar');

    expect(result).toMatchObject({ set: 'bar', updated: false, plates: ['counter'] });
    const bible = parse(await readFile(join(dir, 'sets.yaml'), 'utf8'));
    expect(bible.sets[0]).toMatchObject({ id: 'bar', library: 'bar', refs: ['sets/bar/start.png'] });
    expect(existsSync(join(dir, 'sets', 'bar', 'plates', 'counter.png'))).toBe(true);
  });
});

describe('the set library read model', () => {
  it('lists every set with its cover, plate count and where it is used', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    // A set with only a reference takes that as its cover.
    await addLibrarySet(ws, { name: 'Front', description: 'a shop front', prompt: 'shop front, neon' });
    await writeFile(join(ws, 'front.png'), 'front');
    await addLibrarySetFile(ws, 'front', join(ws, 'front.png'), { role: 'ref' });
    // A set without files has no cover at all.
    await addLibrarySet(ws, { name: 'Garage', description: 'a dark garage', prompt: 'dark garage' });
    await video(ws, 'neon-rain');
    await useSet(ws, join(ws, 'projects', 'neon-rain'), 'bar');
    await createSeriesCanon(ws, { slug: 'harbor', title: 'Harbor', budget: 50, format: '9x16', imageProvider: 'mock', videoProvider: 'mock', audioProvider: 'mock' } as never);
    await useSet(ws, join(ws, 'projects', 'harbor'), 'bar');

    const listing = await listLibrarySets(ws);

    expect(listing.errors).toEqual([]);
    expect(listing.sets.map((entry) => [entry.id, entry.name, entry.cover, entry.plates.length, entry.refs.length])).toEqual([
      ['bar', 'Bar', 'counter.png', 1, 1],
      ['front', 'Front', 'front.png', 0, 1],
      ['garage', 'Garage', undefined, 0, 0],
    ]);
    expect(listing.sets[0]!.usedIn).toEqual([
      { scope: 'project', slug: 'neon-rain', set: 'bar' },
      { scope: 'series', slug: 'harbor', set: 'bar' },
    ]);
    expect(listing.sets[1]!.usedIn).toEqual([]);
  });

  it('reports a set whose set.yaml does not load and leaves it out', async () => {
    const ws = await cliWorkspace();
    await libraryBar(ws);
    await mkdir(join(ws, 'library', 'sets', 'broken'), { recursive: true });
    await writeFile(join(ws, 'library', 'sets', 'broken', 'set.yaml'), 'version: 1\nid: broken\n');

    const listing = await listLibrarySets(ws);

    expect(listing.sets.map((entry) => entry.id)).toEqual(['bar']);
    expect(listing.errors.map((error) => error.id)).toEqual(['broken']);
  });

  it('prints one block per set with its files, tags, and productions, then the entries that do not load', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    await addLibrarySet(ws, { name: 'Front', description: 'a shop front', prompt: 'shop front, neon', tags: 'street, neon' });
    await video(ws, 'neon-rain');
    await useSet(ws, join(ws, 'projects', 'neon-rain'), 'bar');
    await mkdir(join(ws, 'library', 'sets', 'broken'), { recursive: true });
    await writeFile(join(ws, 'library', 'sets', 'broken', 'set.yaml'), 'version: 1\nid: broken\n');

    expect(setListLines(await listLibrarySets(ws))).toEqual([
      'bar                  Bar',
      '  A narrow bar in blue neon. · 1 ref · 1 plate: counter',
      '  from manual · used in neon-rain',
      'front                Front',
      '  a shop front · 0 refs · 0 plates · tags: street, neon',
      '  from manual',
      expect.stringMatching(/^✖ broken: /),
    ]);
  });

  it('says how to add a set when the library is empty', async () => {
    expect(setListLines({ sets: [], errors: [] })).toEqual(['The library has no sets yet. `set import <project>` takes a set bible in, or `set new` adds one by hand.']);
  });
});

describe('the board’s Sets view routes', () => {
  function board(ws: string) {
    const handler = boardHandler({ root: ws, refresh: async () => undefined });
    const call = (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((done) => {
        const raw = typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body);
        const requestHeaders = {
          host: '127.0.0.1:4848',
          ...(raw === undefined ? {} : { 'content-type': 'application/json', origin: 'http://127.0.0.1:4848' }),
          ...headers,
        };
        const req = Object.assign(Readable.from(raw === undefined ? [] : [Buffer.from(raw)]), { method, url, headers: requestHeaders });
        const res = {
          statusCode: 200,
          headers: {} as Record<string, unknown>,
          setHeader(name: string, value: unknown) { this.headers[name.toLowerCase()] = value; },
          writeHead(status: number, head: Record<string, unknown> = {}) { this.statusCode = status; Object.assign(this.headers, head); return this; },
          write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
          end(chunk?: Buffer | string) { if (chunk) chunks.push(Buffer.from(chunk)); done({ status: this.statusCode, headers: this.headers, body: Buffer.concat(chunks).toString('utf8') }); },
          on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
        };
        const chunks: Buffer[] = [];
        void handler(req as never, res as never);
      });
    return { call };
  }

  it('lists sets with targets and serves their files from /set-files, never set.yaml or a dot file', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    const { call } = board(ws);

    const listing = JSON.parse((await call('GET', '/api/sets')).body);
    expect(listing.sets.map((entry: { id: string; cover: string; plates: unknown[] }) => [entry.id, entry.cover, entry.plates.length])).toEqual([['bar', 'counter.png', 1]]);
    expect(listing.targets).toEqual([]);

    const image = await call('GET', '/set-files/bar/counter.png');
    expect(image.status).toBe(200);
    expect(image.headers['content-security-policy']).toContain('sandbox');
    expect(image.headers['x-content-type-options']).toBe('nosniff');
    expect((await call('GET', '/set-files/bar/set.yaml')).status).toBe(403);
    expect((await call('GET', '/set-files/bar/.incoming-x.png')).status).toBe(403);
    // A character's path does not serve a set's files.
    expect((await call('GET', '/library-files/bar/counter.png')).status).toBe(404);
    expect((await call('GET', '/set-files/unknown/counter.png')).status).toBe(404);
  });

  it('writes through the set commands of ST-024 to ST-031 and shows their refusals', async () => {
    const ws = await cliWorkspace();
    await libraryBarWith(ws, ['start.png'], [{ id: 'counter', angle: 'counter, frontal' }]);
    const dir = await video(ws, 'neon-rain');
    const { call } = board(ws);
    const upload = (name: string, bytes: string, query: string) =>
      call('POST', '/api/upload/sets/' + query, bytes, { 'content-type': 'application/octet-stream', origin: 'http://127.0.0.1:4848' });

    // A set by hand; a taken id is refused with its reason.
    expect(JSON.parse((await call('POST', '/api/sets/new', { name: 'Garage', description: 'a dark garage', prompt: 'dark garage, neon' })).body)).toEqual({ id: 'garage' });
    const taken = await call('POST', '/api/sets/new', { name: 'Garage', description: 'again', prompt: 'again' });
    expect(taken.status).toBe(400);
    expect(JSON.parse(taken.body).error).toMatch(/already/);

    // An update: an emptied prompt is refused, a description is kept.
    expect((await call('POST', '/api/sets/garage', { action: 'update', prompt: '' })).status).toBe(400);
    expect((await loadLibrarySet(ws, 'garage')).prompt).toBe('dark garage, neon');
    expect((await call('POST', '/api/sets/garage', { action: 'update', description: 'a dark garage at night' })).status).toBe(200);
    expect((await loadLibrarySet(ws, 'garage')).description).toBe('a dark garage at night');

    // An upload becomes a plate with its angle; without one it is refused. The same image is stored once.
    expect((await upload('side.png', 'image:side', 'garage?name=side.png&role=plate')).status).toBe(400);
    expect((await upload('side.png', 'image:side', 'garage?name=side.png&role=plate&angle=garage%2C%20side')).status).toBe(200);
    expect((await upload('side-copy.png', 'image:side', 'garage?name=side-copy.png&role=ref')).status).toBe(200);
    expect(await loadLibrarySet(ws, 'garage')).toMatchObject({ plates: [{ id: 'garage-side', angle: 'garage, side', file: 'side.png' }], refs: ['side.png'] });

    // Remove a reference, use the set in the video, and delete another set again.
    expect((await call('POST', '/api/sets/bar', { action: 'remove-file', name: 'start.png' })).status).toBe(200);
    expect((await loadLibrarySet(ws, 'bar')).refs).toEqual([]);
    const used = JSON.parse((await call('POST', '/api/sets/use', { scope: 'project', slug: 'neon-rain', id: 'bar' })).body);
    expect(used.result).toMatchObject({ set: 'bar', plates: ['counter'] });
    expect(used.sets[0].usedIn).toEqual([{ scope: 'project', slug: 'neon-rain', set: 'bar' }]);
    expect(existsSync(join(dir, 'sets', 'bar', 'plates', 'counter.png'))).toBe(true);
    expect((await call('POST', '/api/sets/garage', { action: 'delete' })).status).toBe(200);
    expect(existsSync(join(ws, 'library', 'sets', 'garage'))).toBe(false);
    expect(existsSync(join(dir, 'sets', 'bar', 'plates', 'counter.png'))).toBe(true);
  });

  it('passes the board’s write guard: a write from another host is refused', async () => {
    const ws = await cliWorkspace();
    const { call } = board(ws);

    const refused = await call('POST', '/api/sets/new', { name: 'Garage', description: 'a garage', prompt: 'garage' }, { host: 'rebound.example:4848' });

    expect(refused.status).toBe(403);
    expect(JSON.parse(refused.body).error).toMatch(/127\.0\.0\.1 only/);
    expect(existsSync(join(ws, 'library', 'sets'))).toBe(false);
  });
});
