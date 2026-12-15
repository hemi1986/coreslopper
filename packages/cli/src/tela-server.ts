import { execFile, spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { relative } from 'node:path';
import {
  autoVramBudget,
  compareVersions,
  ConfigError,
  isLoopbackHost,
  loadModelsConfig,
  parseTelaVersion,
  TELA_MINIMUM_VERSION,
  TelaServerRecordSchema,
  telaServerPaths,
  telaSettings,
  telaStartModel,
  type TelaServerRecord,
  type TelaStartModel,
  type TelaSettings,
} from '@coreslopper/core';
import { findTelaBinary, redactSecrets } from '@coreslopper/providers';
import { acquireHolderLock } from './file-lock.js';
import { processAlive } from './gpu-server.js';
import { appendEvents } from './production-watch.js';

/**
 * `tela start` (CMD-StartTela, AGG-TelaServer, ADR 0071): start the one Tela server a workspace manages, on the
 * loopback address of `TELA_URL`, with the checkpoint, text encoder and LoRA of the model that needs it and a GPU
 * memory budget; record it in `.cache/tela/server.json`; return once its readiness check answers. A server that
 * already answers is used as it is. A Tela on another host is the user's: it is never started here.
 */

/**
 * Why a start was refused: the Tela is too old (`version`), the port is taken by another program (`port`), the health
 * check got no answer (`no-answer`), the server was not ready in time (`timeout`), its GPU memory check failed or could
 * not be derived (`gpu-memory`), the server stopped before it was ready (`exited`), or this workspace already manages
 * a server or a start (`managed`).
 */
export type TelaStartRefusal = 'version' | 'port' | 'no-answer' | 'timeout' | 'gpu-memory' | 'exited' | 'managed';

/** EVT-TelaStartRefused. The message is what the user reads; a missing binary or an invalid setting is a `ConfigError`. */
export class TelaStartRefused extends Error {
  constructor(
    message: string,
    readonly reason: TelaStartRefusal,
    readonly installedVersion?: string,
    readonly neededVersion?: string,
  ) {
    super(message);
    this.name = 'TelaStartRefused';
  }
}

export interface TelaLaunch {
  bin: string;
  args: string[];
  /** The environment of the server: what it needs, not the workspace's other secrets. */
  env: Record<string, string | undefined>;
  /** The server's output goes here, replacing the log of an earlier start. */
  logPath: string;
}

/** What `startTela` needs from outside the process; every field has the real thing as its default. */
export interface TelaStartDeps {
  fetchImpl?: typeof fetch;
  /** The executable of `TELA_BIN`, or undefined when there is none. */
  findBinary?: (env: NodeJS.ProcessEnv, bin: string) => string | undefined;
  /** The output of `tela --version`. */
  runVersion?: (bin: string, env: NodeJS.ProcessEnv) => Promise<string>;
  /** The GPU's total memory in MB, or undefined when it cannot be read. */
  readGpuMemory?: (bin: string, env: NodeJS.ProcessEnv) => Promise<number | undefined>;
  /** Start the server detached, so it outlives the command. */
  spawnServer?: (launch: TelaLaunch) => { pid: number };
  stopServer?: (pid: number) => Promise<void>;
  isAlive?: (pid: number) => boolean;
  /** Whether a live process is a Tela (its command line): a recorded pid may have been reused after a reboot. */
  isTelaProcess?: (pid: number) => Promise<boolean>;
  /** Whether nothing listens on the port: the way to tell a free port that drops connections from a busy server. */
  portFree?: (host: string, port: number) => Promise<boolean>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** The home folder for `TELA_MODELS`'s default. */
  home?: string;
}

export interface TelaStartOptions {
  root: string;
  /** The workspace's environment (`.env` is already loaded into the process). */
  env: NodeJS.ProcessEnv;
  /** A tela model of the catalog whose files the server starts with; default `minimax-h3`. */
  model?: string;
  /** The start settings themselves, in place of `model`: what a generation's item needs (ST-185). */
  start?: TelaStartModel;
  /** EVT-TelaStarted's "Started for"; `generation` is the tela provider's start (ST-185). */
  startedFor?: TelaServerRecord['startedFor'];
  deps?: TelaStartDeps;
  log?: (line: string) => void;
}

export interface TelaStartResult {
  /** `started`: this call started the server; `running`: a server answered already and is used as it is. */
  state: 'started' | 'running';
  url: string;
  version: string;
  /** The record of the server this call started. */
  record?: TelaServerRecord;
  /** For `running`: whether the server's readiness check answers (it may still be loading). */
  ready: boolean;
}

const POLL_MS = 2_000;
const PROGRESS_MS = 30_000;
const IDLE_WAIT_MS = 30 * 60_000;
const LOG_LINES = 20;
const STOP_GRACE_MS = 10_000;

export type Probe =
  | { kind: 'down' }
  | { kind: 'tela'; version: string; ready: boolean }
  /** The server answered 401 or 403: the key is wrong or missing. */
  | { kind: 'denied'; status: number }
  /** Nothing answered within the probe's time: a busy server, or a firewall that drops the connection. */
  | { kind: 'silent' }
  | { kind: 'other'; detail: string };

const NO_SERVER = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);
const PROBE_MS = 5_000;

function errorCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause;
  return cause?.code ?? (error as { code?: string } | undefined)?.code;
}

export function headers(apiKey: string | undefined): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

/** What answers at the URL: nothing, a Tela server (its version and readiness), or something else. */
export async function probeServer(url: string, fetchImpl: typeof fetch, apiKey: string | undefined): Promise<Probe> {
  let response: Response;
  try {
    response = await fetchImpl(`${url}/health`, { headers: headers(apiKey), signal: AbortSignal.timeout(PROBE_MS) });
  } catch (error) {
    const code = errorCode(error);
    if (code && NO_SERVER.has(code)) return { kind: 'down' };
    if (error instanceof Error && error.name === 'TimeoutError') return { kind: 'silent' };
    return { kind: 'other', detail: error instanceof Error ? error.message : String(error) };
  }
  if (response.status === 401 || response.status === 403) return { kind: 'denied', status: response.status };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: 'other', detail: `HTTP ${response.status}, no JSON` };
  }
  const health = body as { version?: unknown; ok?: unknown; ready?: unknown } | null;
  const version = typeof health?.version === 'string' ? parseTelaVersion(health.version) : undefined;
  if (!response.ok || !version) return { kind: 'other', detail: `HTTP ${response.status}` };
  return { kind: 'tela', version, ready: health?.ready === true };
}

