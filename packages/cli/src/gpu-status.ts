import { asErrorMessage, gpuBootLimitMs, gpuRentalCost, readVastWatchConfig, type GpuRentalRecord } from '@coreslopper/core';
import { VastClient, type FetchLike, type VastInstance } from '@coreslopper/providers';
import { rentInProgress, workspaceRentalLabel } from './gpu.js';
import { readGpuRental } from './gpu-rentals.js';
import { vastActivity, vastProjects } from './gpu-watch.js';

/**
 * RM-GpuStatus (ST-077, G11): the state of the workspace's vast GPU rental for `gpu status` and the board's chip.
 * The state is read from vast.ai by the rental label, so a rental left behind by a crash is shown as well; the
 * local record adds when it became ready and whether it was shut down.
 */

export type GpuRentalState = 'off' | 'starting' | 'ready' | 'stopping';

export interface GpuStatus {
  /** Whether the board shows the chip: a key is set, or a project uses vast. */
  shown: boolean;
  /** Projects or series whose clips or lip-sync run on vast. */
  vastProjects: number;
  /** "VAST_API_KEY is missing in .env." when no key is set. */
  missingKey?: string;
  /** vast.ai could not be asked; the state is then unknown. */
  error?: string;
  state: GpuRentalState;
  instanceId?: string;
  gpu?: string;
  hourlyPrice?: number;
  runningSeconds?: number;
  costSoFar?: number;
  /** Idle time left before the watchdog shuts a ready rental down; absent while it is not counted. */
  idleLeftSeconds?: number;
  /** Vast items generating or pending in the workspace's queues, and vast generations running outside a queue. */
  waiting: number;
  /**
   * A rental `starting` for longer than the boot limit with no live `gpu up` holding the rent lock: left behind
   * mid-boot, it bills without ever becoming ready, so the panel offers Shut down for it.
   */
  bootOverdue?: boolean;
  /** The boot limit the overdue check used, in minutes. */
  bootLimitMinutes?: number;
}

export interface GpuStatusOptions {
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: () => Date;
}

/** off → nothing listed; stopping → its record is closed; ready → ready_at, or a running rental without a record. */
function stateOf(instance: VastInstance, record: GpuRentalRecord | undefined): GpuRentalState {
  if (record?.shut_down_at) return 'stopping';
  if (record?.ready_at) return 'ready';
  if (!record && instance.status === 'running') return 'ready';
  return 'starting';
}

export async function gpuStatus(options: GpuStatusOptions): Promise<GpuStatus> {
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date());
  const projects = (await vastProjects(options.root)).length;
  let config: ReturnType<typeof readVastWatchConfig>;
  try {
    config = readVastWatchConfig(env);
  } catch (error) {
    return { shown: projects > 0, vastProjects: projects, missingKey: asErrorMessage(error), state: 'off', waiting: 0 };
  }
  const activity = await vastActivity(options.root);
  const base: GpuStatus = { shown: true, vastProjects: projects, state: 'off', waiting: activity.waiting };
  const client = new VastClient({ apiKey: config.apiKey, fetchImpl: options.fetchImpl });
  let instances: VastInstance[];
  try {
    instances = await client.instancesLabelled(workspaceRentalLabel(options.root));
  } catch (error) {
    return { ...base, error: asErrorMessage(error) };
  }
  const instance = instances[0];
  if (!instance) return base;
  const record = await readGpuRental(options.root, instance.id).catch(() => undefined);
  const state = stateOf(instance, record);
  const startedAt = record?.rented_at ?? instance.startedAt;
  const hourlyPrice = instance.hourlyPrice ?? record?.hourly_price;
  const gpu = instance.gpu ?? record?.gpu;
  const status: GpuStatus = { ...base, state, instanceId: instance.id, ...(gpu ? { gpu } : {}), ...(hourlyPrice !== undefined ? { hourlyPrice } : {}) };
  const started = startedAt ? Date.parse(startedAt) : NaN;
  if (Number.isFinite(started)) {
    const runningMs = Math.max(0, now().getTime() - started);
    status.runningSeconds = Math.round(runningMs / 1000);
    if (hourlyPrice !== undefined) status.costSoFar = gpuRentalCost(hourlyPrice, runningMs);
    if (state === 'starting' && runningMs > gpuBootLimitMs(record) && !(await rentInProgress(options.root))) {
      status.bootOverdue = true;
      status.bootLimitMinutes = gpuBootLimitMs(record) / 60_000;
    }
    // The watchdog's idle count (POL-ShutDownIdleGpu): from ready, or from the last vast generation; none while busy.
    if (state === 'ready' && !activity.busy && config.idleMinutes !== undefined) {
      const ready = record?.ready_at ? Date.parse(record.ready_at) : started;
      const ended = activity.lastEndedAt ? Date.parse(activity.lastEndedAt) : -Infinity;
      const idleMs = Math.max(0, now().getTime() - Math.max(Number.isFinite(ready) ? ready : started, ended));
      status.idleLeftSeconds = Math.max(0, Math.round((config.idleMinutes * 60_000 - idleMs) / 1000));
    }
  }
  return status;
}

