import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  MERIDIAN_DIR_VARIABLE,
  MERIDIAN_INSTALL_FOLDER,
  MERIDIAN_PIN,
  MERIDIAN_REPOSITORY,
  ValidationError,
  isCpuDevice,
  isPinnedMeridianVersion,
  meridianDoctorFacts,
  meridianPythonPath,
  type MeridianDoctorFacts,
} from '@coreslopper/core';
import { detectTools } from './tools.js';

/**
 * Every call of Meridian goes through this module (ADR 0075 decision 2): it finds the installation, runs
 * `studio.py <args> --json` with the Python of its own environment and without a shell, and reads the one JSON object
 * on stdout (docs/research/meridian-studio.md F1). `installMeridian` is CMD-InstallMeridian.
 */

export interface ProcessResult {
  /** The exit code; null when the process was killed or never started. */
  status: number | null;
  stdout: string;
  stderr: string;
  /** Why the process did not start (a missing command). */
  error?: string;
}

export interface ProcessOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/** Runs a command with an argument list and no shell; the tests replace it. */
export type RunProcess = (command: string, args: string[], options?: ProcessOptions) => Promise<ProcessResult>;

export const runProcess: RunProcess = (command, args, options = {}) =>
  new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result: ProcessResult): void => {
      if (settled) return;
      settled = true;
      resolvePromise(result);
    };
    const child = spawn(command, args, { cwd: options.cwd, env: options.env ?? process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = options.timeoutMs ? setTimeout(() => child.kill('SIGKILL'), options.timeoutMs) : undefined;
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      finish({ status: null, stdout, stderr, error: error.message });
    });
    child.on('close', (status) => {
      if (timer) clearTimeout(timer);
      finish({ status, stdout, stderr });
    });
  });

export interface MeridianInstallation {
  /** The folder that holds `studio.py`. */
  dir: string;
  /** The Python of its environment. */
  python: string;
  /** `workspace`: `.tools/meridian/`; `own`: the checkout `MERIDIAN_DIR` names. */
  source: 'workspace' | 'own';
}

function installation(dir: string, source: MeridianInstallation['source'], platform: NodeJS.Platform): MeridianInstallation {
  return { dir, python: join(dir, ...meridianPythonPath(platform).split('/')), source };
}

/** The value `MERIDIAN_DIR` has in the environment or, failing that, in the workspace's `.env`. */
export function meridianDirSetting(root: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const fromEnv = env[MERIDIAN_DIR_VARIABLE]?.trim();
  if (fromEnv) return fromEnv;
  const file = join(root, '.env');
  if (!existsSync(file)) return undefined;
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(new RegExp(`^\\s*(?:export\\s+)?${MERIDIAN_DIR_VARIABLE}\\s*=\\s*(.*?)\\s*$`));
      if (!match) continue;
      const value = match[1]!.replace(/^(['"])(.*)\1$/, '$2').trim();
      if (value) return value;
    }
  } catch {
    // An unreadable .env is reported by doctor; here the variable counts as not set.
  }
  return undefined;
}

/** Where Meridian is: the own checkout `MERIDIAN_DIR` names, else `.tools/meridian/`. Whether it is there is not checked. */
export function findMeridian(
  root: string,
  options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {},
): MeridianInstallation {
  const platform = options.platform ?? process.platform;
  const own = meridianDirSetting(root, options.env);
  if (own) return installation(resolve(root, own), 'own', platform);
  return installation(join(resolve(root), ...MERIDIAN_INSTALL_FOLDER.split('/')), 'workspace', platform);
}

export interface MeridianAnswer {
  /** The exit code: 0 executed, 2 an error, 3 a negative check; null when Meridian did not run. */
  exit: number | null;
  /** Exit 0 and the answer does not say `ok: false`. */
  ok: boolean;
  /** The JSON object Meridian printed; empty when it printed none. */
  data: Record<string, unknown>;
  /** Why it is not ok: Meridian's `message`, else what went wrong. */
  message?: string;
}

export interface MeridianCallOptions {
  run?: RunProcess;
  /** The environment Meridian runs with; default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Where relative paths in the arguments resolve; default the installation's folder. */
  cwd?: string;
  timeoutMs?: number;
}

function tail(text: string, lines = 3): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-lines)
    .join(' | ');
}

