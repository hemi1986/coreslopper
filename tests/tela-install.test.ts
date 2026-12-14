// ST-180: `tela install` downloads the model sets of config/tela-models.yaml into the Tela model folder (ADR 0071). The
// seam is the command's function on a temp workspace (the real config files, their sizes scaled down to a few bytes)
// and a temp Tela model folder; the `hf` command is a fake that writes the files it is asked for.
import { access, cp, mkdir, utimes, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chmod, symlink } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { TelaModelsConfigSchema, refuseModelFolderInWorkspace, type TelaModelsConfig } from '@coreslopper/core';
import { hfDownload, placeModelFile, telaInstall, type HfDownload } from '../packages/cli/src/tela-install.ts';

const repo = join(import.meta.dirname, '..');
const temps: string[] = [];
afterEach(async () => {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const scale = (size: number) => Math.ceil(size / 1e8);

/** A workspace with the real model catalog and model sets, every size scaled down; and an empty Tela model folder. */
async function setup() {
  const base = await mkdtemp(join(tmpdir(), 'tela-install-'));
  temps.push(base);
  const root = join(base, 'workspace');
  const folder = join(base, 'tela-models');
  await mkdir(join(root, 'config'), { recursive: true });
  await mkdir(folder, { recursive: true });
  await cp(join(repo, 'config', 'models.yaml'), join(root, 'config', 'models.yaml'));
  const sets = parse(await readFile(join(repo, 'config', 'tela-models.yaml'), 'utf8')) as TelaModelsConfig;
  for (const set of Object.values(sets.sets)) for (const file of set.files) file.size = scale(file.size);
  await writeFile(join(root, 'config', 'tela-models.yaml'), stringify(sets));
  const config = TelaModelsConfigSchema.parse(sets);
  const downloads: HfDownload[] = [];
  const runHf = async (download: HfDownload) => {
    downloads.push(download);
    const file = Object.values(config.sets).flatMap((set) => set.files).find((candidate) => candidate.repo === download.repo && candidate.path === download.path)!;
    const target = join(download.localDir, download.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, Buffer.alloc(file.size, 1));
  };
  const lines: string[] = [];
  const deps = {
    root,
    env: { TELA_MODELS: folder },
    runHf,
    hfPresent: async () => true,
    hfCanRead: async () => true,
    freeBytes: async () => 1e15,
    log: (line: string) => void lines.push(line),
  };
  return { root, folder, config, downloads, lines, deps };
}

const exists = (path: string) => access(path).then(() => true, () => false);
const filePath = (folder: string, file: { folder: string; path: string }) => join(folder, file.folder, file.path.split('/').at(-1)!);

describe('tela install', () => {
  it('ST-180: The default model sets are installed into the Tela model folder', async () => {
    const { folder, config, downloads, lines, deps } = await setup();
    const result = await telaInstall({ names: [] }, deps);

    // The sets the default tela models require: every one of them is installed, each file in the folder Tela reads it from.
    expect(result.installed.length).toBeGreaterThan(0);
    const names = result.installed.map((entry) => entry.set);
    expect(names).toContain('minimax-h3');
    expect(names).toContain('ideogram-4.6');
    expect(names).not.toContain('minimax-h3-int4');
    expect(names).not.toContain('minimax-h3-controlnet');
    for (const name of names) {
      for (const file of config.sets[name]!.files) {
        expect((await stat(filePath(folder, file))).size).toBe(file.size);
      }
    }
    expect(downloads.length).toBeGreaterThan(0);

    // Each set's licences, their pages and its source repositories are named before the first download of that set.
    for (const name of names) {
      const set = config.sets[name]!;
      const header = lines.indexOf(`${name}: ${set.label}`);
      const firstDownload = Math.min(...set.files.map((file) => lines.indexOf(`  ${file.repo}: ${file.path}`)).filter((at) => at >= 0));
      expect(header, name).toBeGreaterThanOrEqual(0);
      expect(firstDownload, name).toBeGreaterThan(header);
      const licences = [...new Map(set.files.map((file) => [`${file.license} ${file.license_url}`, file])).values()];
      for (const file of licences) {
        const at = lines.indexOf(`  Licence: ${file.license} – ${file.license_url}`);
        expect(at, `${name} licence ${file.license}`).toBeGreaterThan(header);
        expect(at, `${name} licence ${file.license}`).toBeLessThan(firstDownload);
      }
      const source = lines.indexOf(`  Source: ${[...new Set(set.files.map((file) => file.repo))].join(', ')}`);
      expect(source, `${name} source`).toBeGreaterThan(header);
      expect(source, `${name} source`).toBeLessThan(firstDownload);
    }

    // --list shows these sets as installed: what the list itself logged, and the sets it returns.
    lines.length = 0;
    const listed = await telaInstall({ names: [], list: true }, deps);
    const state = Object.fromEntries(listed.sets.map((entry) => [entry.set, entry.installed]));
    for (const name of names) {
      expect(state[name]).toBe(true);
      expect(lines.some((line) => line.startsWith(`${name}  installed  ${config.sets[name]!.files.length}/${config.sets[name]!.files.length} files present`)), name).toBe(true);
    }
    expect(state['minimax-h3-int4']).toBe(false);
    expect(lines.some((line) => line.startsWith('minimax-h3-int4  not installed  0/3 files present'))).toBe(true);
  });

  it('ST-180: Only missing files are downloaded', async () => {
    const { folder, config, downloads, deps } = await setup();
    const set = config.sets['minimax-h3']!;
    const encoder = set.files.find((file) => file.folder === 'text_encoders')!;
    for (const file of set.files) {
      if (file === encoder) continue;
      await mkdir(join(folder, file.folder), { recursive: true });
      await writeFile(filePath(folder, file), Buffer.alloc(file.size, 7));
    }

    await telaInstall({ names: ['minimax-h3'] }, deps);

    expect(downloads.map((download) => `${download.repo}:${download.path}`)).toEqual([`${encoder.repo}:${encoder.path}`]);
    expect((await stat(filePath(folder, encoder))).size).toBe(encoder.size);
    for (const file of set.files) {
      if (file !== encoder) expect((await readFile(filePath(folder, file)))[0]).toBe(7);
    }
  });

  it('ST-180: A file kept in another folder of its repository lands where Tela reads it', async () => {
    const { folder, config, deps } = await setup();
    await telaInstall({ names: ['minimax-h3-int4'] }, deps);

    const checkpoints = config.sets['minimax-h3-int4']!.files;
    expect(checkpoints.every((file) => file.path.startsWith('dit/'))).toBe(true);
    for (const file of checkpoints) {
      expect((await stat(join(folder, 'diffusion_models', file.path.slice('dit/'.length)))).size).toBe(file.size);
    }
    expect(await exists(join(folder, 'dit'))).toBe(false);
    // Nothing is left behind in the model folder except the folders Tela reads.
    expect((await readdir(folder)).sort()).toEqual(['diffusion_models']);
  });

  it('ST-180: An unknown model set is refused with the known ones', async () => {
    const { config, downloads, folder, deps } = await setup();
    const known = Object.keys(config.sets).join(', ');
    await expect(telaInstall({ names: ['nope'] }, deps)).rejects.toThrow(`Unknown model set "nope". Known: ${known}`);
    expect(downloads).toEqual([]);
    expect(await readdir(folder)).toEqual([]);
  });
});

describe('tela install refuses what cannot work (ST-181)', () => {
  it('ST-181: A gated set without an accepted licence is refused', async () => {
    const { downloads, deps } = await setup();
    const asked: string[] = [];
    const hfCanRead = async (repo: string) => (asked.push(repo), false);
    await expect(telaInstall({ names: ['ideogram-4.6'] }, { ...deps, hfCanRead })).rejects.toThrow(
      '"ideogram-4.6" comes from a gated repository. Accept its licence at https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy, log in with hf auth login, and run this again.',
    );
    expect(asked).toEqual(['ideogram-ai/Ideogram-4.6-dev-Comfy']);
    expect(downloads).toEqual([]);
  });

  it('ST-181: Too little disk space is refused before the first download', async () => {
    const { root, folder, downloads, deps } = await setup();
    const path = join(root, 'config', 'tela-models.yaml');
    const sets = parse(await readFile(path, 'utf8')) as TelaModelsConfig;
    const [first, second] = sets.sets['minimax-h3-int4']!.files;
    sets.sets['minimax-h3-int4']!.files = [{ ...first!, size: 31e9 }, { ...second!, size: 31e9 }];
    await writeFile(path, stringify(sets));
    const error = await telaInstall({ names: ['minimax-h3-int4'] }, { ...deps, freeBytes: async () => 40e9 }).catch((caught: Error) => caught);
    expect((error as Error).message).toMatch(/^Not enough disk space in /);
    expect((error as Error).message).toContain(folder);
    expect((error as Error).message).toContain('63 GB needed, 40 GB free.');
    expect(downloads).toEqual([]);
  });

  it('names both disks when the space is the Windows drive behind a WSL disk', async () => {
    const { downloads, deps } = await setup();
    const freeBytes = async () => ({ bytes: 1e8, detail: '573 GB free on the Linux disk, 0 GB on C:, which holds it' });
    const error = (await telaInstall({ names: ['minimax-h3'] }, { ...deps, freeBytes }).catch((caught: Error) => caught)) as Error;
    expect(error.message).toMatch(/^Not enough disk space in .*: 2 GB needed, 0 GB free\. \(573 GB free on the Linux disk, 0 GB on C:, which holds it\.\)$/);
    expect(downloads).toEqual([]);
  });

  it('ST-181: A missing download tool is named', async () => {
    const { downloads, deps } = await setup();
    await expect(telaInstall({ names: [] }, { ...deps, hfPresent: async () => false })).rejects.toThrow(
      'The hf command is missing. Install it with: pip install -U huggingface_hub',
    );
    expect(downloads).toEqual([]);
  });

  it('ST-181: A failed download leaves the set not installed and names what is missing', async () => {
    const { folder, config, deps, lines } = await setup();
    const files = config.sets['minimax-h3-int4']!.files;
    expect(files).toHaveLength(3);
    let calls = 0;
    const runHf = async (download: HfDownload) => {
      calls += 1;
      if (calls === 2) throw new Error(`hf download ${download.repo} ${download.path} exited with code 1.`);
      await deps.runHf(download);
    };
    const error = (await telaInstall({ names: ['minimax-h3-int4'] }, { ...deps, runHf }).catch((caught: Error) => caught)) as Error;
    expect(error.message).toContain('minimax-h3-int4 is not installed; still missing:');
    for (const file of files.slice(1)) expect(error.message).toContain(`${file.repo}: ${file.path}`);
    expect(error.message).not.toContain(files[0]!.path);

    lines.length = 0;
    const listed = await telaInstall({ names: ['minimax-h3-int4'], list: true }, deps);
    expect(listed.sets).toEqual([{ set: 'minimax-h3-int4', installed: false, present: 1, files: 3 }]);
    expect(lines.some((line) => line.startsWith('minimax-h3-int4  not installed  1/3 files present'))).toBe(true);
    expect((await stat(filePath(folder, files[0]!))).size).toBe(files[0]!.size);
  });

  it('a gated set already installed needs no check, and a list or dry run needs no hf', async () => {
    const { deps } = await setup();
    const never = async () => {
      throw new Error('not asked');
    };
    await telaInstall({ names: ['ideogram-4.6'], list: true }, { ...deps, hfPresent: never, hfCanRead: never });
    await telaInstall({ names: ['ideogram-4.6'], dryRun: true }, { ...deps, hfPresent: never, hfCanRead: never });
    await telaInstall({ names: ['ideogram-4.6'] }, deps);
    await expect(telaInstall({ names: ['ideogram-4.6'] }, { ...deps, hfPresent: never, hfCanRead: never })).resolves.toBeDefined();
  });
});

describe('tela install, the parts the story leaves to its context', () => {
  it('--dry-run names what a run would download and downloads nothing', async () => {
    const { downloads, folder, lines, deps } = await setup();
    const result = await telaInstall({ names: ['minimax-h3-int4'], dryRun: true }, deps);
    expect(downloads).toEqual([]);
    expect(await readdir(folder)).toEqual([]);
    expect(result.installed).toEqual([]);
    expect(lines.join('\n')).toContain('dit/minimax-h3-fl2va-int4.safetensors');
  });

  it('--all names every set', async () => {
    const { config, deps } = await setup();
    const result = await telaInstall({ names: [], all: true }, deps);
    expect(result.installed.map((entry) => entry.set)).toEqual(Object.keys(config.sets));
  });

  it('a file at another size is never overwritten', async () => {
    const { folder, config, downloads, deps } = await setup();
    const file = config.sets['minimax-h3-image']!.files[0]!;
    await mkdir(join(folder, file.folder), { recursive: true });
    await writeFile(filePath(folder, file), 'partial');
    await expect(telaInstall({ names: ['minimax-h3-image'] }, deps)).rejects.toThrow(/exists at another size/);
    expect(downloads).toEqual([]);
    expect(await readFile(filePath(folder, file), 'utf8')).toBe('partial');
  });

  it('a folder where a model file belongs is named as not a file, and nothing is downloaded', async () => {
    const { folder, config, downloads, lines, deps } = await setup();
    const file = config.sets['minimax-h3-image']!.files[0]!;
    await mkdir(filePath(folder, file), { recursive: true });
    await expect(telaInstall({ names: ['minimax-h3-image'] }, deps)).rejects.toThrow(/is not a file/);
    expect(downloads).toEqual([]);
    await telaInstall({ names: ['minimax-h3-image'], list: true }, deps);
    expect(lines.join('\n')).toMatch(/not a file/);
  });

  it('a name together with --all is refused', async () => {
    const { deps } = await setup();
    await expect(telaInstall({ names: ['minimax-h3'], all: true }, deps)).rejects.toThrow(/not both/);
  });

  it('a set that is installed downloads nothing', async () => {
    const { downloads, deps } = await setup();
    await telaInstall({ names: ['minimax-h3-image'] }, deps);
    const before = downloads.length;
    const again = await telaInstall({ names: ['minimax-h3-image'] }, deps);
    expect(downloads.length).toBe(before);
    expect(again.installed).toEqual([]);
  });
});

describe('the Tela model folder', () => {
  it('expands ~ to the home of the env, in the default and in a value from .env', async () => {
    const { root, deps } = await setup();
    const home = join(root, '..', 'home');
    const lines: string[] = [];
    const list = (env: Record<string, string>) => telaInstall({ names: [], list: true }, { ...deps, env, log: (line) => void lines.push(line) });
    await list({ HOME: home, TELA_MODELS: '~/.tela/models' });
    await list({ HOME: home });
    expect(lines.filter((line) => line.startsWith('Model folder:'))).toEqual([`Model folder: ${join(home, '.tela', 'models')}`, `Model folder: ${join(home, '.tela', 'models')}`]);
  });

  it('refuses a relative path, naming the value', async () => {
    const { deps } = await setup();
    for (const value of ['models', './models', '../models', '~models']) {
      await expect(telaInstall({ names: [], list: true }, { ...deps, env: { HOME: '/home/x', TELA_MODELS: value } })).rejects.toThrow(`TELA_MODELS "${value}" is a relative path`);
    }
  });

  it('refuses a folder that is the workspace or lies inside it, before anything is listed or downloaded', async () => {
    const { root, downloads, deps } = await setup();
    for (const folder of [root, join(root, 'models'), join(root, 'a', '..', 'b')]) {
      await expect(telaInstall({ names: ['minimax-h3-image'] }, { ...deps, env: { TELA_MODELS: folder } })).rejects.toThrow(/inside the workspace/);
    }
    expect(downloads).toEqual([]);
    expect(await readdir(root)).toEqual(['config']);
  });

  it('refuses a link from outside that leads into the workspace, and a differently cased path where case is ignored', async () => {
    const { root, downloads, deps } = await setup();
    const outside = join(root, '..', 'link-to-workspace');
    await symlink(root, outside);
    await expect(telaInstall({ names: ['minimax-h3-image'] }, { ...deps, env: { TELA_MODELS: join(outside, 'models') } })).rejects.toThrow(/inside the workspace/);
    expect(downloads).toEqual([]);
    // A disk that ignores case (macOS, Windows, WSL's /mnt/c): another spelling of the workspace is the same folder.
    const { stat: statOf } = await import('node:fs/promises');
    const rootId = await statOf(root);
    const upper = join(root.toUpperCase(), 'models');
    const caseless = async (path: string) =>
      path.toLowerCase() === root.toLowerCase() ? { dev: rootId.dev, ino: rootId.ino } : statOf(path).then((info) => ({ dev: info.dev, ino: info.ino }), () => undefined);
    await expect(refuseModelFolderInWorkspace(upper, root, caseless)).rejects.toThrow(/inside the workspace/);
    await expect(refuseModelFolderInWorkspace(upper, root)).resolves.toBeUndefined();
  });

  it('accepts a sibling of the workspace whose name starts the same', async () => {
    const { root, deps } = await setup();
    await expect(telaInstall({ names: [], list: true }, { ...deps, env: { TELA_MODELS: `${root}-models` } })).resolves.toBeDefined();
  });
});

describe('runs on one model folder', () => {
  it('refuses a second run while one holds the folder, with a clear error, and changes nothing', async () => {
    const { folder, downloads, deps } = await setup();
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, '.coreslopper-install.lock'), JSON.stringify({ pid: process.pid, host: hostname(), at: new Date().toISOString() }));
    await expect(telaInstall({ names: ['minimax-h3-image'] }, deps)).rejects.toThrow(/Another tela install is running on/);
    expect(downloads).toEqual([]);
    expect((await readdir(folder)).sort()).toEqual(['.coreslopper-install.lock']);
  });

  it('takes the lock over from a run that died, and releases it at the end', async () => {
    const { folder, deps } = await setup();
    await writeFile(join(folder, '.coreslopper-install.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, host: hostname(), at: new Date(Date.now() - 1000).toISOString() }));
    const dead = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await utimes(join(folder, '.coreslopper-install.lock'), dead, dead);
    await telaInstall({ names: ['minimax-h3-image'] }, deps);
    expect(await readdir(folder)).toEqual(['diffusion_models', 'vae']);
  });

  it('keeps the partial download of another file, and removes only the staging of the files it placed', async () => {
    const { folder, deps } = await setup();
    const partial = join(folder, '.coreslopper-download', 'ideogram-ai_Ideogram-4.6-dev-Comfy_vae_flux2-vae.safetensors', '.cache', 'part');
    await mkdir(dirname(partial), { recursive: true });
    await writeFile(partial, 'half');
    await telaInstall({ names: ['minimax-h3-image'] }, deps);
    expect(await readFile(partial, 'utf8')).toBe('half');
    expect((await readdir(join(folder, '.coreslopper-download'))).length).toBe(1);
  });

  it('a file two sets share is downloaded once and counts as present for the second set', async () => {
    const { root, folder, config, downloads, deps } = await setup();
    const shared = config.sets['minimax-h3-image']!.files[1]!;
    const sets = parse(await readFile(join(root, 'config', 'tela-models.yaml'), 'utf8')) as TelaModelsConfig;
    sets.sets.twin = { label: 'A set with the VAE of minimax-h3-image', files: [{ ...shared }] };
    await writeFile(join(root, 'config', 'tela-models.yaml'), stringify(sets));

    const result = await telaInstall({ names: ['minimax-h3-image', 'twin'] }, deps);

    expect(downloads.filter((download) => download.path === shared.path)).toHaveLength(1);
    expect(result.installed.map((entry) => entry.set)).toEqual(['minimax-h3-image']);
    expect((await stat(filePath(folder, shared))).size).toBe(shared.size);
  });
});

describe('the result of an install', () => {
  it('carries the files and the size of the set, and what this run downloaded of it', async () => {
    const { folder, config, deps } = await setup();
    const set = config.sets['minimax-h3-image']!;
    const first = set.files[0]!;
    await mkdir(join(folder, first.folder), { recursive: true });
    await writeFile(filePath(folder, first), Buffer.alloc(first.size, 7));

    const { installed } = await telaInstall({ names: ['minimax-h3-image'] }, deps);

    expect(installed).toHaveLength(1);
    expect(installed[0]).toMatchObject({
      set: 'minimax-h3-image',
      files: set.files.map((file) => `${file.folder}/${file.path.split('/').at(-1)}`),
      size: set.files.reduce((sum, file) => sum + file.size, 0),
      downloaded: { files: 1, size: set.files[1]!.size },
      sources: ['Comfy-Org/MiniMax-H3-Image', 'ostris/ostris_h3_image_vae'],
      modelFolder: folder,
    });
  });
});

describe('placing a downloaded file', () => {
  const exdev = (from: string, to: string): Promise<void> => {
    // A link across disks fails; a link inside one folder works.
    if (dirname(from) !== dirname(to)) return Promise.reject(Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' }));
    return import('node:fs/promises').then(({ link }) => link(from, to));
  };

  it('copies across disks, leaves no staged or temporary file, and moves the content', async () => {
    const { folder, config, downloads, deps } = await setup();
    await telaInstall({ names: ['minimax-h3-int4'] }, { ...deps, linkFile: exdev });
    const file = config.sets['minimax-h3-int4']!.files[0]!;
    expect((await stat(join(folder, 'diffusion_models', file.path.slice(4)))).size).toBe(file.size);
    expect((await readdir(join(folder, 'diffusion_models'))).sort()).toEqual(config.sets['minimax-h3-int4']!.files.map((entry) => entry.path.slice(4)).sort());
    expect((await readdir(folder)).sort()).toEqual(['diffusion_models']);
    expect(downloads).toHaveLength(3);
  });

  it('replaces the temporary copy a killed run left behind', async () => {
    const base = await mkdtemp(join(tmpdir(), 'place-'));
    temps.push(base);
    const staged = join(base, 'staging', 'a.safetensors');
    const target = join(base, 'models', 'a.safetensors');
    await mkdir(dirname(staged), { recursive: true });
    await mkdir(dirname(target), { recursive: true });
    await writeFile(staged, 'new');
    await writeFile(join(base, 'models', '.a.safetensors.coreslopper-part'), 'half');
    await placeModelFile(staged, target, exdev);
    expect(await readFile(target, 'utf8')).toBe('new');
    expect(await readdir(dirname(target))).toEqual(['a.safetensors']);
  });

  it('never replaces a file that appeared in the meantime, with or without a link', async () => {
    const base = await mkdtemp(join(tmpdir(), 'place-'));
    temps.push(base);
    for (const linkFile of [undefined, exdev]) {
      const staged = join(base, 'staging', 'a.safetensors');
      const target = join(base, 'models', 'a.safetensors');
      await mkdir(dirname(staged), { recursive: true });
      await mkdir(dirname(target), { recursive: true });
      await writeFile(staged, 'new');
      await writeFile(target, 'mine');
      await expect(placeModelFile(staged, target, linkFile)).rejects.toThrow('appeared during the download; it is not overwritten');
      expect(await readFile(target, 'utf8')).toBe('mine');
      expect(await readdir(dirname(target))).toEqual(['a.safetensors']);
      await rm(target);
    }
  });
});

describe('the hf command', () => {
  /** A folder with an `hf` that runs `body`, to be found first on the PATH. */
  async function fakeHf(body: string) {
    const dir = await mkdtemp(join(tmpdir(), 'fake-hf-'));
    temps.push(dir);
    await writeFile(join(dir, 'hf'), `#!/bin/sh\n${body}\n`);
    await chmod(join(dir, 'hf'), 0o755);
    return { PATH: `${dir}:${process.env.PATH}` };
  }
  const download = { repo: 'a/b', path: 'vae/c.safetensors', localDir: tmpdir() };

  it('names the signal that stopped it, not "code null"', async () => {
    await expect(hfDownload(download, await fakeHf('kill -TERM $$'))).rejects.toThrow('a/b vae/c.safetensors was stopped by SIGTERM.');
  });

  it('names its exit code', async () => {
    await expect(hfDownload(download, await fakeHf('exit 3'))).rejects.toThrow('exited with code 3.');
  });
});
