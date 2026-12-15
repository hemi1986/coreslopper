import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  autoVramBudget,
  boardCatalog,
  compareVersions,
  loadModelsConfig,
  loadTelaModels,
  modelCatalog,
  modelSetNeeds,
  modelSetReading,
  modelSetState,
  operationTable,
  parseTelaVersion,
  TELA_MINIMUM_VERSION,
  telaModelFolder,
  telaServerPaths,
  telaSettings,
  type BoardCatalog,
  type ModelSetReading,
  type ModelsConfig,
} from '@coreslopper/core';
import { projectDirs, seriesDirs } from './workspace-dirs.js';
import type { DoctorCheck } from './doctor.js';
import { hfPresent } from './tela-install.js';
import { headers, probeServer, readRecord, realDeps, telaProcessEnvironment, type TelaStartDeps } from './tela-server.js';

/**
 * `tela status` and doctor's Tela group (RM-TelaStatus, RM-ModelSets, ST-201): whether the tela provider can run, and
 * the exact command when it cannot. Read from the server's health answer, the workspace's record of the server it
 * started, and the Tela model folder.
 */

export interface TelaStatus {
  url: string;
  reachable: boolean;
  /** The workspace started the server that answers (`.cache/tela/server.json` names a live Tela at this URL). */
  managed: boolean;
  version?: string;
  neededVersion: string;
  ready?: boolean;
  running?: number;
  waiting?: number;
  vramFreeMb?: number;
  vramTotalMb?: number;
  /** The checkpoints the server lists (`GET /v1/models`). */
  checkpoints?: string[];
  /** The start settings of the managed server. */
  start?: { checkpoint: string; textEncoder?: string; lora?: string; vramBudget: string };
  modelFolder: string;
  sets: ModelSetReading[];
}

export type TelaStatusDeps = Pick<TelaStartDeps, 'fetchImpl' | 'isAlive' | 'isTelaProcess'>;

const count = (value: unknown) => (typeof value === 'number' ? value : Array.isArray(value) ? value.length : undefined);
const num = (value: unknown) => (typeof value === 'number' ? value : undefined);

/** Every set of `config/tela-models.yaml` as RM-ModelSets reads it, with the catalog models that need it. */
export async function readModelSets(root: string, env: Record<string, string | undefined>): Promise<{ modelFolder: string; sets: ModelSetReading[] }> {
  const modelFolder = telaModelFolder(env);
  const config = await loadTelaModels(root).catch(() => undefined);
  if (!config) return { modelFolder, sets: [] };
  const needs = modelSetNeeds((await loadModelsConfig(root).catch(() => ({ catalog: [] }) as unknown as ModelsConfig)).catalog);
  const sets: ModelSetReading[] = [];
  for (const [name, set] of Object.entries(config.sets)) sets.push(modelSetReading(await modelSetState(name, set, modelFolder), needs));
  return { modelFolder, sets };
}

/** The model catalog the board's pages take: `boardCatalog` plus the Tela model sets, so a page can say which tela model is not installed. */
export async function boardModels(root: string, env: Record<string, string | undefined> = process.env): Promise<BoardCatalog> {
  const { sets } = await readModelSets(root, env);
  return { ...boardCatalog(modelCatalog(await loadModelsConfig(root))), sets };
}

export async function telaStatus(root: string, env: Record<string, string | undefined> = process.env, deps: TelaStatusDeps = {}): Promise<TelaStatus> {
  const { fetchImpl, isAlive, isTelaProcess } = { ...realDeps, ...deps };
  const settings = telaSettings(env);
  const probe = await probeServer(settings.url, fetchImpl, settings.apiKey);
  const record = await readRecord(telaServerPaths(root).record);
  const managed = Boolean(record && record.url === settings.url && isAlive(record.pid) && (await isTelaProcess(record.pid)));
  const status: TelaStatus = {
    url: settings.url,
    reachable: probe.kind === 'tela',
    managed: managed && probe.kind === 'tela',
    neededVersion: TELA_MINIMUM_VERSION,
    ...(await readModelSets(root, env)),
  };
  if (probe.kind !== 'tela') return status;
  status.version = probe.version;
  status.ready = probe.ready;
  const get = async (path: string): Promise<unknown> => {
    try {
      const response = await fetchImpl(`${settings.url}${path}`, { headers: headers(settings.apiKey), signal: AbortSignal.timeout(5_000) });
      return response.ok ? await response.json() : undefined;
    } catch {
      return undefined;
    }
  };
  const health = ((await get('/health')) ?? {}) as Record<string, unknown>;
  const running = count(health.jobs_in_progress);
  const waiting = count(health.jobs_queued);
  const free = num(health.vram_free_mb);
  const total = num(health.vram_total_mb);
  if (running !== undefined) status.running = running;
  if (waiting !== undefined) status.waiting = waiting;
  if (free !== undefined) status.vramFreeMb = free;
  if (total !== undefined) status.vramTotalMb = total;
  const models = (await get('/v1/models')) as { data?: unknown } | unknown[] | undefined;
  const list = Array.isArray(models) ? models : Array.isArray(models?.data) ? models.data : undefined;
  if (list) status.checkpoints = list.map((entry) => (entry as { id?: unknown }).id).filter((id): id is string => typeof id === 'string');
  if (status.managed && record) status.start = record.start;
  return status;
}