/** Run `studio.py <args> --json` of an installation and read its answer. */
export async function callMeridian(
  target: MeridianInstallation,
  args: string[],
  options: MeridianCallOptions = {},
): Promise<MeridianAnswer> {
  const run = options.run ?? runProcess;
  const result = await run(target.python, [join(target.dir, 'studio.py'), ...args, '--json'], {
    cwd: options.cwd ?? target.dir,
    env: options.env ?? process.env,
    timeoutMs: options.timeoutMs,
  });
  if (result.error) return { exit: null, ok: false, data: {}, message: `Meridian did not start: ${result.error}` };

  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(result.stdout.trim());
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    // No JSON: reported below with what Meridian wrote on stderr.
  }
  const answered = Object.keys(data).length > 0;
  const ok = result.status === 0 && answered && data.ok !== false;
  if (ok) return { exit: result.status, ok, data };
  const message =
    (typeof data.message === 'string' && data.message.trim()) ||
    (typeof data.error === 'string' && data.error.trim()) ||
    (answered ? `Meridian answered with exit ${result.status}` : `Meridian answered no JSON (exit ${result.status}): ${tail(result.stderr) || 'no output'}`);
  return { exit: result.status, ok, data, message };
}

export interface MeridianInstallDeps {
  run?: RunProcess;
  /** Whether git and uv are there; default `detectTools`. */
  tools?: () => { git: boolean; uv: boolean };
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  log?: (line: string) => void;
}

export interface MeridianFacts {
  version: string;
  folder: string;
  device?: string;
  opengl?: string;
  /** Meridian renders on the CPU: ready, but slow. */
  cpu: boolean;
}

export type MeridianInstallResult =
  /** EVT-MeridianInstalled */
  | ({ kind: 'installed' } & MeridianFacts)
  /** The pinned version is installed and ready; nothing was downloaded. */
  | ({ kind: 'current' } & MeridianFacts)
  /** MERIDIAN_DIR names an own checkout: nothing is installed (EVT-MeridianInstallRefused names it as a reason). */
  | { kind: 'own'; folder: string }
  /** EVT-MeridianInstallRefused: an earlier installation is as it was. */
  | { kind: 'refused'; reason: string };

function refused(reason: string): MeridianInstallResult {
  return { kind: 'refused', reason };
}

function factsOf(facts: MeridianDoctorFacts, folder: string): MeridianFacts {
  return {
    version: MERIDIAN_PIN.tag,
    folder,
    device: facts.device,
    opengl: facts.opengl,
    cpu: isCpuDevice(facts.device),
  };
}

/**
 * CMD-InstallMeridian: clone the pinned tag beside `.tools/meridian/`, check its commit, build the Python 3.12
 * environment with uv, run Meridian's doctor, and only then put the folder in place. An earlier installation is
 * replaced only by one that answered ok; a failure leaves it as it was.
 */
