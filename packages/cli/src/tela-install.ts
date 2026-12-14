import { spawn } from 'node:child_process';
import { copyFile, link, mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  ConfigError,
  defaultModelSetNames,
  formatGigabytes,
  loadModelsConfig,
  loadTelaModels,
  repoRoot,
  modelSetLicences,
  modelSetSources,
  modelSetState,
  selectModelSets,
  telaModelFolder,
  type ModelSetFile,
  type ModelSetState,
} from '@coreslopper/core';

/**
 * `tela install` (CMD-InstallModelSet, ADR 0071): downloads the missing files of **Model Sets** from their source
 * repositories into the Tela model folder (`TELA_MODELS`), with the `hf` command and the user's own login. Tela
 * downloads no model file itself. Only missing files are downloaded; no model file is deleted or overwritten.
 */

/** One `hf download` of one file: the repository, the path in it, and the folder it is downloaded into. */
export interface HfDownload {
  repo: string;
  path: string;
  localDir: string;
}

export interface TelaInstallOptions {
  /** The model sets to install; empty = the sets the default tela models require. */
  names: readonly string[];
  /** Every set of `config/tela-models.yaml`. */
  all?: boolean;
  /** Show every selected set (or every set, without names) and download nothing. */
  list?: boolean;
  /** Print what a run would download and download nothing. */
  dryRun?: boolean;
}

export interface TelaInstallDeps {
  /** The workspace root, where `config/` lives. */
  root?: string;
  env?: Record<string, string | undefined>;
  runHf?: (download: HfDownload) => Promise<void>;
  /** Hard-links a staged file to its place; a seam for the disks a link cannot cross (`fs.link`). */
  linkFile?: (from: string, to: string) => Promise<void>;
  log?: (line: string) => void;
}

/** EVT-ModelSetInstalled: the data of one set this run installed. */
export interface InstalledModelSet {
  set: string;
  files: number;
  /** Bytes of the files this run downloaded. */
  size: number;
  licences: { license: string; url: string }[];
  sources: string[];
  modelFolder: string;
}

export interface TelaInstallResult {
  modelFolder: string;
  /** The selected sets as they were found, before any download. */
  sets: { set: string; installed: boolean; present: number; files: number }[];
  /** The sets this run downloaded files for. */
  installed: InstalledModelSet[];
}