const gb = (mb: number) => `${(mb / 1024).toFixed(1)} GB`;

export function formatTelaStatus(status: TelaStatus): string[] {
  const lines: string[] = [];
  if (!status.reachable) {
    lines.push(`No Tela server at ${status.url}. Start it with: npm run cli -- tela start`);
  } else {
    lines.push(`Tela at ${status.url}: ${status.ready ? 'ready' : 'loading'}, ${status.managed ? 'started by this workspace' : 'not started by this workspace'}`);
    const old = status.version && compareVersions(status.version, status.neededVersion) < 0;
    lines.push(`Version: ${status.version} (needed: ${status.neededVersion} or later)${old ? ' – too old: update Tela with its installer' : ''}`);
    if (status.running !== undefined || status.waiting !== undefined) lines.push(`Generations: ${status.running ?? 0} running, ${status.waiting ?? 0} waiting`);
    if (status.vramTotalMb !== undefined) lines.push(`GPU memory: ${status.vramFreeMb !== undefined ? gb(status.vramFreeMb) : '?'} free of ${gb(status.vramTotalMb)}`);
    if (status.start) lines.push(`Started with: ${[status.start.checkpoint, status.start.textEncoder, status.start.lora].filter(Boolean).join(', ')}; GPU memory budget ${status.start.vramBudget}`);
    if (status.checkpoints) lines.push(`Checkpoints: ${status.checkpoints.join(', ') || 'none'}`);
  }
  lines.push(`Model folder: ${status.modelFolder}`);
  for (const set of status.sets) {
    const needed = set.neededBy.length ? ` · needed by ${set.neededBy.join(', ')}` : '';
    lines.push(`  ${set.set}: ${set.installed ? 'installed' : `${set.missing.length} of ${set.present.length + set.missing.length + set.odd.length} files missing`}${set.gated ? ' · gated' : ''}${needed}`);
  }
  return lines;
}

/** The tela catalog models the workspace's projects and series run on (their providers and model choice), by folder. */
export async function telaUsers(root: string, catalog: ModelsConfig): Promise<{ folder: string; models: string[] }[]> {
  const resolved = modelCatalog(catalog);
  const folders = [
    ...(await projectDirs(root)).map((dir) => join(dir, 'project.yaml')),
    ...(await seriesDirs(root)).map((dir) => join(dir, 'series.yaml')),
  ];
  const users: { folder: string; models: string[] }[] = [];
  for (const file of folders) {
    let config: unknown;
    try {
      config = parseYaml(await readFile(file, 'utf8'));
    } catch {
      continue;
    }
    if (!config || typeof config !== 'object' || !('providers' in config)) continue;
    let rows: ReturnType<typeof operationTable>;
    try {
      rows = operationTable(resolved, config as Parameters<typeof operationTable>[1]);
    } catch {
      continue;
    }
    const models = [...new Set(rows.filter((row) => row.resolution?.provider === 'tela').map((row) => row.resolution!.model.id))];
    if (models.length) users.push({ folder: relative(root, join(file, '..')), models });
  }
  return users;
}

export interface TelaCheckDeps extends TelaStatusDeps {
  findBinary?: TelaStartDeps['findBinary'];
  runVersion?: TelaStartDeps['runVersion'];
  readGpuMemory?: TelaStartDeps['readGpuMemory'];
  hfPresent?: () => Promise<boolean>;
}

/**
 * Doctor's Tela group: shown only when Tela is installed or a project names `tela`. A too-old Tela, a missing set of a
 * model a project uses, and a missing binary while a project uses `tela` are failures (required); the rest informs.
 */
