import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { ConfigError } from './errors.js';
import type { ModelSet, ModelSetFile, ModelsConfig, TelaModelsConfig } from './schema.js';

/**
 * **Model Sets** (AGG-ModelSet, ADR 0071): where the files of a set belong in the Tela model folder and whether they are
 * there. The sets are data in `config/tela-models.yaml`; the command that downloads them is `tela install`
 * (`packages/cli/src/tela-install.ts`).
 */

/**
 * The Tela model folder: `TELA_MODELS`, default `~/.tela/models`. The model files never enter the workspace
 * (AGG-ModelSet), so the value is an absolute path, or starts with `~` for the home of the env (`.env` does not expand
 * it); any other relative path would land in the workspace. `home` is the `HOME` of the env, else the computer's.
 * Whether the folder lies inside the workspace needs the disk: `refuseModelFolderInWorkspace`.
 */
export function telaModelFolder(env: Record<string, string | undefined> = process.env, home: string = env.HOME?.trim() || homedir()): string {
  const value = env.TELA_MODELS?.trim();
  if (!value) return resolve(join(home, '.tela', 'models'));
  if (value === '~' || value.startsWith('~/')) return resolve(join(home, value.slice(1)));
  if (isAbsolute(value)) return resolve(value);
  throw new ConfigError(
    `TELA_MODELS "${value}" is a relative path, which would put the model files into the workspace. Use an absolute path or one that starts with ~/ (the default is ~/.tela/models).`,
  );
}

/** The real path of a path that may not exist yet: its nearest existing ancestor with links resolved, the rest added back. */
async function realPathOf(path: string): Promise<string> {
  const rest: string[] = [];
  let current = resolve(path);
  for (;;) {
    try {
      return join(await realpath(current), ...rest);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = dirname(current);
      if (parent === current) return join(current, ...rest);
      rest.unshift(basename(current));
      current = parent;
    }
  }
}

/** A folder's identity on its disk: device and inode, the same for every spelling and link that leads to it. */
export type FolderIdentity = (path: string) => Promise<{ dev: number; ino: number } | undefined>;

const statIdentity: FolderIdentity = (path) =>
  stat(path).then(
    (info) => ({ dev: info.dev, ino: info.ino }),
    () => undefined,
  );

/**
 * Refuses a model folder that is the workspace root or lies inside it (AGG-ModelSet invariant 2). The workspace is
 * compared by identity (device and inode) with the model folder's nearest existing folder and each folder above it, so
 * no spelling gets around it: a link into the workspace, another case on a disk that ignores case (macOS, Windows, a
 * WSL `/mnt/c` drive), a bind mount.
 */
export async function refuseModelFolderInWorkspace(folder: string, workspaceRoot: string, identity: FolderIdentity = statIdentity): Promise<void> {
  const root = await identity(workspaceRoot);
  if (!root) return;
  let current = await realPathOf(folder);
  for (;;) {
    const here = await identity(current);
    if (here && here.dev === root.dev && here.ino === root.ino) {
      throw new ConfigError(
        `TELA_MODELS is ${folder}, inside the workspace ${workspaceRoot}. Model files never enter the workspace: set TELA_MODELS to a folder outside it (the default is ~/.tela/models).`,
      );
    }
    const parent = dirname(current);
    if (parent === current) return;
    current = parent;
  }
}

/** Where Tela reads a file of a set: its `folder`, under the file's own name (a file kept under `dit/` in its repository lands in `diffusion_models/`). */
export function modelFileTarget(folder: string, file: Pick<ModelSetFile, 'folder' | 'path'>): string {
  return join(folder, file.folder, basename(file.path));
}

/**
 * The sets the default tela models require: the `requires` of every tela operation marked `default: true`, each set
 * once, in the order of the catalog. A set only a control video needs is not among them.
 */
export function defaultModelSetNames(catalog: ModelsConfig['catalog']): string[] {
  const names = new Set<string>();
  for (const model of catalog) {
    if (model.provider !== 'tela') continue;
    for (const entry of Object.values(model.operations)) {
      if (entry?.default) for (const name of entry.requires ?? []) names.add(name);
    }
  }
  return [...names];
}

/**
 * The sets a `tela install` run works on: the named ones, every set with `all`, or the defaults when nothing is named.
 * An unknown name is refused with the known ones; naming sets together with `all` is refused too.
 */
export function selectModelSets(
  config: TelaModelsConfig,
  options: { names: readonly string[]; all?: boolean | undefined },
  defaults: readonly string[],
): string[] {
  const known = Object.keys(config.sets);
  if (options.all && options.names.length > 0) {
    throw new ConfigError('Name model sets or use --all, not both.');
  }
  if (options.all) return known;
  const names = options.names.length > 0 ? [...new Set(options.names)] : [...defaults];
  for (const name of names) {
    if (!Object.hasOwn(config.sets, name)) throw new ConfigError(`Unknown model set "${name}". Known: ${known.join(', ')}`);
  }
  return names;
}

