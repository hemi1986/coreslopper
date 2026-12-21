import { ConfigError } from './errors.js';
import type { GpuRentalRecord, GpuShutdownReason } from './schema.js';

/**
 * GPU rental (AGG-GpuRental, ADR 0059): the rules of renting one GPU on vast.ai for the `vast` provider. Pure
 * functions; the vast.ai calls live in `packages/providers/src/vast.ts`, the command in `packages/cli/src/gpu.ts`.
 */

/** vast.ai's MiniMax H3 ComfyUI template (ST-070, F10 in docs/research/vast-gpu-rental.md). */
export const VAST_DEFAULT_TEMPLATE = '6c54167e40e8ceed220393d585126a1c';

/** A rental not ready within this time of being rented is shut down, unless its record names a longer boot limit. */
export const GPU_BOOT_LIMIT_MS = 20 * 60_000;

/** The boot limit of a rental: its record's own (a rental with larger downloads waits longer), else the default. */
export function gpuBootLimitMs(record?: Pick<GpuRentalRecord, 'boot_limit_minutes'>): number {
  return record?.boot_limit_minutes !== undefined ? record.boot_limit_minutes * 60_000 : GPU_BOOT_LIMIT_MS;
}

export interface VastConfig {
  apiKey: string;
  /** The wanted GPU names, in the order given. */
  gpus: string[];
  maxPricePerHour: number;
  diskGb: number;
  /** The least download bandwidth a host must offer, in Mbit/s: the boot downloads 89 GB or more. */
  minDownloadMbps: number;
  idleMinutes: number;
  maxHours: number;
  template: string;
}

function positiveNumber(env: Record<string, string | undefined>, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new ConfigError(`${name} must be a positive number in .env (got "${raw}").`);
  }
  return value;
}

/** The most a rental may cost per hour (`VAST_MAX_PRICE_PER_HOUR`, default 1.5); an invalid value is a configuration error. */
export function vastMaxPricePerHour(env: Record<string, string | undefined>): number {
  return positiveNumber(env, 'VAST_MAX_PRICE_PER_HOUR', 1.5);
}