/** The server's readiness check (`GET /readyz`): true once it answers 200. */
async function isReady(url: string, fetchImpl: typeof fetch, apiKey: string | undefined): Promise<boolean> {
  try {
    const response = await fetchImpl(`${url}/readyz`, { headers: headers(apiKey), signal: AbortSignal.timeout(5_000) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * The environment names a Tela process may inherit: the program's way to the GPU, to its files and to ffmpeg, by exact
 * name (a prefix such as `NVIDIA_` also matches `NVIDIA_API_KEY`), and Tela's own `TELA_*`.
 */
const TELA_ENV = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LANGUAGE', 'TMPDIR', 'TERM', 'TZ', 'SHELL',
  'LD_LIBRARY_PATH',
  'CUDA_VISIBLE_DEVICES', 'CUDA_DEVICE_ORDER', 'CUDA_HOME', 'CUDA_PATH',
  'NVIDIA_VISIBLE_DEVICES', 'NVIDIA_DRIVER_CAPABILITIES',
  'XDG_CACHE_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR',
  'WSL_DISTRO_NAME', 'WSL_INTEROP', 'WSLENV',
  'HF_HOME', 'COMFYUI_MODELS', 'H3_CODEC_FFMPEG',
]);
/** A name that looks like a secret never passes, whatever list it is on; the one exception is the key Tela is given. */
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i;

/**
 * The environment of every Tela process coreslopper runs (`tela --version`, `tela doctor --json`, `tela serve`): the
 * allow-list above plus the resolved `TELA_MODELS` and `TELA_API_KEY`. The workspace's other keys – its cloud
 * providers, its publishing accounts – stay out. `TELA_VRAM_BUDGET` is the server's alone: the start adds it.
 */
export function telaProcessEnvironment(env: NodeJS.ProcessEnv, settings: Pick<TelaSettings, 'models' | 'apiKey'>): Record<string, string | undefined> {
  const inherited = Object.entries(env).filter(
    ([name]) => (TELA_ENV.has(name) || /^LC_[A-Z_]+$/.test(name) || name.startsWith('TELA_')) && !SECRET_NAME.test(name) && name !== 'TELA_VRAM_BUDGET',
  );
  return { ...Object.fromEntries(inherited), TELA_MODELS: settings.models, ...(settings.apiKey ? { TELA_API_KEY: settings.apiKey } : {}) };
}

function listenAddress(url: URL): string {
  const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname;
  return `${host}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
}

async function readLogTail(logPath: string): Promise<string[]> {
  const text = await readFile(logPath, 'utf8').catch(() => '');
  return text.split('\n').map((line) => line.trimEnd()).filter(Boolean).slice(-LOG_LINES);
}

export async function readRecord(path: string): Promise<TelaServerRecord | undefined> {
  const text = await readFile(path, 'utf8').catch(() => undefined);
  if (text === undefined) return undefined;
  try {
    return TelaServerRecordSchema.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}

async function writeRecord(path: string, record: TelaServerRecord): Promise<void> {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`);
  await rename(temporary, path);
}

/** Delete the record, but only while it still names this process: another start may have written its own since. */
async function forgetRecord(path: string, pid: number): Promise<void> {
  if ((await readRecord(path))?.pid === pid) await rm(path, { force: true });
}

const execText = (bin: string, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<{ stdout: string; stderr: string }> =>
  new Promise((resolvePromise, reject) => {
    execFile(bin, args, { env, timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(error) : resolvePromise({ stdout, stderr }),
    );
  });

/**
 * Whether a command line is a Tela server: the `serve` subcommand of a program called `tela`. A reused process number
 * that now runs `tela status` or an editor with "tela" in a file name is not the server the record names.
 */
export function isTelaServeCommand(commandLine: string): boolean {
  return /(?:^|[\\/\s])tela(?:\.exe)?\s+serve(?:\s|$)/i.test(commandLine);
}

/** Whether the process is a Tela server by its command line: `/proc` where there is one, else `ps`; unknown counts as Tela. */
async function commandLineIsTela(pid: number): Promise<boolean> {
  const commandLine = await readFile(`/proc/${pid}/cmdline`, 'utf8')
    .then((text) => text.split('\0').join(' '))
    .catch(async () => {
      try {
        return (await execText('ps', ['-p', String(pid), '-o', 'args='], process.env, 5_000)).stdout;
      } catch {
        return undefined;
      }
    });
  return commandLine === undefined ? true : isTelaServeCommand(commandLine);
}

/** The real processes, files and HTTP behind `TelaStartDeps`; `tela status` and `doctor` read through them too. */
export const realDeps: Required<Omit<TelaStartDeps, 'home'>> = {
  fetchImpl: (...args) => fetch(...args),
  findBinary: (env, bin) => findTelaBinary(env, bin),
  runVersion: async (bin, env) => {
    const { stdout, stderr } = await execText(bin, ['--version'], env, 15_000);
    return `${stdout}\n${stderr}`;
  },
  readGpuMemory: async (bin, env) => {
    try {
      const doctor = JSON.parse((await execText(bin, ['doctor', '--json'], env, 60_000)).stdout) as { gpu?: { vram_total_mb?: unknown } };
      const total = doctor.gpu?.vram_total_mb;
      return typeof total === 'number' ? total : undefined;
    } catch {
      return undefined;
    }
  },
  spawnServer: (launch) => {
    const log = openSync(launch.logPath, 'w');
    try {
      const child = spawn(launch.bin, launch.args, { detached: true, stdio: ['ignore', log, log], env: launch.env as NodeJS.ProcessEnv });
      child.on('error', () => undefined);
      child.unref();
      if (child.pid === undefined) throw new ConfigError(`Tela could not be started: ${launch.bin} did not run.`);
      return { pid: child.pid };
    } finally {
      closeSync(log);
    }
  },
  stopServer: async (pid) => {
    const signal = (name: NodeJS.Signals) => {
      try {
        process.kill(-pid, name);
      } catch {
        try {
          process.kill(pid, name);
        } catch {
          // already gone
        }
      }
    };
    signal('SIGTERM');
    for (let waited = 0; waited < STOP_GRACE_MS && processAlive(pid); waited += 250) await new Promise((r) => setTimeout(r, 250));
    if (processAlive(pid)) signal('SIGKILL');
  },
  isAlive: processAlive,
  isTelaProcess: commandLineIsTela,
  portFree: bindable,
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms)),
};

/** True when this program can listen on the port, so nothing else does. */
function bindable(host: string, port: number): Promise<boolean> {
  return new Promise((resolvePromise) => {
    const probe = createServer();
    probe.once('error', () => resolvePromise(false));
    probe.listen(port, host, () => probe.close(() => resolvePromise(true)));
  });
}

/** Why a server that is gone ended, from the end of its log. */
function exitRefusal(lines: string[]): { reason: TelaStartRefusal; head: string } {
  const text = lines.join('\n');
  if (/out of memory|\boom\b/i.test(text)) {
    return { reason: 'gpu-memory', head: 'Tela stopped: its GPU memory check failed. Lower TELA_VRAM_BUDGET (for example 8gb) or free GPU memory, then run tela start again.' };
  }
  if (/address already in use|EADDRINUSE/i.test(text)) {
    return { reason: 'port', head: 'Tela stopped: the port of TELA_URL is taken by another program. Free it or change TELA_URL.' };
  }
  return { reason: 'exited', head: 'Tela stopped before it was ready.' };
}

/** How long a start may hold the lock (the version and GPU reads take at most 75 s) before another start takes it over. */
const LOCK_STALE_MS = 10 * 60_000;

/** What is left of a start once the server is spawned and recorded: the wait for its readiness. */
interface Spawned {
  pid: number;
  record: TelaServerRecord;
  installed: string;
  budget: string;
}

export async function startTela(options: TelaStartOptions): Promise<TelaStartResult> {
  const { root, env } = options;
  const deps = { ...realDeps, ...options.deps };
  const home = options.deps?.home ?? (env.HOME?.trim() || homedir());

  // A configuration error comes before anything starts.
  const settings = telaSettings(env, home);
  const url = new URL(settings.url);
  const paths = telaServerPaths(root);
  const shown = (path: string) => relative(root, path) || path;
  // The server's log and a failing fetch can echo the key: nothing built from them is shown unmasked.
  const mask = (text: string) => redactSecrets(text, [settings.apiKey]);
  const log = (line: string) => options.log?.(mask(line));
  const refuse = (message: string, reason: TelaStartRefusal, installed?: string, needed?: string) =>
    new TelaStartRefused(mask(message), reason, installed, needed);
  const tooOld = (installed: string) =>
    refuse(
      `Tela ${installed} is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later. Update Tela with its installer, then run tela start again.`,
      'version',
      installed,
      TELA_MINIMUM_VERSION,
    );

  // One start at a time: from the look for a server to the record of the one it spawns, no other start runs.
  await mkdir(paths.dir, { recursive: true });
  const release = await acquireHolderLock(paths.lock, { staleMs: LOCK_STALE_MS, alive: processAlive });
  if (!release) {
    throw refuse(`Another tela start of this workspace is in progress (${shown(paths.lock)}). Wait for it, then run tela start again.`, 'managed');
  }
  let spawned: Spawned | TelaStartResult;
  try {
    spawned = await beginStart();
  } finally {
    await release();
  }
  if ('state' in spawned) return spawned;
  const { pid, record, installed, budget } = spawned;

  async function beginStart(): Promise<Spawned | TelaStartResult> {
    // A server that answers is used as it is: nothing is started twice (AGG-TelaServer).
    const found = await probeServer(settings.url, deps.fetchImpl, settings.apiKey);
    if (found.kind === 'tela') {
      if (compareVersions(found.version, TELA_MINIMUM_VERSION) < 0) throw tooOld(found.version);
      log(`Tela already runs at ${settings.url} (version ${found.version}${found.ready ? '' : ', still loading'}).`);
      return { state: 'running', url: settings.url, version: found.version, ready: found.ready };
    }
    if (found.kind === 'denied') {
      throw new ConfigError(`The Tela at ${settings.url} answered HTTP ${found.status}: check TELA_API_KEY.`);
    }
    if (!isLoopbackHost(url.hostname)) {
      const detail = found.kind === 'other' ? ` (what answers there: ${found.detail})` : found.kind === 'silent' ? ' (it did not answer within 5 s)' : '';
      throw new ConfigError(
        mask(
          `No Tela answers at ${settings.url}${detail}, and coreslopper starts a server on this computer only. Start the Tela there yourself, or set TELA_URL to a loopback address such as http://127.0.0.1:8765.`,
        ),
      );
    }
    if (found.kind === 'other') {
      throw refuse(`The port of ${settings.url} is taken by another program (${found.detail}). Free it or change TELA_URL.`, 'port');
    }
    // A computer whose firewall drops connections to a free port answers a probe with silence too. A port this
    // program can listen on is free, so the start goes on; a busy server holds it.
    const freePort = found.kind === 'silent' && (await deps.portFree(url.hostname, Number(url.port) || 80));
    if (found.kind === 'silent' && !freePort) {
      throw refuse(
        `Nothing answered the health check at ${settings.url} within ${PROBE_MS / 1000} s – is the server busy? If it is a Tela, wait and run tela start again; if not, free the port or change TELA_URL.`,
        'no-answer',
      );
    }
    // Nothing is there. `tela serve` takes no TLS flag, so a server coreslopper starts speaks plain http.
    if (url.protocol !== 'http:') {
      throw new ConfigError(`A Tela that coreslopper starts listens on plain http: set TELA_URL to http://127.0.0.1:8765 (it is ${settings.url}).`);
    }

    const recorded = await readRecord(paths.record);
    if (recorded) {
      if (deps.isAlive(recorded.pid) && (await deps.isTelaProcess(recorded.pid))) {
        throw refuse(
          recorded.url === settings.url
            ? `The Tela server this workspace started (process ${recorded.pid}, ${shown(paths.record)}) does not answer at ${recorded.url} yet. Wait for it to load, then run tela start again.`
            : `This workspace already manages a Tela server at ${recorded.url} (process ${recorded.pid}, ${shown(paths.record)}), and TELA_URL is ${settings.url}. Stop that server first, or set TELA_URL back.`,
          'managed',
        );
      }
      // The process is gone, or its number belongs to another program now: the record is stale.
      await rm(paths.record, { force: true });
    }

    const bin = deps.findBinary(env, settings.bin);
    if (!bin) {
      throw new ConfigError(
        `Tela is not installed: no "${settings.bin}" ${settings.bin === 'tela' ? 'on the PATH' : 'found'}. Install it as docs/providers.md describes, or set TELA_BIN.`,
      );
    }
    // Every Tela process gets the same filtered environment, never the workspace's other keys.
    const processEnv = telaProcessEnvironment(env, settings) as NodeJS.ProcessEnv;
    const installed = parseTelaVersion(await deps.runVersion(bin, processEnv));
    if (!installed) throw new ConfigError(`"${bin} --version" names no version; coreslopper cannot tell whether this Tela is new enough.`);
    if (compareVersions(installed, TELA_MINIMUM_VERSION) < 0) throw tooOld(installed);

    const startModel = options.start ?? telaStartModel(await loadModelsConfig(root), options.model);
    let budget = settings.vramBudget;
    if (budget === 'auto') {
      const totalMb = await deps.readGpuMemory(bin, processEnv);
      const derived = totalMb === undefined ? undefined : autoVramBudget(totalMb);
      if (!derived) {
        throw refuse(
          'The GPU memory budget is auto, but the GPU\'s memory could not be read ("tela doctor --json"). Set TELA_VRAM_BUDGET to a size such as 12gb.',
          'gpu-memory',
          installed,
        );
      }
      budget = derived;
    }

    const args = [
      'serve',
      '--models', settings.models,
      '--listen', listenAddress(url),
      '--checkpoint', startModel.checkpoint,
      ...(startModel.textEncoder ? ['--text-encoder', startModel.textEncoder] : []),
      ...(startModel.lora ? ['--lora', startModel.lora] : []),
      '--vram-budget', budget,
    ];
    const child = deps.spawnServer({ bin, args, env: { ...processEnv, TELA_VRAM_BUDGET: budget }, logPath: paths.log });
    const record: TelaServerRecord = {
      version: 1,
      pid: child.pid,
      url: settings.url,
      telaVersion: installed,
      start: {
        checkpoint: startModel.checkpoint,
        ...(startModel.textEncoder ? { textEncoder: startModel.textEncoder } : {}),
        ...(startModel.lora ? { lora: startModel.lora } : {}),
        vramBudget: budget,
      },
      startedFor: options.startedFor ?? 'user',
      startedAt: new Date(deps.now()).toISOString(),
    };
    await writeRecord(paths.record, record);
    log(`Starting Tela (process ${child.pid}, GPU memory budget ${budget}). Loading the models takes several minutes; the log is ${shown(paths.log)}.`);
    return { pid: child.pid, record, installed, budget };
  }

  /** The server it started did not make it: stop it, forget it (if the record is still its own), refuse. */
  const giveUp = async (error: TelaStartRefused): Promise<never> => {
    if (deps.isAlive(pid)) await deps.stopServer(pid);
    await forgetRecord(paths.record, pid);
    throw error;
  };
  const tail = async () => (await readLogTail(paths.log)).map(mask);

  const started = deps.now();
  const deadline = started + settings.startTimeoutMinutes * 60_000;
  let nextProgress = started + PROGRESS_MS;
  while (!(await isReady(settings.url, deps.fetchImpl, settings.apiKey))) {
    if (!deps.isAlive(pid)) {
      const lines = await tail();
      const { reason, head } = exitRefusal(lines);
      return giveUp(refuse([head, `The last ${LOG_LINES} lines of ${shown(paths.log)}:`, ...lines].join('\n'), reason, installed));
    }
    if (deps.now() >= deadline) {
      const lines = await tail();
      return giveUp(
        refuse(
          [`Tela did not become ready within ${settings.startTimeoutMinutes} min.`, `The last ${LOG_LINES} lines of ${shown(paths.log)}:`, ...lines].join('\n'),
          'timeout',
          installed,
        ),
      );
    }
    if (deps.now() >= nextProgress) {
      const last = (await tail()).at(-1);
      log(`Tela is loading (${Math.round((deps.now() - started) / 1000)} s)${last ? `: ${last}` : ''}`);
      nextProgress += PROGRESS_MS;
    }
    await deps.sleep(POLL_MS);
  }

  // Ready: the server's own answer names its version; an older one than the binary said is as unusable.
  const answer = await probeServer(settings.url, deps.fetchImpl, settings.apiKey);
  const version = answer.kind === 'tela' ? answer.version : installed;
  if (compareVersions(version, TELA_MINIMUM_VERSION) < 0) return giveUp(tooOld(version));
  const final = { ...record, telaVersion: version };
  await writeRecord(paths.record, final);
  log(`Tela started at ${settings.url} (version ${version}, process ${pid}, checkpoint ${record.start.checkpoint}, GPU memory budget ${budget}).`);
  const minutes = Math.max(1, Math.round((deps.now() - started) / 60_000));
  await appendEvents(root, [{ at: new Date(deps.now()).toISOString(), project: '', kind: 'tela-started', detail: `${budget} · ready after ${minutes} min` }]);
  return { state: 'started', url: settings.url, version, record: final, ready: true };
}

/**
 * Waits for a Tela that answers but still loads its models: until then it refuses every generation ("server is still
 * loading weights", checked on 0.5.21). A configuration error after `TELA_START_TIMEOUT` minutes.
 */
export async function waitForTelaReady(options: { env: NodeJS.ProcessEnv; deps?: TelaStartDeps; log?: (line: string) => void }): Promise<void> {
  const deps = { ...realDeps, ...options.deps };
  const settings = telaSettings(options.env, options.deps?.home ?? (options.env.HOME?.trim() || homedir()));
  const started = deps.now();
  const deadline = started + settings.startTimeoutMinutes * 60_000;
  let nextProgress = started;
  while (!(await isReady(settings.url, deps.fetchImpl, settings.apiKey))) {
    if (deps.now() >= deadline) {
      throw new ConfigError(`The Tela at ${settings.url} did not finish loading within ${settings.startTimeoutMinutes} min.`);
    }
    if (deps.now() >= nextProgress) {
      options.log?.(`Tela at ${settings.url} is still loading its models; the batch waits for it (${Math.round((deps.now() - started) / 1000)} s).`);
      nextProgress += PROGRESS_MS;
    }
    await deps.sleep(POLL_MS);
  }
}

/**
 * Waits until the server shows no job in progress or waiting (HS-299): a job left by a run that was stopped or killed
 * would otherwise render first, and the next job would queue behind it. Gives up waiting after 30 minutes.
 */
export async function waitForTelaIdle(options: { env: NodeJS.ProcessEnv; deps?: TelaStartDeps; log?: (line: string) => void }): Promise<void> {
  const deps = { ...realDeps, ...options.deps };
  const settings = telaSettings(options.env, options.deps?.home ?? (options.env.HOME?.trim() || homedir()));
  const started = deps.now();
  let nextProgress = started;
  while (deps.now() < started + IDLE_WAIT_MS) {
    const jobs = await serverJobs(settings.url, deps.fetchImpl, settings.apiKey);
    if (jobs.running + jobs.waiting === 0) return;
    if (deps.now() >= nextProgress) {
      options.log?.(`Tela at ${settings.url} still has ${generations(jobs.running)} running and ${jobs.waiting} waiting that this batch did not send; it waits for them.`);
      nextProgress += PROGRESS_MS;
    }
    await deps.sleep(POLL_MS);
  }
}

export interface TelaStopOptions {
  root: string;
  env: NodeJS.ProcessEnv;
  deps?: Pick<TelaStartDeps, 'fetchImpl' | 'stopServer' | 'isAlive' | 'isTelaProcess' | 'home'>;
  log?: (line: string) => void;
}

/** `stopped`: the managed server was stopped; `not-ours`: a server answers that this workspace did not start; `none`: nothing runs. */
export interface TelaStopResult {
  state: 'stopped' | 'not-ours' | 'none';
  url: string;
  /** For `stopped`: the generations the server had running and waiting when it was stopped. */
  jobs?: { running: number; waiting: number };
}

/** The server's running and waiting jobs from `GET /health` (a count, or a list of jobs); zero when it does not answer. */
async function serverJobs(url: string, fetchImpl: typeof fetch, apiKey: string | undefined): Promise<{ running: number; waiting: number }> {
  const count = (value: unknown) => (typeof value === 'number' && value >= 0 ? value : Array.isArray(value) ? value.length : 0);
  try {
    const response = await fetchImpl(`${url}/health`, { headers: headers(apiKey), signal: AbortSignal.timeout(PROBE_MS) });
    const health = (await response.json()) as { jobs_in_progress?: unknown; jobs_queued?: unknown } | null;
    return { running: count(health?.jobs_in_progress), waiting: count(health?.jobs_queued) };
  } catch {
    return { running: 0, waiting: 0 };
  }
}

const generations = (n: number) => `${n} generation${n === 1 ? '' : 's'}`;

/**
 * `tela stop` (CMD-StopTela, AGG-TelaServer): stops the Tela server this workspace started – the one in
 * `.cache/tela/server.json` – and no other. A stale record (its process is gone or runs something else now) is removed
 * without stopping anything. A generation the server was running fails as unreachable; the queue run puts its item back
 * to pending (ST-197). The stop is a production event (`tela-stopped`).
 */
export async function stopTela(options: TelaStopOptions): Promise<TelaStopResult> {
  const { root, env } = options;
  const deps = { ...realDeps, ...options.deps };
  const settings = telaSettings(env, options.deps?.home ?? (env.HOME?.trim() || homedir()));
  const paths = telaServerPaths(root);
  const log = (line: string) => options.log?.(redactSecrets(line, [settings.apiKey]));

  // A start that is about to record its server holds this lock: the stop waits for no half-written record.
  await mkdir(paths.dir, { recursive: true });
  const release = await acquireHolderLock(paths.lock, { staleMs: LOCK_STALE_MS, alive: processAlive });
  if (!release) throw new ConfigError('A tela start of this workspace is in progress. Wait for it, then run tela stop again.');
  try {
    const record = await readRecord(paths.record);
    if (record && deps.isAlive(record.pid) && (await deps.isTelaProcess(record.pid))) {
      const jobs = await serverJobs(record.url, deps.fetchImpl, settings.apiKey);
      await deps.stopServer(record.pid);
      await forgetRecord(paths.record, record.pid);
      log('Tela stopped.');
      const interrupted = jobs.running + jobs.waiting > 0;
      if (interrupted) log(`Stopped with ${generations(jobs.running)} running and ${jobs.waiting} waiting; their queue items go back to pending.`);
      await appendEvents(root, [
        {
          at: new Date().toISOString(),
          project: '',
          kind: 'tela-stopped',
          detail: `process ${record.pid}${interrupted ? `, ${generations(jobs.running)} running and ${jobs.waiting} waiting` : ''}`,
        },
      ]);
      return { state: 'stopped', url: record.url, jobs };
    }
    // The process is gone, or its number belongs to another program now: the record is stale.
    if (record) await rm(paths.record, { force: true });
    const found = await probeServer(settings.url, deps.fetchImpl, settings.apiKey);
    if (found.kind === 'tela' || found.kind === 'denied') {
      log(`The Tela server at ${settings.url} was not started by this workspace; it keeps running.`);
      return { state: 'not-ours', url: settings.url };
    }
    log('No Tela server is running.');
    return { state: 'none', url: settings.url };
  } finally {
    await release();
  }
}
