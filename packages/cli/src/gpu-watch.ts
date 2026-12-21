import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  asErrorMessage,
  gpuRentalOverdue,
  providerForRole,
  gpuBootLimitMs,
  ProvidersSchema,
  readVastWatchConfig,
  type GpuRentalRecord,
  type GpuRentalOverdue,
  type ProjectConfig,
} from '@coreslopper/core';
import { VastClient, type FetchLike } from '@coreslopper/providers';
import { shutDownRental, workspaceRentalLabel, type GpuShutDown } from './gpu.js';
import { readGpuRental } from './gpu-rentals.js';
import { vastRunningCount } from './gpu-server.js';
import { projectDirs, seriesDirs } from './workspace-dirs.js';

/**
 * POL-ShutDownIdleGpu (ST-073, ADR 0059): the watchdog round's GPU check. It asks vast.ai for the workspace's
 * rentals by their label – whatever their state, so a stopped one counts as well – and shuts down (CMD-ShutDownGpu)
 * one that has run `VAST_MAX_HOURS`, or that no vast generation used or waited for in `VAST_IDLE_MINUTES`.
 */

/** The provider every vast generation runs on. */
const VAST = 'vast';

/** Queue statuses that mean a generation runs or waits for its turn. */
const WAITING = new Set(['pending', 'generating']);