/** The rental settings from `.env`; a missing key or an invalid value is a configuration error. */
export function readVastConfig(env: Record<string, string | undefined>): VastConfig {
  const apiKey = env.VAST_API_KEY?.trim();
  if (!apiKey) throw new ConfigError('VAST_API_KEY is missing in .env.');
  const gpus = (env.VAST_GPU ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return {
    apiKey,
    gpus: gpus.length ? gpus : ['RTX PRO 6000 S'],
    maxPricePerHour: vastMaxPricePerHour(env),
    diskGb: positiveNumber(env, 'VAST_DISK_GB', 150),
    minDownloadMbps: positiveNumber(env, 'VAST_MIN_DOWNLOAD_MBPS', 2000),
    idleMinutes: positiveNumber(env, 'VAST_IDLE_MINUTES', 30),
    maxHours: positiveNumber(env, 'VAST_MAX_HOURS', 8),
    template: env.VAST_TEMPLATE?.trim() || VAST_DEFAULT_TEMPLATE,
  };
}

/** The watchdog's settings: the limits it can use, and what was wrong with the others. */
export interface VastWatchConfig {
  apiKey: string;
  /** Undefined when VAST_IDLE_MINUTES is invalid: the idle limit is not applied. */
  idleMinutes?: number;
  /** VAST_MAX_HOURS, or its default of 8 when the value is invalid. */
  maxHours: number;
  /** The configuration errors behind a limit that was not taken from `.env`. */
  problems: string[];
}

/**
 * The watchdog's reading of `.env`: an invalid limit never switches the guard off. An invalid `VAST_MAX_HOURS`
 * falls back to 8 hours, an invalid `VAST_IDLE_MINUTES` leaves the idle limit out; both are named in `problems`.
 * Only a missing key is a configuration error.
 */
export function readVastWatchConfig(env: Record<string, string | undefined>): VastWatchConfig {
  const apiKey = env.VAST_API_KEY?.trim();
  if (!apiKey) throw new ConfigError('VAST_API_KEY is missing in .env.');
  const problems: string[] = [];
  let idleMinutes: number | undefined;
  try {
    idleMinutes = positiveNumber(env, 'VAST_IDLE_MINUTES', 30);
  } catch (error) {
    problems.push(`${(error as Error).message} The idle limit is not applied.`);
  }
  let maxHours = 8;
  try {
    maxHours = positiveNumber(env, 'VAST_MAX_HOURS', 8);
  } catch (error) {
    problems.push(`${(error as Error).message} The max runtime is 8 h.`);
  }
  return { apiKey, ...(idleMinutes !== undefined ? { idleMinutes } : {}), maxHours, problems };
}

/** The label that marks a workspace's rental on vast.ai. */
export function gpuRentalLabel(workspaceName: string): string {
  return `coreslopper:${workspaceName}`;
}

/** An offer as the rental rules see it. */
export interface GpuOffer {
  id: string;
  gpu: string;
  hourlyPrice: number;
  verified: boolean;
  onDemand: boolean;
}

function sameGpu(a: string, b: string): boolean {
  const normal = (name: string) => name.replace(/_/g, ' ').trim().toLowerCase();
  return normal(a) === normal(b);
}

export type OfferChoice =
  | { offer: GpuOffer }
  | { refused: string; cheapestHourlyPrice?: number };

function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** A price over the cap, with as many decimals as it takes not to read as the cap itself. */
function overCap(price: number, cap: number): string {
  for (const digits of [2, 3, 4]) {
    if (price.toFixed(digits) !== cap.toFixed(digits)) return `$${price.toFixed(digits)}`;
  }
  return `$${price.toFixed(4)}`;
}

/**
 * The cheapest on-demand, verified offer of a wanted GPU at most the price cap; without one, the refusal names
 * the cheapest offer of the wanted GPUs.
 */
export function pickGpuOffer(offers: GpuOffer[], config: Pick<VastConfig, 'gpus' | 'maxPricePerHour'>): OfferChoice {
  const fitting = offers
    .filter((offer) => offer.verified && offer.onDemand && config.gpus.some((gpu) => sameGpu(gpu, offer.gpu)))
    .filter((offer) => Number.isFinite(offer.hourlyPrice) && offer.hourlyPrice > 0)
    .sort((a, b) => a.hourlyPrice - b.hourlyPrice);
  const cheapest = fitting[0];
  if (cheapest && cheapest.hourlyPrice <= config.maxPricePerHour) return { offer: cheapest };
  const wanted = `No ${config.gpus.join(' or ')} under ${usd(config.maxPricePerHour)}/h.`;
  if (!cheapest) return { refused: `${wanted} None is offered now. Try later.` };
  return {
    refused: `${wanted} Cheapest now: ${overCap(cheapest.hourlyPrice, config.maxPricePerHour)}/h. Raise VAST_MAX_PRICE_PER_HOUR or try later.`,
    cheapestHourlyPrice: cheapest.hourlyPrice,
  };
}

/** A rental's cost: its hourly price times its running time. */
export function gpuRentalCost(hourlyPrice: number, runningMs: number): number {
  return (hourlyPrice * Math.max(0, runningMs)) / 3_600_000;
}

export const GPU_ALREADY_ACTIVE = 'a vast GPU is already active';

export function gpuBootTimeoutMessage(cost: number, limitMinutes = GPU_BOOT_LIMIT_MS / 60_000): string {
  return `The GPU did not become ready within ${limitMinutes} min and was shut down; cost so far ${usd(cost)}.`;
}

/** vast.ai's own refusal for too little credit, with the way out. */
export function gpuCreditMessage(vastMessage: string): string {
  return `${vastMessage.trim().replace(/[.\s]*$/, '.')} Top up your vast.ai credit.`;
}

export const GPU_NONE_ACTIVE = 'no vast GPU is active';

/** Why a vast generation cannot run: no rental is ready (G11 texts). */
export const GPU_NOT_READY = 'No vast GPU is ready. Rent one with gpu up or Rent GPU in the board.';

/**
 * The `.env` keys of the ready rental's ComfyUI: its HTTPS tunnel URL and its access token. `gpu up` writes them once
 * the rental is ready, `gpu down` and the watchdog's shutdown remove them; they are never put in `gpu/rentals.json`.
 */
export const VAST_SERVER_KEYS = { url: 'VAST_COMFYUI_URL', token: 'VAST_COMFYUI_TOKEN' } as const;

/** A batch that needs the vast GPU found no ready rental, or the rental vanished; `cause` is what failed. */
export class GpuNotReadyError extends ConfigError {
  constructor(options?: ErrorOptions) {
    super(GPU_NOT_READY, options);
    this.name = 'GpuNotReadyError';
  }
}

/** The ready rental's ComfyUI from the environment; a `GpuNotReadyError` without its URL or token. */
export function readVastServer(env: Record<string, string | undefined>): { serverUrl: string; token: string } {
  const serverUrl = env[VAST_SERVER_KEYS.url]?.trim();
  const token = env[VAST_SERVER_KEYS.token]?.trim();
  if (!serverUrl || !token) throw new GpuNotReadyError();
  return { serverUrl: serverUrl.replace(/\/+$/, ''), token };
}

/**
 * A rental record completed by its shutdown: the running time from rented to shut down and its cost. A record
 * without its price or its start keeps the shutdown, but no cost.
 */
export function shutDownGpuRental(record: GpuRentalRecord, reason: GpuShutdownReason, at: Date): GpuRentalRecord {
  const closed: GpuRentalRecord = { ...record, shut_down_at: at.toISOString(), shutdown_reason: reason };
  if (!record.rented_at) return closed;
  const runningMs = Math.max(0, at.getTime() - Date.parse(record.rented_at));
  closed.running_seconds = runningMs / 1000;
  if (record.hourly_price !== undefined) closed.cost_usd = gpuRentalCost(record.hourly_price, runningMs);
  return closed;
}

/** What the watchdog round knows of one rental (EVT-GpuRentalOverdue, POL-ShutDownIdleGpu). */
export interface GpuRentalActivity {
  /** When the rental was rented; for a rental found only by its label, vast.ai's start time. */
  startedAt?: string;
  /** When it became ready; without it, idle time counts from `startedAt`. */
  readyAt?: string;
  /** When the last vast generation of the workspace ended. */
  lastVastGenerationAt?: string;
  /** A vast generation runs or waits in a queue of the workspace (or a queue could not be read). */
  vastBusy: boolean;
  /**
   * False when idle time cannot be counted: the rental is still booting (its boot belongs to `gpu up`), its
   * record could not be read, or `VAST_IDLE_MINUTES` is invalid. The max runtime applies all the same.
   */
  countIdle?: boolean;
}

/** EVT-GpuRentalOverdue: why the rental is due for shutdown, with its idle and running time. */
export interface GpuRentalOverdue {
  reason: Extract<GpuShutdownReason, 'idle' | 'max runtime'>;
  idleMs?: number;
  runningMs: number;
}

function timeOf(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

/**
 * POL-ShutDownIdleGpu: a rental is overdue once it has run `maxHours`, whatever runs on it, or once no vast
 * generation ran or waited for `idleMinutes` since it became ready or since the last vast generation ended. A
 * rental without any known start is never due here: its time cannot be counted (the watchdog warns about it).
 */
export function gpuRentalOverdue(
  activity: GpuRentalActivity,
  config: { idleMinutes?: number; maxHours: number },
  now: Date,
): GpuRentalOverdue | undefined {
  const started = timeOf(activity.startedAt);
  if (started === undefined) return undefined;
  const runningMs = Math.max(0, now.getTime() - started);
  const idleFrom = Math.max(timeOf(activity.readyAt) ?? started, timeOf(activity.lastVastGenerationAt) ?? -Infinity);
  const idleMs = activity.vastBusy || activity.countIdle === false ? undefined : Math.max(0, now.getTime() - idleFrom);
  if (runningMs >= config.maxHours * 3_600_000) return { reason: 'max runtime', runningMs, ...(idleMs !== undefined ? { idleMs } : {}) };
  if (idleMs !== undefined && config.idleMinutes !== undefined && idleMs >= config.idleMinutes * 60_000) return { reason: 'idle', idleMs, runningMs };
  return undefined;
}
