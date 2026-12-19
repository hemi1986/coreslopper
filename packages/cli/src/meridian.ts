import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  MERIDIAN_DEFAULT_GPU_ADAPTER,
  MERIDIAN_DIR_VARIABLE,
  MERIDIAN_GPU_ADAPTER_VARIABLE,
  MERIDIAN_INSTALL_FOLDER,
  MERIDIAN_PIN,
  MERIDIAN_REPOSITORY,
  ValidationError,
  isCpuDevice,
  isPinnedMeridianVersion,
  isWsl,
  meridianCpuAdvice,
  meridianDoctorFacts,
  meridianGpuEnvironment,
  meridianPythonPath,
  meridianVersionNumber,
  type MeridianDoctorFacts,
} from '@coreslopper/core';
import { updateEnvFile } from './publish-auth.js';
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
  /**
   * Called with every chunk the process writes, as it arrives. When it is given the result's `stdout` and `stderr`
   * stay empty: the caller has the output (a pass-through of a long render keeps no copy).
   */
  onOutput?: (stream: 'stdout' | 'stderr', chunk: Buffer) => void;
  /**
   * While the process runs, this process ignores SIGINT (the terminal sends it to the process too, and its last answer
   * would be lost with a dead reader) and hands SIGTERM and SIGHUP on to it. The handlers go when it ends.
   */
  relaySignals?: boolean;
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
    const { onOutput } = options;
    child.stdout.on('data', (chunk: Buffer) => (onOutput ? onOutput('stdout', chunk) : (stdout += chunk.toString('utf8'))));
    child.stderr.on('data', (chunk: Buffer) => (onOutput ? onOutput('stderr', chunk) : (stderr += chunk.toString('utf8'))));
    const relayed: [NodeJS.Signals, () => void][] = options.relaySignals
      ? [
          ['SIGINT', () => undefined],
          ['SIGTERM', () => void child.kill('SIGTERM')],
          ['SIGHUP', () => void child.kill('SIGHUP')],
        ]
      : [];
    for (const [signal, handler] of relayed) process.on(signal, handler);
    const release = (): void => {
      if (timer) clearTimeout(timer);
      for (const [signal, handler] of relayed) process.off(signal, handler);
    };
    child.on('error', (error) => {
      release();
      finish({ status: null, stdout, stderr, error: error.message });
    });
    child.on('close', (status) => {
      release();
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
  /** The workspace whose `.env` the calls read (`MERIDIAN_GPU_ADAPTER`). */
  root: string;
}

function installation(
  dir: string,
  source: MeridianInstallation['source'],
  platform: NodeJS.Platform,
  root: string,
): MeridianInstallation {
  return { dir, python: join(dir, ...meridianPythonPath(platform).split('/')), source, root: resolve(root) };
}

/** The value a variable has in the environment or, failing that, in the workspace's `.env`; empty counts as not set. */
function meridianSetting(root: string, name: string, env: NodeJS.ProcessEnv): string | undefined {
  const fromEnv = env[name]?.trim();
  if (fromEnv) return fromEnv;
  const file = join(root, '.env');
  if (!existsSync(file)) return undefined;
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = line.match(new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*?)\\s*$`));
      if (!match) continue;
      const value = match[1]!.replace(/^(['"])(.*)\1$/, '$2').trim();
      if (value) return value;
    }
  } catch {
    // An unreadable .env is reported by doctor; here the variable counts as not set.
  }
  return undefined;
}

/** The value `MERIDIAN_DIR` has in the environment or, failing that, in the workspace's `.env`. */
export function meridianDirSetting(root: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return meridianSetting(root, MERIDIAN_DIR_VARIABLE, env);
}

/** The environment Meridian runs with: under WSL it renders on the GPU the workspace names, not on the CPU. */
export function meridianEnvironment(root: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  if (!isWsl(env)) return env;
  return { ...env, ...meridianGpuEnvironment(env, meridianSetting(root, MERIDIAN_GPU_ADAPTER_VARIABLE, env)) };
}

/** Where Meridian is: the own checkout `MERIDIAN_DIR` names, else `.tools/meridian/`. Whether it is there is not checked. */
export function findMeridian(
  root: string,
  options: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {},
): MeridianInstallation {
  const platform = options.platform ?? process.platform;
  const own = meridianDirSetting(root, options.env);
  if (own) return installation(resolve(root, own), 'own', platform, root);
  return installation(join(resolve(root), ...MERIDIAN_INSTALL_FOLDER.split('/')), 'workspace', platform, root);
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
  /** The environment Meridian runs with, plus the GPU variables of `meridianEnvironment`; default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Where relative paths in the arguments resolve; default the installation's folder. */
  cwd?: string;
  timeoutMs?: number;
  /**
   * Called with what Meridian writes on stderr as it arrives – its progress (F1). The answer is read as before; a long
   * render shows the user that it works.
   */
  onProgress?: (text: string) => void;
  /** Ignore Ctrl-C here and hand it on to Meridian, which answers it with its last JSON line (`ProcessOptions.relaySignals`). */
  relaySignals?: boolean;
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
  const { onProgress } = options;
  // With a progress callback the process hands over its output as it comes and keeps no copy: collect it here.
  const streamed = { stdout: '', stderr: '' };
  const result = await run(target.python, [join(target.dir, 'studio.py'), ...args, '--json'], {
    cwd: options.cwd ?? target.dir,
    env: meridianEnvironment(target.root, options.env ?? process.env),
    timeoutMs: options.timeoutMs,
    ...(options.relaySignals ? { relaySignals: true } : {}),
    ...(onProgress
      ? {
          onOutput: (stream: 'stdout' | 'stderr', chunk: Buffer) => {
            streamed[stream] += chunk.toString('utf8');
            if (stream === 'stderr') onProgress(chunk.toString('utf8'));
          },
        }
      : {}),
  });
  if (result.error) return { exit: null, ok: false, data: {}, message: `Meridian did not start: ${result.error}` };
  result.stdout ||= streamed.stdout;
  result.stderr ||= streamed.stderr;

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
  /** Under WSL: `MERIDIAN_GPU_ADAPTER`, the part of the GPU's name Meridian renders on. */
  adapter?: string;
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

function factsOf(facts: MeridianDoctorFacts, folder: string, adapter?: string): MeridianFacts {
  return {
    version: MERIDIAN_PIN.tag,
    folder,
    device: facts.device,
    opengl: facts.opengl,
    ...(adapter ? { adapter } : {}),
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
  const existing = installation(target, 'workspace', platform, workspace);
  const env = deps.env ?? process.env;

  // Under WSL the doctor must run on the GPU the workspace names, so `.env` gets it first.
  let adapterChecked = false;
  const adapterFor = async (): Promise<string | undefined> => {
    if (!isWsl(env)) return undefined;
    if (!adapterChecked) {
      adapterChecked = true;
      if (!meridianSetting(workspace, MERIDIAN_GPU_ADAPTER_VARIABLE, env)) {
        const smi = await run('nvidia-smi', ['-L'], { env, timeoutMs: 15_000 });
        if (!smi.error && smi.status === 0) {
          await updateEnvFile({ [MERIDIAN_GPU_ADAPTER_VARIABLE]: MERIDIAN_DEFAULT_GPU_ADAPTER }, join(workspace, '.env'));
        }
      }
    }
    return meridianSetting(workspace, MERIDIAN_GPU_ADAPTER_VARIABLE, env);
  };

  if (existsSync(existing.python) && existsSync(join(target, 'studio.py'))) {
    await adapterFor();
    const facts = meridianDoctorFacts((await callMeridian(existing, ['doctor'], { run, env })).data);
    if (facts.ok && isPinnedMeridianVersion(facts.version)) return { kind: 'current', ...factsOf(facts, target, await adapterFor()) };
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

  const candidate = installation(staging, 'workspace', platform, workspace);
  const venv = await step('Creating the Python 3.12 environment', 'uv', ['venv', '--python', '3.12', join(staging, '.venv')], staging);
  if (venv) return fail(venv);
  const packages = await step('Installing Meridian\'s packages', 'uv', [
    'pip', 'install', '--python', candidate.python, '-r', join(staging, 'requirements.txt'),
  ], staging);
  if (packages) return fail(packages);

  log("→ Checking Meridian (doctor)");
  const adapter = await adapterFor();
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
  return { kind: 'installed', ...factsOf(facts, target, adapter) };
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
      return [`${head} – ${device}, ${opengl}`, ...(result.cpu ? [meridianCpuAdvice(result.device)] : [])];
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

/** How long Meridian's doctor may take before `status` and `doctor` call it not answering (ST-251). */
export const MERIDIAN_STATUS_TIMEOUT_MS = 60_000;

/** RM-MeridianStatus plus `dir`, the installation's folder. */
export interface MeridianStatus {
  installed: boolean;
  /** The version Meridian's doctor reported. */
  version?: string;
  pinnedVersion: string;
  /** `workspace`: `.tools/meridian/`; `own`: the checkout `MERIDIAN_DIR` names. */
  source: MeridianInstallation['source'];
  device?: string;
  openglVersion?: string;
  /** Meridian renders on the CPU: ready, but slow. */
  rendersOnCpu: boolean;
  ready: boolean;
  /** Why it is not ready. */
  reason?: string;
  dir: string;
}

export interface MeridianStatusDeps {
  run?: RunProcess;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  timeoutMs?: number;
}

/** Why there is no installation at `target` (no `studio.py` or no Python), or undefined when there is one. */
function meridianMissingReason(target: MeridianInstallation, platform?: NodeJS.Platform): string | undefined {
  if (existsSync(target.python) && existsSync(join(target.dir, 'studio.py'))) return undefined;
  return target.source === 'own'
    ? `${MERIDIAN_DIR_VARIABLE} names ${target.dir}, which holds no studio.py and ${meridianPythonPath(platform)}`
    : 'Meridian is not installed – run meridian install';
}

/**
 * RM-MeridianStatus: where Meridian is, and what its doctor says with the environment every other call has. The one
 * function `meridian status` and `doctor` ask; it never throws and starts no process when nothing is installed.
 */
export async function meridianStatus(root: string, deps: MeridianStatusDeps = {}): Promise<MeridianStatus> {
  const target = findMeridian(root, { env: deps.env, platform: deps.platform });
  const base = { pinnedVersion: meridianVersionNumber(MERIDIAN_PIN.tag), source: target.source, dir: target.dir };
  const missing = meridianMissingReason(target, deps.platform);
  if (missing) return { ...base, installed: false, rendersOnCpu: false, ready: false, reason: missing };
  const answer = await callMeridian(target, ['doctor'], {
    run: deps.run,
    env: deps.env,
    timeoutMs: deps.timeoutMs ?? MERIDIAN_STATUS_TIMEOUT_MS,
  });
  const facts = meridianDoctorFacts(answer.data);
  const silent = answer.exit === null && !answer.message?.startsWith('Meridian did not start');
  const reason = facts.ok
    ? undefined
    : silent
      ? 'Meridian did not answer'
      : ((!answer.ok ? answer.message : undefined) ?? facts.reason ?? "Meridian's doctor did not answer ok");
  return {
    ...base,
    installed: true,
    version: facts.version ? meridianVersionNumber(facts.version) : undefined,
    device: facts.device,
    openglVersion: facts.opengl,
    rendersOnCpu: isCpuDevice(facts.device),
    ready: facts.ok,
    ...(reason ? { reason } : {}),
  };
}

/** Whether an installation of the workspace is another version than the pinned one; an own checkout is not compared. */
export function meridianVersionDiffers(status: MeridianStatus): boolean {
  return status.installed && status.source === 'workspace' && status.version !== undefined && !isPinnedMeridianVersion(status.version);
}

/** The lines `meridian status` prints. */
export function meridianStatusLines(status: MeridianStatus): string[] {
  if (!status.installed) {
    return status.source === 'own' ? [status.reason!] : ['Meridian is not installed (optional, for 3D set worlds) – run meridian install'];
  }
  const source = status.source === 'own' ? `own checkout (${MERIDIAN_DIR_VARIABLE})` : MERIDIAN_INSTALL_FOLDER;
  const lines = [
    `Meridian ${status.version ?? 'version unknown'} (pinned ${status.pinnedVersion}), source ${source}: ${status.dir}`,
    `Device: ${status.device ?? 'unknown'} – OpenGL ${status.openglVersion ?? 'unknown'}`,
  ];
  if (status.rendersOnCpu) lines.push(meridianCpuAdvice(status.device));
  if (meridianVersionDiffers(status)) lines.push(`The installed version is not the pinned one – run meridian install`);
  lines.push(status.ready ? 'Ready' : `Not ready: ${status.reason}`);
  return lines;
}

/** The workspace's `meridian status [--json]`; it exits 0 in every state. */
export async function runMeridianStatus(
  root: string,
  options: { json?: boolean; log?: (line: string) => void } & MeridianStatusDeps = {},
): Promise<MeridianStatus> {
  const log = options.log ?? ((line: string) => console.log(line));
  const status = await meridianStatus(root, options);
  if (options.json) log(JSON.stringify(status, null, 2));
  else for (const line of meridianStatusLines(status)) log(line);
  return status;
}

/** Meridian's CoreSlopper adapter commands: they validate against the schemas of another coreslopper version (ADR 0075 decision 2). */
export const MERIDIAN_ADAPTER_COMMANDS: readonly string[] = ['slots', 'board', 'suggest', 'publish', 'handoff'];

/**
 * Meridian's own `run` hands its result off through the adapter when it gets `--stage-to` (research F17). argparse
 * accepts any unambiguous prefix of a long option, so every prefix of `--stage-to` from `--s` on is refused, with or
 * without `=value`: a prefix that is not unambiguous would only be an error for Meridian anyway.
 */
function handsOffToAdapter(command: string, args: string[]): boolean {
  if (command !== 'run') return false;
  return args.some((arg) => {
    const name = arg.split('=')[0]!;
    return name.length >= 3 && '--stage-to'.startsWith(name);
  });
}

export interface MeridianRunDeps {
  run?: RunProcess;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** Where Meridian runs, so that relative paths in the arguments mean what the user typed; default the current folder. */
  cwd?: string;
  /** Where Meridian's stdout and stderr go; default this process's own. */
  stdout?: (chunk: Buffer) => void;
  stderr?: (chunk: Buffer) => void;
}

/**
 * The workspace's `meridian run -- <args…>` (ST-252): Meridian's own command line with the installation, Python and GPU
 * environment of every other call. The arguments reach it as given (no shell, no `--json` added), its stdout and stderr
 * are written as they arrive, and the return value is its exit code (0, 2, 3, 130). Throws a `ValidationError`, and
 * starts nothing, when nothing is installed or the command belongs to Meridian's CoreSlopper adapter.
 */
export async function runMeridianCommand(root: string, args: string[], deps: MeridianRunDeps = {}): Promise<number> {
  const command = args.find((arg) => arg !== '--json');
  if (command === undefined) {
    throw new ValidationError('meridian run needs a Meridian command after --, for example: meridian run -- catalog --json');
  }
  if (MERIDIAN_ADAPTER_COMMANDS.includes(command) || handsOffToAdapter(command, args)) {
    throw new ValidationError("coreslopper does not use Meridian's CoreSlopper adapter (ADR 0075)");
  }
  const target = findMeridian(root, { env: deps.env, platform: deps.platform });
  const missing = meridianMissingReason(target, deps.platform);
  if (missing) throw new ValidationError(missing);

  const write = {
    stdout: deps.stdout ?? ((chunk: Buffer) => void process.stdout.write(chunk)),
    stderr: deps.stderr ?? ((chunk: Buffer) => void process.stderr.write(chunk)),
  };
  const result = await (deps.run ?? runProcess)(target.python, [join(target.dir, 'studio.py'), ...args], {
    cwd: deps.cwd ?? process.cwd(),
    env: meridianEnvironment(target.root, deps.env ?? process.env),
    onOutput: (stream, chunk) => write[stream](chunk),
    relaySignals: true,
  });
  if (result.error) throw new ValidationError(`Meridian did not start: ${result.error}`);
  if (result.status === null) throw new ValidationError('Meridian was stopped before it exited');
  return result.status;
}