export async function telaChecks(root: string, env: NodeJS.ProcessEnv = process.env, deps: TelaCheckDeps = {}): Promise<DoctorCheck[]> {
  const all = { ...realDeps, hfPresent: () => hfPresent(env), ...deps };
  let settings: ReturnType<typeof telaSettings>;
  const catalog = await loadModelsConfig(root).catch(() => undefined);
  const users = catalog ? await telaUsers(root, catalog) : [];
  const bin = (() => {
    try {
      settings = telaSettings(env);
      return all.findBinary(env, settings.bin);
    } catch {
      return undefined;
    }
  })();
  if (!bin && users.length === 0) return [];
  const check = (id: string, name: string, ok: boolean, detail: string, required = false): DoctorCheck => ({ id, name, ok, detail, required, group: 'local' });
  const checks: DoctorCheck[] = [];
  try {
    settings = telaSettings(env);
  } catch (error) {
    return [check('tela', 'Tela', false, (error as Error).message, true)];
  }
  const usedBy = users.map((user) => user.folder).join(', ');

  if (!bin) {
    checks.push(check('tela', 'Tela', false, `not installed: no "${settings.bin}" found, and ${usedBy} ${users.length === 1 ? 'uses' : 'use'} tela. Install Tela with its installer (docs/providers.md), or set TELA_BIN.`, true));
  } else {
    checks.push(check('tela', 'Tela', true, `${bin}${users.length ? `; used by ${usedBy}` : ''}`));
    const processEnv = telaProcessEnvironment(env, settings) as NodeJS.ProcessEnv;
    const version = parseTelaVersion(await all.runVersion(bin, processEnv).catch(() => ''));
    if (!version) checks.push(check('tela-version', 'Tela version', false, `"${bin} --version" names no version; coreslopper needs ${TELA_MINIMUM_VERSION} or later`, true));
    else if (compareVersions(version, TELA_MINIMUM_VERSION) < 0) {
      checks.push(check('tela-version', 'Tela version', false, `Tela ${version} is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later. Update Tela with its installer, then run tela start again.`, true));
    } else checks.push(check('tela-version', 'Tela version', true, `${version} (needed: ${TELA_MINIMUM_VERSION} or later)`));
    // The budget a start would use (HS-301).
    if (settings.vramBudget === 'auto') {
      const totalMb = await all.readGpuMemory(bin, processEnv).catch(() => undefined);
      const derived = totalMb === undefined ? undefined : autoVramBudget(totalMb);
      checks.push(
        derived
          ? check('tela-vram-budget', 'Tela GPU memory budget', true, `GPU memory budget ${derived} (auto, ${Math.round(totalMb! / 1024)} GB GPU)`)
          : check('tela-vram-budget', 'Tela GPU memory budget', false, 'auto, but the GPU memory could not be read (tela doctor --json); set TELA_VRAM_BUDGET to a size such as 12gb'),
      );
    } else checks.push(check('tela-vram-budget', 'Tela GPU memory budget', true, `GPU memory budget ${settings.vramBudget} (TELA_VRAM_BUDGET)`));
  }

  const status = await telaStatus(root, env, all);
  checks.push(
    status.reachable
      ? check(
          'tela-server',
          'Tela server',
          true,
          `${status.ready ? 'ready' : 'loading'} at ${status.url}, ${status.managed ? 'started by this workspace' : 'not started by this workspace'} (version ${status.version})`,
        )
      : check('tela-server', 'Tela server', false, `not reachable at ${status.url} (only needed when a provider is tela; start it with npm run cli -- tela start)`),
  );

  // One line per set a model of a project needs.
  const used = new Set(users.flatMap((user) => user.models));
  let anyMissing = false;
  for (const set of status.sets) {
    const models = set.neededBy.filter((model) => used.has(model));
    if (models.length === 0) continue;
    if (set.installed) {
      checks.push(check(`tela-set-${set.set}`, `Tela model set ${set.set}`, true, `installed; needed by ${models.join(', ')}`));
      continue;
    }
    anyMissing = true;
    const gated = set.gated ? ` Log in first: hf auth login, and accept the licence at ${set.gatedSources.map((repo) => `https://huggingface.co/${repo}`).join(' and ')}.` : '';
    checks.push(
      check(
        `tela-set-${set.set}`,
        `Tela model set ${set.set}`,
        false,
        `missing ${[...set.missing, ...set.odd].join(', ')}; needed by ${models.join(', ')}. Run: npm run cli -- tela install ${set.set}.${gated}`,
        true,
      ),
    );
  }
  if (anyMissing || used.size > 0) {
    const hf = await all.hfPresent();
    checks.push(check('tela-hf', 'hf command', hf, hf ? 'found (downloads the model sets)' : 'missing: tela install needs it. Install it with: pip install -U huggingface_hub'));
  }
  return checks;
}
