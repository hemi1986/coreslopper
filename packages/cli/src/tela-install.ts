import { spawn } from 'node:child_process';
import { copyFile, link, mkdir, rename, rm, rmdir, stat, statfs } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
  ConfigError,
  defaultModelSetNames,
  formatGigabytes,
  loadModelsConfig,
  loadTelaModels,
  repoRoot,
  modelFileState,
  modelSetLicences,
  modelSetSources,
  modelSetState,
  selectModelSets,
  telaModelFolder,
  modelSetNeeds,
  modelSetReading,
  type ModelSetReading,
  refuseModelFolderInWorkspace,
  type ModelSetFile,
  type ModelSetState,
} from '@coreslopper/core';
import { acquireHolderLock } from './file-lock.js';
import { processAlive } from './gpu-server.js';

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
  /** Whether the `hf` command is there (`hf version` starts). */
  hfPresent?: () => Promise<boolean>;
  /** Whether the user's `hf` login may download a file of a repository (a gated repository asks for its licence first). */
  hfCanRead?: (repo: string, path: string) => Promise<boolean>;
  /** The free space of the disk a folder is on (the folder may not exist yet). */
  freeBytes?: (folder: string) => Promise<number | FreeSpace>;
  /** Hard-links a staged file to its place; a seam for the disks a link cannot cross (`fs.link`). */
  linkFile?: (from: string, to: string) => Promise<void>;
  log?: (line: string) => void;
}