export interface GpuWatchOptions {
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

export interface GpuWatchShutDown extends GpuShutDown {
  /** EVT-GpuRentalOverdue: the idle and running time that made it due. */
  overdue: GpuRentalOverdue;
}

export interface GpuWatchResult {
  shutDown: GpuWatchShutDown[];
  /** Rentals that keep running. */
  kept: string[];
  /** Configuration errors in the limits; the watchdog applied the defaults named in each. */
  problems: string[];
}

/** What the workspace's queues and manifests say about vast generations. */
export interface VastActivity {
  busy: boolean;
  /**
   * How many vast items are generating or pending in the workspace's queues, plus the vast generations running
   * outside a queue (RM-GpuStatus, ST-077).
   */
  waiting: number;
  lastEndedAt?: string;
  /** Folders whose configuration or queue could not be read; they count as busy. */
  unreadable: string[];
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

type Providers = Pick<ProjectConfig, 'providers'>;

/**
 * The providers of a project or series, read with the schema; undefined when they are not valid, so the folder
 * cannot generate at all (loading the project fails the same way).
 */
function providersOf(raw: unknown): Providers | undefined {
  const providers = raw && typeof raw === 'object' ? (raw as { providers?: unknown }).providers : undefined;
  const parsed = ProvidersSchema.safeParse(providers);
  return parsed.success ? { providers: parsed.data } : undefined;
}

type QueueFile = { items?: Array<{ status?: unknown; provider?: unknown; item?: { role?: unknown } }> };

/** Whether a queue item's next generation runs on vast: its own provider for the next attempt, else its role's. */
function isVastItem(entry: NonNullable<QueueFile['items']>[number], config: Providers): boolean {
  if (typeof entry.provider === 'string' && entry.provider) return entry.provider === VAST;
  const role = typeof entry.item?.role === 'string' ? entry.item.role : undefined;
  if (!role) return false;
  return providerForRole(config, role) === VAST;
}

/** The newest `createdAt` of a vast generation in a manifest. */
function lastVastGeneration(manifest: string): string | undefined {
  let last: string | undefined;
  for (const line of manifest.split('\n')) {
    if (!line.trim()) continue;
    let record: { provider?: unknown; createdAt?: unknown };
    try {
      record = JSON.parse(line) as typeof record;
    } catch {
      continue; // a torn line
    }
    if (record.provider !== VAST || typeof record.createdAt !== 'string' || !Number.isFinite(Date.parse(record.createdAt))) continue;
    if (!last || Date.parse(record.createdAt) > Date.parse(last)) last = record.createdAt;
  }
  return last;
}

/** The project and series folders whose clips or lip-sync run on vast; an unreadable configuration is left out. */
export async function vastProjects(root: string): Promise<string[]> {
  const folders = [
    ...(await projectDirs(root)).map((dir) => ({ dir, config: 'project.yaml' })),
    ...(await seriesDirs(root)).map((dir) => ({ dir, config: 'series.yaml' })),
  ];
  const found: string[] = [];
  for (const { dir, config } of folders) {
    let providers: Providers | undefined;
    try {
      providers = providersOf(parseYaml((await readText(join(dir, config))) ?? ''));
    } catch {
      continue;
    }
    if (!providers) continue;
    if (providers.providers.video === VAST || providerForRole(providers, 'video.lipsync') === VAST) found.push(dir);
  }
  return found;
}

/** Every queue and manifest of the workspace's projects and series canons. */
export async function vastActivity(root: string): Promise<VastActivity> {
  const activity: VastActivity = { busy: false, waiting: 0, unreadable: [] };
  // A vast generation outside a queue (generate, patch, voice-track) leaves a marker while it runs.
  try {
    const running = await vastRunningCount(root);
    if (running) activity.busy = true;
    activity.waiting += running;
  } catch {
    activity.unreadable.push(join(root, '.cache', 'vast-running'));
    activity.busy = true;
  }
  const folders = [
    ...(await projectDirs(root)).map((dir) => ({ dir, config: 'project.yaml' })),
    ...(await seriesDirs(root)).map((dir) => ({ dir, config: 'series.yaml' })),
  ];
  for (const { dir, config } of folders) {
    try {
      const providers = providersOf(parseYaml((await readText(join(dir, config))) ?? ''));
      const queueText = await readText(join(dir, 'assets', 'queue.json'));
      // Providers the schema rejects cannot generate: their queue waits for nothing.
      if (queueText !== undefined && providers) {
        const queue = JSON.parse(queueText) as QueueFile;
        if (!Array.isArray(queue.items)) throw new Error('queue.json has no items');
        const waiting = queue.items.filter((entry) => typeof entry.status === 'string' && WAITING.has(entry.status) && isVastItem(entry, providers)).length;
        if (waiting) activity.busy = true;
        activity.waiting += waiting;
      }
      const ended = lastVastGeneration((await readText(join(dir, 'assets', 'manifest.jsonl'))) ?? '');
      if (ended && (!activity.lastEndedAt || Date.parse(ended) > Date.parse(activity.lastEndedAt))) activity.lastEndedAt = ended;
    } catch {
      activity.unreadable.push(dir);
      activity.busy = true;
    }
  }
  return activity;
}

function minutes(ms: number | undefined): string {
  return ms === undefined ? '–' : `${Math.floor(ms / 60_000)} min`;
}

/**
 * One check of the workspace's GPU rentals; shuts down every one that is overdue. No part of the workspace that
 * cannot be read switches the max runtime off: an invalid limit falls back to its default, a record that cannot be
 * read falls back to vast.ai's start time, and a queue that cannot be read only keeps the idle limit from applying.
 */
export async function gpuWatch(options: GpuWatchOptions): Promise<GpuWatchResult> {
  const config = readVastWatchConfig(options.env ?? process.env);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? console.log;
  const label = workspaceRentalLabel(options.root);
  const client = new VastClient({ apiKey: config.apiKey, fetchImpl: options.fetchImpl, ...(options.sleep ? { sleep: options.sleep } : {}) });
  const result: GpuWatchResult = { shutDown: [], kept: [], problems: config.problems };
  for (const problem of config.problems) log(problem);

  // Read before vast.ai is asked, and again right before an idle shutdown.
  const activity = await vastActivity(options.root);
  const instances = await client.instancesLabelled(label);
  if (!instances.length) return result;

  for (const dir of activity.unreadable) log(`Could not read the queue of ${dir}; the GPU rental is not shut down as idle.`);
  const failures: string[] = [];
  for (const instance of instances) {
    let record: GpuRentalRecord | undefined;
    let recordUnreadable = false;
    try {
      record = await readGpuRental(options.root, instance.id);
    } catch (error) {
      recordUnreadable = true;
      log(`The GPU rental record could not be read (${asErrorMessage(error)}); rental ${instance.id} counts from vast.ai's start time, and the idle limit is not applied.`);
    }
    const startedAt = record?.rented_at ?? instance.startedAt;
    if (!startedAt) {
      log(`GPU rental ${instance.id} has no start time, so the watchdog cannot count its running time. Shut it down with gpu down if it is not in use.`);
      result.kept.push(instance.id);
      continue;
    }
    // Its boot belongs to gpu up, which shuts it down after the boot limit: idle time starts once it is ready.
    const booting =
      record !== undefined &&
      !record.shut_down_at &&
      !record.ready_at &&
      record.rented_at !== undefined &&
      now().getTime() - Date.parse(record.rented_at) < gpuBootLimitMs(record);
    const overdue = gpuRentalOverdue(
      {
        startedAt,
        ...(record?.ready_at ? { readyAt: record.ready_at } : {}),
        ...(activity.lastEndedAt ? { lastVastGenerationAt: activity.lastEndedAt } : {}),
        vastBusy: activity.busy,
        countIdle: !booting && !recordUnreadable,
      },
      config,
      now(),
    );
    if (!overdue) {
      result.kept.push(instance.id);
      continue;
    }
    if (overdue.reason === 'idle' && (await vastActivity(options.root)).busy) {
      log(`GPU rental ${instance.id} is kept: a vast item started waiting while the watchdog checked it.`);
      result.kept.push(instance.id);
      continue;
    }
    log(`GPU rental ${instance.id} is overdue (${overdue.reason}): idle ${minutes(overdue.idleMs)}, running ${minutes(overdue.runningMs)}.`);
    try {
      const entry = await shutDownRental({ client, root: options.root, instance, label, reason: overdue.reason, now, log });
      result.shutDown.push({ ...entry, overdue });
    } catch (error) {
      failures.push(asErrorMessage(error));
    }
  }
  if (failures.length) throw new Error(failures.join(' '));
  return result;
}