/** `hf download <repo> <path> --local-dir <dir>`: progress goes to the terminal, the login is the user's own. */
export function hfDownload(download: HfDownload, env: Record<string, string | undefined> = process.env): Promise<void> {
  return new Promise<void>((done, fail) => {
    const child = spawn('hf', ['download', download.repo, download.path, '--local-dir', download.localDir], {
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
    child.on('error', (error) => fail(new ConfigError(`The hf command could not be started: ${error.message}`)));
    child.on('close', (code, signal) => {
      if (code === 0) done();
      else {
        const how = code === null ? `was stopped by ${signal ?? 'a signal'}` : `exited with code ${code}`;
        fail(new ConfigError(`hf download ${download.repo} ${download.path} ${how}.`));
      }
    });
  });
}

/** Where the files of a run are downloaded before they move to their folder; a hidden folder of the model folder, so the move stays on one disk. */
const STAGING = '.coreslopper-download';

const sourceOf = (file: ModelSetFile) => `${file.repo}: ${file.path}`;

function describeSet(state: ModelSetState): string[] {
  const total = state.files.reduce((sum, entry) => sum + entry.file.size, 0);
  const licences = modelSetLicences(state.set).map((licence) => `${licence.license} (${licence.url})`);
  const gated = state.set.files.some((file) => file.gated);
  const lines = [
    `${state.name}  ${state.installed ? 'installed' : 'not installed'}  ${state.present.length}/${state.files.length} files present  ${formatGigabytes(total)}${gated ? '  gated' : ''}`,
    `  ${state.set.label}`,
    `  Licence: ${licences.join('; ')}`,
    `  Source: ${modelSetSources(state.set).join(', ')}${gated ? ' (gated: accept the licence on the repository page, then hf auth login)' : ''}`,
  ];
  for (const entry of state.files) {
    const mark = entry.state === 'wrong-size' ? `other size (${entry.actualSize} bytes)` : entry.state === 'not-a-file' ? 'not a file' : entry.state;
    lines.push(`  - ${entry.file.folder}/${entry.file.path.split('/').at(-1)}  ${formatGigabytes(entry.file.size)}  ${mark}`);
  }
  return lines;
}

/**
 * Puts a downloaded file at its place without ever replacing a file that is there: a hard link (it fails with `EEXIST`
 * when the target exists), then the staged name goes. Where a link cannot be made – the folder is a link to another
 * disk (`EXDEV`), or the disk takes no links – the file is copied next to its place under a temporary name and linked
 * from there, and the staged copy goes after it.
 */
export async function placeModelFile(staged: string, target: string, linkFile: (from: string, to: string) => Promise<void> = link): Promise<void> {
  const taken = () => new ConfigError(`${target} appeared during the download; it is not overwritten.`);
  await mkdir(dirname(target), { recursive: true });
  try {
    await linkFile(staged, target);
    await rm(staged);
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken();
  }
  const part = join(dirname(target), `.${basename(target)}.${process.pid}.part`);
  try {
    await copyFile(staged, part);
    try {
      await linkFile(part, target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken();
      // The disk takes no links at all: a rename after a last check is the best this disk allows.
      if (await exists(target)) throw taken();
      await rename(part, target);
    }
  } finally {
    await rm(part, { force: true });
  }
  await rm(staged);
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(() => true, (error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  });
}

/** Installs, lists, or plans the model sets; see the file's comment. */
export async function telaInstall(options: TelaInstallOptions, deps: TelaInstallDeps = {}): Promise<TelaInstallResult> {
  const env = deps.env ?? process.env;
  const log = deps.log ?? console.log;
  const runHf = deps.runHf ?? ((download: HfDownload) => hfDownload(download, env));
  const root = deps.root ?? repoRoot();
  const modelFolder = telaModelFolder(env, undefined, root);
  const config = await loadTelaModels(root);

  // --list shows every set unless sets are named; a run without a name needs the catalog's default models.
  const names =
    options.list && options.names.length === 0 && !options.all
      ? Object.keys(config.sets)
      : selectModelSets(
          config,
          { names: options.names, all: options.all },
          defaultModelSetNames(options.names.length === 0 && !options.all ? (await loadModelsConfig(root)).catalog : []),
        );

  const states: ModelSetState[] = [];
  for (const name of names) states.push(await modelSetState(name, config.sets[name]!, modelFolder));
  const result: TelaInstallResult = {
    modelFolder,
    sets: states.map((state) => ({
      set: state.name,
      installed: state.installed,
      present: state.present.length,
      files: state.files.length,
    })),
    installed: [],
  };

  if (options.list) {
    log(`Model folder: ${modelFolder}`);
    for (const state of states) for (const line of describeSet(state)) log(line);
    return result;
  }

  // A file at another size is neither missing nor installed: it is the user's, and a download would overwrite it.
  const odd = states.flatMap((state) => state.files.filter((entry) => entry.state === 'wrong-size' || entry.state === 'not-a-file'));
  if (odd.length > 0) {
    throw new ConfigError(
      `${odd
        .map((entry) =>
          entry.state === 'not-a-file'
            ? `${entry.target} is not a file (a folder or something else is there)`
            : `${entry.target} exists at another size (${entry.actualSize} bytes, expected ${entry.file.size})`,
        )
        .join('; ')}. No model file is overwritten: move or delete it, then run this again.`,
    );
  }

  if (options.dryRun) {
    log(`Model folder: ${modelFolder}`);
    for (const state of states) {
      const { missing } = state;
      if (missing.length === 0) log(`${state.name}: installed, nothing to download.`);
      else {
        log(`${state.name}: would download ${missing.length} of ${state.files.length} files, ${formatGigabytes(state.missingBytes)}`);
        for (const entry of missing) log(`  - ${sourceOf(entry.file)} -> ${entry.file.folder}/  ${formatGigabytes(entry.file.size)}`);
      }
    }
    return result;
  }

  const staging = join(modelFolder, STAGING);
  for (const state of states) {
    const { missing } = state;
    if (missing.length === 0) {
      log(`${state.name}: installed, nothing to download.`);
      continue;
    }
    log(`${state.name}: ${state.set.label}`);
    for (const licence of modelSetLicences(state.set)) log(`  Licence: ${licence.license} – ${licence.url}`);
    log(`  Source: ${modelSetSources(state.set).join(', ')}`);
    log(`Downloading ${missing.length} of ${state.files.length} files, ${formatGigabytes(state.missingBytes)}, into ${modelFolder}`);
    for (const entry of missing) {
      const { file } = entry;
      log(`  ${sourceOf(file)}`);
      await runHf({ repo: file.repo, path: file.path, localDir: staging });
      const staged = join(staging, file.path);
      const arrived = await stat(staged).catch(() => undefined);
      if (arrived?.size !== file.size) {
        throw new ConfigError(
          `${file.repo}: ${file.path} did not arrive at ${file.size} bytes (${arrived ? `${arrived.size} bytes` : 'no file'}); nothing was moved into ${modelFolder}.`,
        );
      }
      await placeModelFile(staged, entry.target, deps.linkFile);
    }
    result.installed.push({
      set: state.name,
      files: missing.length,
      size: state.missingBytes,
      licences: modelSetLicences(state.set),
      sources: modelSetSources(state.set),
      modelFolder,
    });
    log(`${state.name}: installed.`);
  }
  // A run that failed keeps its staging folder: `hf` resumes a partial download from it.
  await rm(staging, { recursive: true, force: true });
  return result;
}