/** One file of a set in the model folder: there at its size, missing, there at another size, or something that is not a file (never overwritten). */
export interface ModelFileState {
  file: ModelSetFile;
  target: string;
  state: 'present' | 'missing' | 'wrong-size' | 'not-a-file';
  /** The size of a file at another size. */
  actualSize?: number;
}

export interface ModelSetState {
  name: string;
  set: ModelSet;
  files: ModelFileState[];
  /** The files that exist at their size. */
  present: ModelFileState[];
  /** The files to download. */
  missing: ModelFileState[];
  /** Every file exists at its size (the invariant of AGG-ModelSet); a partly downloaded set is not installed. */
  installed: boolean;
  /** The bytes of the files that are missing. */
  missingBytes: number;
}

/** What the model folder holds at the place of one file of a set. */
export async function modelFileState(file: ModelSetFile, folder: string): Promise<ModelFileState> {
  const target = modelFileTarget(folder, file);
  const found = await stat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return undefined;
    throw error;
  });
  if (!found) return { file, target, state: 'missing' };
  if (!found.isFile()) return { file, target, state: 'not-a-file' };
  if (found.size === file.size) return { file, target, state: 'present' };
  return { file, target, state: 'wrong-size', actualSize: found.size };
}

/** What the model folder holds of a set. */
export async function modelSetState(name: string, set: ModelSet, folder: string): Promise<ModelSetState> {
  const files: ModelFileState[] = [];
  for (const file of set.files) files.push(await modelFileState(file, folder));
  const present = files.filter((entry) => entry.state === 'present');
  const missing = files.filter((entry) => entry.state === 'missing');
  return {
    name,
    set,
    files,
    present,
    missing,
    installed: present.length === files.length,
    missingBytes: missing.reduce((sum, entry) => sum + entry.file.size, 0),
  };
}

/** The distinct licences of a set's files, each with its page, in the order of the files (a set can span licences, HS-302). */
export function modelSetLicences(set: ModelSet): { license: string; url: string }[] {
  const seen = new Map<string, { license: string; url: string }>();
  for (const file of set.files) seen.set(`${file.license}\n${file.license_url}`, { license: file.license, url: file.license_url });
  return [...seen.values()];
}

/** The distinct source repositories of a set's files, in the order of the files. */
export function modelSetSources(set: ModelSet): string[] {
  return [...new Set(set.files.map((file) => file.repo))];
}

/** Bytes as gigabytes of 10^9, one decimal. */
export function formatGigabytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

/** The catalog's tela models that need each set (any of their operations `requires` it), each model once. */
export function modelSetNeeds(catalog: ModelsConfig['catalog']): Record<string, string[]> {
  const needs: Record<string, string[]> = {};
  for (const model of catalog) {
    if (model.provider !== 'tela') continue;
    for (const entry of Object.values(model.operations)) {
      for (const name of entry?.requires ?? []) {
        const list = (needs[name] ??= []);
        if (!list.includes(model.id)) list.push(model.id);
      }
    }
  }
  return needs;
}

/**
 * RM-ModelSets: one set as `tela install --list`, `tela status` and `doctor` read it – its files present and missing
 * (as `folder/name`), size, licences, sources, whether a file is gated, and the catalog models that need it.
 */
export interface ModelSetReading {
  set: string;
  label: string;
  installed: boolean;
  present: string[];
  missing: string[];
  /** Files at their place that are not the set's file (another size, or not a file). */
  odd: string[];
  size: number;
  missingBytes: number;
  licences: { license: string; url: string }[];
  sources: string[];
  gated: boolean;
  /** The repositories of the gated files: their pages are where the licence is accepted. */
  gatedSources: string[];
  neededBy: string[];
}

export function modelSetReading(state: ModelSetState, needs: Record<string, string[]>): ModelSetReading {
  const name = (entry: ModelFileState) => `${entry.file.folder}/${basename(entry.file.path)}`;
  return {
    set: state.name,
    label: state.set.label,
    installed: state.installed,
    present: state.present.map(name),
    missing: state.missing.map(name),
    odd: state.files.filter((entry) => entry.state === 'wrong-size' || entry.state === 'not-a-file').map(name),
    size: state.files.reduce((sum, entry) => sum + entry.file.size, 0),
    missingBytes: state.missingBytes,
    licences: modelSetLicences(state.set),
    sources: modelSetSources(state.set),
    gated: state.set.files.some((file) => file.gated),
    gatedSources: [...new Set(state.set.files.filter((file) => file.gated).map((file) => file.repo))],
    neededBy: needs[state.name] ?? [],
  };
}
