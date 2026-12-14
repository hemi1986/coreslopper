import { execFile, spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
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
  type TelaSettings,
} from '@coreslopper/core';
import { findTelaBinary } from '@coreslopper/providers';
import { processAlive } from './gpu-server.js';

/**
 * `tela start` (CMD-StartTela, AGG-TelaServer, ADR 0071): start the one Tela server a workspace manages, on the
 * loopback address of `TELA_URL`, with the checkpoint, text encoder and LoRA of the model that needs it and a GPU
 * memory budget; record it in `.cache/tela/server.json`; return once its readiness check answers. A server that
 * already answers is used as it is. A Tela on another host is the user's: it is never started here.
 */

export type TelaStartRefusal = 'version' | 'port' | 'timeout' | 'gpu-memory' | 'exited';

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
const LOG_LINES = 20;
const STOP_GRACE_MS = 10_000;

type Probe = { kind: 'down' } | { kind: 'tela'; version: string; ready: boolean } | { kind: 'other'; detail: string };

const NO_SERVER = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN']);

function errorCode(error: unknown): string | undefined {
  const cause = (error as { cause?: { code?: string } } | undefined)?.cause;
  return cause?.code ?? (error as { code?: string } | undefined)?.code;
}

function headers(apiKey: string | undefined): Record<string, string> {
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

/** What answers at the URL: nothing, a Tela server (its version and readiness), or something else. */
async function probeServer(url: string, fetchImpl: typeof fetch, apiKey: string | undefined): Promise<Probe> {
  let response: Response;
  try {
    response = await fetchImpl(`${url}/health`, { headers: headers(apiKey), signal: AbortSignal.timeout(5_000) });
  } catch (error) {
    const code = errorCode(error);
    if (code && NO_SERVER.has(code)) return { kind: 'down' };
    const slow = error instanceof Error && error.name === 'TimeoutError';
    return { kind: 'other', detail: slow ? 'it did not answer within 5 s' : error instanceof Error ? error.message : String(error) };
  }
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

/** Environment names a server may inherit: the program's way to the GPU and the files, and Tela's own `TELA_*`. */
const SERVER_ENV = /^(PATH|HOME|USER|LOGNAME|LANG|LC_.*|TMPDIR|TERM|TZ|SHELL|LD_.*|CUDA.*|NVIDIA.*|XDG_.*|WSL.*|HF_HOME|COMFYUI_MODELS|TELA_.*)$/;

/** The server's environment: the allow-list above, the resolved settings, and the API key. Other secrets stay out. */
function serverEnvironment(env: NodeJS.ProcessEnv, settings: TelaSettings, budget: string): Record<string, string | undefined> {
  const inherited = Object.fromEntries(Object.entries(env).filter(([name]) => SERVER_ENV.test(name)));
  return {
    ...inherited,
    TELA_MODELS: settings.models,
    TELA_VRAM_BUDGET: budget,
    TELA_API_KEY: settings.apiKey,
  };
}

function listenAddress(url: URL): string {
  const host = url.hostname === 'localhost' ? '127.0.0.1' : url.hostname;
  return `${host}:${url.port || (url.protocol === 'https:' ? '443' : '80')}`;
}

async function readLogTail(logPath: string): Promise<string[]> {
  const text = await readFile(logPath, 'utf8').catch(() => '');
  return text.split('\n').map((line) => line.trimEnd()).filter(Boolean).slice(-LOG_LINES);
}

async function readRecord(path: string): Promise<TelaServerRecord | undefined> {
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

const execText = (bin: string, args: string[], env: NodeJS.ProcessEnv, timeout: number): Promise<string> =>
  new Promise((resolvePromise, reject) => {
    execFile(bin, args, { env, timeout, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) =>
      error ? reject(error) : resolvePromise(`${stdout}\n${stderr}`),
    );
  });

const realDeps: Required<Omit<TelaStartDeps, 'home'>> = {
  fetchImpl: (...args) => fetch(...args),
  findBinary: (env, bin) => findTelaBinary(env, bin),
  runVersion: (bin, env) => execText(bin, ['--version'], env, 15_000),
  readGpuMemory: async (bin, env) => {
    try {
      const doctor = JSON.parse(await execText(bin, ['doctor', '--json'], env, 60_000)) as { gpu?: { vram_total_mb?: unknown } };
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
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms)),
};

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

const tooOld = (installed: string): TelaStartRefused =>
  new TelaStartRefused(
    `Tela ${installed} is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later. Update Tela with its installer, then run tela start again.`,
    'version',
    installed,
    TELA_MINIMUM_VERSION,
  );

export async function startTela(options: TelaStartOptions): Promise<TelaStartResult> {
  const { root, env } = options;
  const deps = { ...realDeps, ...options.deps };
  const log = options.log ?? (() => undefined);
  const home = options.deps?.home ?? env.HOME?.trim() ?? homedir();

  // A configuration error comes before anything starts.
  const settings = telaSettings(env, home);
  const url = new URL(settings.url);
  const paths = telaServerPaths(root);
  const shownLog = relative(root, paths.log) || paths.log;

  // A server that answers is used as it is: nothing is started twice (AGG-TelaServer).
  const found = await probeServer(settings.url, deps.fetchImpl, settings.apiKey);
  if (found.kind === 'tela') {
    if (compareVersions(found.version, TELA_MINIMUM_VERSION) < 0) throw tooOld(found.version);
    log(`Tela already runs at ${settings.url} (version ${found.version}${found.ready ? '' : ', still loading'}).`);
    return { state: 'running', url: settings.url, version: found.version, ready: found.ready };
  }
  if (found.kind === 'other') {
    throw new TelaStartRefused(`The port of ${settings.url} is taken by another program or blocked (${found.detail}). Free it or change TELA_URL.`, 'port');
  }

  if (!isLoopbackHost(url.hostname)) {
    throw new ConfigError(
      `No Tela answers at ${settings.url}, and coreslopper starts a server on this computer only. Start the Tela there yourself, or set TELA_URL to a loopback address such as http://127.0.0.1:8765.`,
    );
  }

  const recorded = await readRecord(paths.record);
  if (recorded && deps.isAlive(recorded.pid)) {
    throw new ConfigError(
      `The Tela server this workspace started (process ${recorded.pid}) does not answer at ${recorded.url} yet. Wait for it to load, then run tela start again.`,
    );
  }
  if (recorded) await rm(paths.record, { force: true });

  const bin = deps.findBinary(env, settings.bin);
  if (!bin) {
    throw new ConfigError(
      `Tela is not installed: no "${settings.bin}" ${settings.bin === 'tela' ? 'on the PATH' : 'found'}. Install it as docs/providers.md describes, or set TELA_BIN.`,
    );
  }
  const installed = parseTelaVersion(await deps.runVersion(bin, env));
  if (!installed) throw new ConfigError(`"${bin} --version" names no version; coreslopper cannot tell whether this Tela is new enough.`);
  if (compareVersions(installed, TELA_MINIMUM_VERSION) < 0) throw tooOld(installed);

  const startModel = telaStartModel(await loadModelsConfig(root), options.model);
  let budget = settings.vramBudget;
  if (budget === 'auto') {
    const totalMb = await deps.readGpuMemory(bin, env);
    const derived = totalMb === undefined ? undefined : autoVramBudget(totalMb);
    if (!derived) {
      throw new TelaStartRefused(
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
  await mkdir(paths.dir, { recursive: true });
  const { pid } = deps.spawnServer({ bin, args, env: serverEnvironment(env, settings, budget), logPath: paths.log });
  const record: TelaServerRecord = {
    version: 1,
    pid,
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
  log(`Starting Tela (process ${pid}, GPU memory budget ${budget}). Loading the models takes several minutes; the log is ${shownLog}.`);

  /** The server it started did not make it: stop it, forget it, refuse. */
  const giveUp = async (error: TelaStartRefused): Promise<never> => {
    if (deps.isAlive(pid)) await deps.stopServer(pid);
    await rm(paths.record, { force: true });
    throw error;
  };

  const started = deps.now();
  const deadline = started + settings.startTimeoutMinutes * 60_000;
  let nextProgress = started + PROGRESS_MS;
  while (!(await isReady(settings.url, deps.fetchImpl, settings.apiKey))) {
    if (!deps.isAlive(pid)) {
      const tail = await readLogTail(paths.log);
      const { reason, head } = exitRefusal(tail);
      return giveUp(new TelaStartRefused([head, `The last ${LOG_LINES} lines of ${shownLog}:`, ...tail].join('\n'), reason, installed));
    }
    if (deps.now() >= deadline) {
      const tail = await readLogTail(paths.log);
      return giveUp(
        new TelaStartRefused(
          [`Tela did not become ready within ${settings.startTimeoutMinutes} min.`, `The last ${LOG_LINES} lines of ${shownLog}:`, ...tail].join('\n'),
          'timeout',
          installed,
        ),
      );
    }
    if (deps.now() >= nextProgress) {
      const last = (await readLogTail(paths.log)).at(-1);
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
  return { state: 'started', url: settings.url, version, record: final, ready: true };
}