export async function installMeridian(root: string, deps: MeridianInstallDeps = {}): Promise<MeridianInstallResult> {
  const run = deps.run ?? runProcess;
  const platform = deps.platform ?? process.platform;
  const log = deps.log ?? ((line: string) => console.log(line));
  const workspace = resolve(root);

  const own = meridianDirSetting(workspace, deps.env);
  if (own) return { kind: 'own', folder: resolve(workspace, own) };

  const tools = (deps.tools ?? (() => {
    const checks = detectTools(workspace);
    const has = (id: string): boolean => checks.some((check) => check.id === id && check.ok);
    return { git: has('git'), uv: has('uv') };
  }))();
  if (!tools.git || !tools.uv) {
    // `init --install-tools` installs uv, not git.
    const hint = !tools.git && !tools.uv
      ? 'install git yourself and run init --install-tools for uv'
      : tools.git ? 'run init --install-tools' : 'install git yourself';
    return refused(`meridian install needs ${[tools.git ? '' : 'git', tools.uv ? '' : 'uv'].filter(Boolean).join(' and ')} – ${hint}`);
  }
  if (platform === 'darwin') return refused('Meridian needs OpenGL 4.3, which macOS does not have');

  const toolsDir = join(workspace, '.tools');
  const target = join(workspace, ...MERIDIAN_INSTALL_FOLDER.split('/'));
  const staging = `${target}.installing`;
  const previous = `${target}.previous`;
  const existing = installation(target, 'workspace', platform);
  const env = deps.env ?? process.env;

  if (existsSync(existing.python) && existsSync(join(target, 'studio.py'))) {
    const facts = meridianDoctorFacts((await callMeridian(existing, ['doctor'], { run, env })).data);
    if (facts.ok && isPinnedMeridianVersion(facts.version)) return { kind: 'current', ...factsOf(facts, target) };
  }

  await mkdir(toolsDir, { recursive: true });
  await rm(staging, { recursive: true, force: true });
  await rm(previous, { recursive: true, force: true });
  const stepEnv = { ...env, GIT_TERMINAL_PROMPT: '0' };

  const fail = async (reason: string): Promise<MeridianInstallResult> => {
    await rm(staging, { recursive: true, force: true });
    return refused(reason);
  };
  const step = async (label: string, command: string, args: string[], cwd?: string): Promise<string | undefined> => {
    log(`→ ${label}`);
    const result = await run(command, args, { cwd, env: stepEnv });
    if (result.error) return `${label} failed: ${result.error}`;
    if (result.status !== 0) return `${label} failed (exit ${result.status}): ${tail(result.stderr) || 'no output'}`;
    return undefined;
  };

  const cloned = await step(`Downloading Meridian ${MERIDIAN_PIN.tag}`, 'git', [
    'clone', '--quiet', '--depth', '1', '--branch', MERIDIAN_PIN.tag, MERIDIAN_REPOSITORY, staging,
  ]);
  if (cloned) return fail(cloned);

  const head = await run('git', ['-C', staging, 'rev-parse', 'HEAD'], { env: stepEnv });
  const commit = head.status === 0 ? head.stdout.trim() : '';
  if (commit !== MERIDIAN_PIN.commit) {
    return fail(
      `Meridian ${MERIDIAN_PIN.tag} was downloaded at commit ${commit || 'unknown'}, but this workflow pins commit ${MERIDIAN_PIN.commit}; it is not installed`,
    );
  }
  if (!existsSync(join(staging, 'requirements.txt')) || !existsSync(join(staging, 'studio.py'))) {
    return fail(`Meridian ${MERIDIAN_PIN.tag} has no studio.py and requirements.txt; it is not installed`);
  }

  const candidate = installation(staging, 'workspace', platform);
  const venv = await step('Creating the Python 3.12 environment', 'uv', ['venv', '--python', '3.12', join(staging, '.venv')], staging);
  if (venv) return fail(venv);
  const packages = await step('Installing Meridian\'s packages', 'uv', [
    'pip', 'install', '--python', candidate.python, '-r', join(staging, 'requirements.txt'),
  ], staging);
  if (packages) return fail(packages);

  log("→ Checking Meridian (doctor)");
  const answer = await callMeridian(candidate, ['doctor'], { run, env });
  const facts = meridianDoctorFacts(answer.data);
  if (!answer.ok || !facts.ok) return fail(facts.reason ?? answer.message ?? "Meridian's doctor did not answer ok");

  const hadEarlier = existsSync(target);
  try {
    if (hadEarlier) await rename(target, previous);
    await rename(staging, target);
  } catch (error) {
    if (hadEarlier && !existsSync(target) && existsSync(previous)) await rename(previous, target).catch(() => undefined);
    return fail(`Meridian could not be moved into ${MERIDIAN_INSTALL_FOLDER}: ${error instanceof Error ? error.message : String(error)}`);
  }
  await rm(previous, { recursive: true, force: true });
  return { kind: 'installed', ...factsOf(facts, target) };
}

/** The lines the command prints for a result. */
export function meridianInstallLines(result: MeridianInstallResult, root: string): string[] {
  const here = (folder: string): string => folder.replace(`${resolve(root)}/`, '');
  switch (result.kind) {
    case 'own':
      return [`${MERIDIAN_DIR_VARIABLE} names ${result.folder}: the checkout of ${MERIDIAN_DIR_VARIABLE} is used as it is, nothing is installed.`];
    case 'refused':
      return [result.reason];
    case 'current':
    case 'installed': {
      const device = result.device ? `device ${result.device}${result.cpu ? ' (the CPU – renders are slow)' : ''}` : 'device unknown';
      const opengl = result.opengl ? `OpenGL ${result.opengl}` : 'OpenGL unknown';
      const head = result.kind === 'current' ? `Meridian ${result.version} is installed` : `✔ Meridian ${result.version} installed in ${here(result.folder)}`;
      return [`${head} – ${device}, ${opengl}`];
    }
  }
}

/** The workspace's `meridian install`; a refusal is an error (exit 1), an own checkout is not. */
export async function runMeridianInstall(root: string, deps: MeridianInstallDeps = {}): Promise<MeridianInstallResult> {
  const result = await installMeridian(root, deps);
  const log = deps.log ?? ((line: string) => console.log(line));
  if (result.kind === 'refused') throw new ValidationError(result.reason);
  for (const line of meridianInstallLines(result, root)) log(line);
  return result;
}