/** EVT-ModelSetInstalled: the data of one set this run installed. */
export interface InstalledModelSet {
  set: string;
  /** The set's files, as `folder/name`. */
  files: string[];
  /** Bytes of the set's files. */
  size: number;
  /** What this run downloaded of it: the files already there are not counted. */
  downloaded: { files: number; size: number };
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
  /** `--list`: every listed set as RM-ModelSets reads it. */
  readings?: ModelSetReading[];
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

/** `hf version`: false when the command is not on the `PATH`. */
export function hfPresent(env: Record<string, string | undefined> = process.env): Promise<boolean> {
  return new Promise<boolean>((done) => {
    const child = spawn('hf', ['version'], { stdio: 'ignore', env: { ...process.env, ...env } });
    child.on('error', () => done(false));
    child.on('close', () => done(true));
  });
}

/** What `hf` prints when the login may not read a gated repository. */
const ACCESS_DENIED = /requires approval|gated|access denied|401|403/i;

/**
 * `hf download <repo> <path> --dry-run`: downloads nothing, but asks the Hub for the file with the user's login. False
 * when the Hub refuses the login (a gated repository whose licence was not accepted, or no login); any other failure
 * (no network) is an error of its own.
 */
export function hfCanRead(repo: string, path: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  return new Promise<boolean>((done, fail) => {
    const child = spawn('hf', ['download', repo, path, '--dry-run', '--local-dir', join(tmpdir(), 'coreslopper-hf-check')], {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, ...env },
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => void (stderr += chunk.toString()));
    child.on('error', (error) => fail(new ConfigError(`The hf command could not be started: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) done(true);
      else if (ACCESS_DENIED.test(stderr)) done(false);
      else fail(new ConfigError(`hf could not check ${repo}: ${stderr.trim().split('\n').at(-1) || `exit code ${code}`}`));
    });
  });
}

/** The free bytes of the disk of the nearest existing folder of `folder`. */
async function statfsFree(folder: string): Promise<number> {
  for (let current = folder; ; current = dirname(current)) {
    try {
      const info = await statfs(current);
      return info.bavail * info.bsize;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(current) === current) throw error;
    }
  }
}

/** The free space a download into `folder` may use, and where it was read when that is not obvious. */
export interface FreeSpace {
  bytes: number;
  /** Set when the space is the smaller of two disks (WSL: the Linux disk and the Windows drive that holds it). */
  detail?: string;
}

/**
 * The free space of the model folder's disk. Under WSL a folder outside `/mnt/` lies on a virtual disk that grows
 * inside a file on the Windows drive (`C:` by default), so the smaller of the two counts: the virtual disk may report
 * far more than the drive behind it has.
 */
export async function freeBytes(folder: string, env: Record<string, string | undefined> = process.env): Promise<FreeSpace> {
  const own = await statfsFree(folder);
  const wsl = Boolean(env.WSL_DISTRO_NAME) || (await stat('/proc/sys/fs/binfmt_misc/WSLInterop').then(() => true, () => false));
  if (!wsl || folder.startsWith('/mnt/')) return { bytes: own };
  const host = await statfsFree('/mnt/c').catch(() => undefined);
  if (host === undefined || host >= own) return { bytes: own };
  return { bytes: host, detail: `${Math.floor(own / 1e9)} GB free on the Linux disk, ${Math.floor(host / 1e9)} GB on C:, which holds it` };
}

/** The space a run keeps free on top of the files: 1 GB. */
const SPARE_BYTES = 1e9;

/**
 * Where files are downloaded before they move to their folder: a hidden folder of the model folder, one subfolder per
 * file (named by repository and path, so a later run finds the partial download of the same file and `hf` resumes it).
 * A run removes only the subfolders of the files it placed.
 */
const STAGING = '.coreslopper-download';

/** The lock a run holds in the model folder: two runs on one folder would write the same partial downloads. */
const LOCK = '.coreslopper-install.lock';

/** A download that takes longer than this without ending counts as dead (the lock is taken over). */
const LOCK_STALE_MS = 24 * 60 * 60 * 1000;

const stagingFolder = (modelFolder: string, file: ModelSetFile) =>
  join(modelFolder, STAGING, `${file.repo}/${file.path}`.replace(/[^A-Za-z0-9.-]+/g, '_'));

const sourceOf = (file: ModelSetFile) => `${file.repo}: ${file.path}`;

export function describeSet(state: ModelSetState, neededBy: readonly string[] = []): string[] {
  const total = state.files.reduce((sum, entry) => sum + entry.file.size, 0);
  const licences = modelSetLicences(state.set).map((licence) => `${licence.license} (${licence.url})`);
  const gated = state.set.files.some((file) => file.gated);
  const lines = [
    `${state.name}  ${state.installed ? 'installed' : 'not installed'}  ${state.present.length}/${state.files.length} files present  ${formatGigabytes(total)}${gated ? '  gated' : ''}`,
    `  ${state.set.label}`,
    `  Licence: ${licences.join('; ')}`,
    `  Source: ${modelSetSources(state.set).join(', ')}${gated ? ' (gated: accept the licence on the repository page, then hf auth login)' : ''}`,
    ...(neededBy.length ? [`  Needed by: ${neededBy.join(', ')}`] : []),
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
  let linked = false;
  try {
    await linkFile(staged, target);
    linked = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw taken();
  }
  if (linked) {
    await rm(staged);
    return;
  }
  // A fixed name: a copy a killed run left behind is this command's own, and the next run replaces it.
  const part = join(dirname(target), `.${basename(target)}.coreslopper-part`);
  try {
    await rm(part, { force: true });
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
  const modelFolder = telaModelFolder(env);
  await refuseModelFolderInWorkspace(modelFolder, root);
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
    const needs = modelSetNeeds((await loadModelsConfig(root)).catalog);
    result.readings = states.map((state) => modelSetReading(state, needs));
    log(`Model folder: ${modelFolder}`);
    for (const state of states) for (const line of describeSet(state, needs[state.name])) log(line);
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

  if (states.every((state) => state.missing.length === 0)) {
    for (const state of states) log(`${state.name}: installed, nothing to download.`);
    return result;
  }

  // CMD-InstallModelSet's refusals (EVT-ModelSetInstallRefused), all before the first download.
  const toDownload = states.filter((state) => state.missing.length > 0);
  if (!(await (deps.hfPresent ?? (() => hfPresent(env)))())) {
    throw new ConfigError('The hf command is missing. Install it with: pip install -U huggingface_hub');
  }
  const canRead = deps.hfCanRead ?? ((repo: string, path: string) => hfCanRead(repo, path, env));
  for (const state of toDownload) {
    const checked = new Set<string>();
    for (const { file } of state.missing) {
      if (!file.gated || checked.has(file.repo)) continue;
      checked.add(file.repo);
      if (!(await canRead(file.repo, file.path))) {
        throw new ConfigError(
          `"${state.name}" comes from a gated repository. Accept its licence at https://huggingface.co/${file.repo}, log in with hf auth login, and run this again.`,
        );
      }
    }
  }
  // A file two sets share is counted once.
  const needed = new Map(toDownload.flatMap((state) => state.missing.map((entry) => [entry.target, entry.file.size] as const)));
  const neededBytes = [...needed.values()].reduce((sum, size) => sum + size, 0) + SPARE_BYTES;
  const space = await (deps.freeBytes ?? ((folder: string) => freeBytes(folder, env)))(modelFolder);
  const free = typeof space === 'number' ? { bytes: space } : space;
  if (free.bytes < neededBytes) {
    throw new ConfigError(
      `Not enough disk space in ${modelFolder}: ${Math.ceil(neededBytes / 1e9)} GB needed, ${Math.floor(free.bytes / 1e9)} GB free.${free.detail ? ` (${free.detail}.)` : ''}`,
    );
  }

  const release = await acquireHolderLock(join(modelFolder, LOCK), { staleMs: LOCK_STALE_MS, alive: processAlive, host: hostname() });
  if (!release) {
    throw new ConfigError(`Another tela install is running on ${modelFolder} (lock file ${join(modelFolder, LOCK)}). Wait until it ends, then run this again.`);
  }
  try {
    for (const planned of states) {
      // Another set of this run may have placed a file this one shares since the states were read: read again.
      const state = await modelSetState(planned.name, planned.set, modelFolder);
      const odd = state.files.find((entry) => entry.state === 'wrong-size' || entry.state === 'not-a-file');
      if (odd) throw new ConfigError(`${odd.target} appeared during the run and is not the file of ${state.name}; it is not overwritten.`);
      if (state.missing.length === 0) {
        log(`${state.name}: installed, nothing to download.`);
        continue;
      }
      log(`${state.name}: ${state.set.label}`);
      for (const licence of modelSetLicences(state.set)) log(`  Licence: ${licence.license} – ${licence.url}`);
      log(`  Source: ${modelSetSources(state.set).join(', ')}`);
      log(`Downloading ${state.missing.length} of ${state.files.length} files, ${formatGigabytes(state.missingBytes)}, into ${modelFolder}`);
      const downloaded = { files: 0, size: 0 };
      for (const { file } of state.missing) {
        // Two files of one run can share a place (the same VAE in two sets): what is there at its size is not downloaded again.
        const now = await modelFileState(file, modelFolder);
        if (now.state === 'present') continue;
        if (now.state !== 'missing') throw new ConfigError(`${now.target} appeared during the run and is not the file of ${state.name}; it is not overwritten.`);
        log(`  ${sourceOf(file)}`);
        const localDir = stagingFolder(modelFolder, file);
        try {
          await runHf({ repo: file.repo, path: file.path, localDir });
        } catch (error) {
          // The files that arrived stay; the next run continues with the rest (a partial download resumes).
          const still = (await modelSetState(state.name, state.set, modelFolder)).missing.map((entry) => sourceOf(entry.file));
          throw new ConfigError(
            `${(error as Error).message} ${state.name} is not installed; still missing: ${still.join(', ')}. Run tela install again to continue.`,
          );
        }
        const staged = join(localDir, file.path);
        const arrived = await stat(staged).catch(() => undefined);
        if (arrived?.size !== file.size) {
          throw new ConfigError(
            `${file.repo}: ${file.path} did not arrive at ${file.size} bytes (${arrived ? `${arrived.size} bytes` : 'no file'}); nothing was moved into ${modelFolder}.`,
          );
        }
        await placeModelFile(staged, now.target, deps.linkFile);
        // The file's own staging folder goes with it; other partial downloads stay for their runs to resume.
        await rm(localDir, { recursive: true, force: true });
        downloaded.files += 1;
        downloaded.size += file.size;
      }
      result.installed.push({
        set: state.name,
        files: state.files.map((entry) => `${entry.file.folder}/${basename(entry.file.path)}`),
        size: state.files.reduce((sum, entry) => sum + entry.file.size, 0),
        downloaded,
        licences: modelSetLicences(state.set),
        sources: modelSetSources(state.set),
        modelFolder,
      });
      log(`${state.name}: installed.`);
    }
    // The staging folder goes when no partial download is left in it.
    await rmdir(join(modelFolder, STAGING)).catch(() => undefined);
  } finally {
    await release();
  }
  return result;
}