/** Running time as h:mm (G11: `0:42`). */
export function gpuClock(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}

function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** The chip's text (G11). */
export function gpuChipText(status: Pick<GpuStatus, 'state' | 'hourlyPrice' | 'runningSeconds' | 'costSoFar'>): string {
  if (status.state === 'starting') return 'vast GPU: starting…';
  if (status.state === 'stopping') return 'vast GPU: stopping…';
  if (status.state === 'off') return 'vast GPU: off';
  const parts = ['vast GPU: ready'];
  if (status.hourlyPrice !== undefined) parts.push(`${usd(status.hourlyPrice)}/h`);
  if (status.runningSeconds !== undefined) parts.push(gpuClock(status.runningSeconds));
  if (status.costSoFar !== undefined) parts.push(usd(status.costSoFar));
  return parts.join(' · ');
}

/** `gpu status`: the state, then price, running time, cost so far and idle time left. */
export function formatGpuStatus(status: GpuStatus): string {
  if (status.missingKey) return `vast GPU: off\n${status.missingKey}`;
  if (status.error) return `vast GPU: unknown\nvast.ai could not be asked: ${status.error}`;
  const lines = [`vast GPU: ${status.state}`];
  if (status.state === 'off') return lines.join('\n');
  if (status.gpu || status.instanceId) lines.push(`GPU: ${status.gpu ?? 'unknown'}${status.instanceId ? ` (rental ${status.instanceId})` : ''}`);
  lines.push(`Price: ${status.hourlyPrice !== undefined ? `${usd(status.hourlyPrice)}/h` : 'unknown'}`);
  lines.push(`Running: ${status.runningSeconds !== undefined ? gpuClock(status.runningSeconds) : 'unknown'}`);
  lines.push(`Cost so far: ${status.costSoFar !== undefined ? usd(status.costSoFar) : 'unknown'}`);
  if (status.state === 'ready') lines.push(`Idle time left: ${idleLeftText(status)}`);
  if (status.bootOverdue) lines.push(`Not ready after ${(status.bootLimitMinutes ?? 20)} min and no gpu up is waiting for it: shut it down with gpu down.`);
  if (status.waiting) lines.push(waitingText(status.waiting));
  return lines.join('\n');
}

/** Idle time left in minutes, or why it is not counted. */
export function idleLeftText(status: Pick<GpuStatus, 'idleLeftSeconds' | 'waiting'>): string {
  if (status.idleLeftSeconds !== undefined) return `${Math.ceil(status.idleLeftSeconds / 60)} min`;
  return status.waiting ? 'not counted – vast items are waiting' : 'not counted';
}

/** "2 vast items are waiting." */
export function waitingText(count: number): string {
  return count === 1 ? '1 vast item is waiting.' : `${count} vast items are waiting.`;
}
