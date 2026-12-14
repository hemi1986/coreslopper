import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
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
 * it); any other relative path would land in the workspace, and a folder that is the workspace root or inside it is
 * refused too. `home` is the `HOME` of the env, else the computer's.
 */
export function telaModelFolder(
  env: Record<string, string | undefined> = process.env,
  home: string = env.HOME?.trim() || homedir(),
  workspaceRoot?: string,
): string {
  const value = env.TELA_MODELS?.trim();
  if (!value) return resolve(join(home, '.tela', 'models'));
  let folder: string;
  if (value === '~' || value.startsWith('~/')) folder = resolve(join(home, value.slice(1)));
  else if (isAbsolute(value)) folder = resolve(value);
  else {
    throw new ConfigError(
      `TELA_MODELS "${value}" is a relative path, which would put the model files into the workspace. Use an absolute path or one that starts with ~/ (the default is ~/.tela/models).`,
    );
  }
  if (workspaceRoot) {
    const root = resolve(workspaceRoot);
    if (folder === root || folder.startsWith(root.endsWith(sep) ? root : root + sep)) {
      throw new ConfigError(
        `TELA_MODELS "${value}" is ${folder}, inside the workspace ${root}. Model files never enter the workspace: set TELA_MODELS to a folder outside it (the default is ~/.tela/models).`,
      );
    }
  }
  return folder;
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
