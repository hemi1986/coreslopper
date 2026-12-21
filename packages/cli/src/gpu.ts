import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  ConfigError,
  GPU_ALREADY_ACTIVE,
  GPU_BOOT_LIMIT_MS,
  GPU_NONE_ACTIVE,
  ValidationError,
  asErrorMessage,
  gpuBootTimeoutMessage,
  gpuCreditMessage,
  gpuRentalCost,
  gpuRentalLabel,
  pickGpuOffer,
  readVastConfig,
  type GpuRentalRecord,
  type GpuShutdownReason,
} from '@coreslopper/core';
import {
  H3_MAX_NODE_PACKS,
  VastApiError,
  VastClient,
  VastUncertainError,
  h3MaxDownloadGb,
  h3MaxDownloads,
  parseH3Weights,
  type FetchLike,
  type H3Weights,
  type VastInstance,
} from '@coreslopper/providers';
import { readGpuRental, readGpuRentals, recordGpuReady, recordGpuRented, recordGpuShutDown } from './gpu-rentals.js';
import { processAlive, removeVastServer, writeVastServer } from './gpu-server.js';

/** CMD-RentGpu (ST-071, ADR 0059): `gpu up` rents one GPU on vast.ai for the `vast` provider. */

/** The signals an interrupted boot reacts to. */
export interface SignalSource {
  on(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
  off(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
}

export interface GpuUpOptions {
  /** The workspace root; its folder name is the workspace name in the rental label. */
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  /** The instance portal's HTTPS client (self-signed certificate); defaults to the provider's own. */
  portalFetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** Wait between two readiness checks while the rental boots. */
  pollMs?: number;
  /** Where SIGINT and SIGTERM come from; defaults to the process. */
  signals?: SignalSource;
  /** Each step of the rent as it happens, with its line (the board streams it as the answer to Rent GPU, ST-077). */
  progress?: (step: GpuUpStep, line: string) => void;
  /** The Max graph's weights to download besides int8 (`--weights`); default `VAST_H3_WEIGHTS`. */
  weights?: string[];
}

/** The steps of a rent the board shows while it waits (G9 amended). */
export type GpuUpStep = 'rented' | 'booting' | 'ready';

/** EVT-GpuRented and EVT-GpuReady of one rental. */
export interface GpuRental {
  instanceId: string;
  label: string;
  gpu: string;
  hourlyPrice: number;
  rentedAt: string;
  serverUrl: string;
  bootSeconds: number;
}

/** vast.ai states from which a rental never reaches running (F5). */
const DEAD_STATES = new Set(['exited', 'unknown', 'offline']);

export const GPU_RENT_IN_PROGRESS = 'A GPU is already being rented in this workspace.';

/** The refusal while the rent lock is held, with the way out. */
export function rentInProgressMessage(lockPath: string): string {
  return `${GPU_RENT_IN_PROGRESS} If no gpu up is running, delete ${lockPath}.`;
}

/** The rental label of a workspace: `coreslopper:<workspace folder name>`. */
export function workspaceRentalLabel(root: string): string {
  return gpuRentalLabel(basename(resolve(root)));
}

/** The lock that keeps two `gpu up` runs of one workspace apart (git-ignored `.cache/`). */
export function gpuUpLockPath(root: string): string {
  return join(resolve(root), '.cache', 'gpu-up.lock');
}

async function lockHolder(path: string): Promise<number> {
  return Number((await readFile(path, 'utf8').catch(() => '')).trim());
}

/** Whether a live `gpu up` (terminal or board) holds the workspace's rent lock. */
export async function rentInProgress(root: string): Promise<boolean> {
  return processAlive(await lockHolder(gpuUpLockPath(root)));
}

/** A takeover guard older than this belongs to a run that died while taking over. */
const TAKEOVER_GUARD_MS = 60_000;

/**
 * Take over a stale lock atomically. Only the run that creates the takeover guard (O_EXCL) may replace the lock;
 * it checks the holder again, renames its own file over the lock (the lock file never disappears, so no run can
 * slip in with O_EXCL), and re-reads it to confirm.
 */
async function takeOverStaleLock(path: string, own: string): Promise<boolean> {
  const guard = `${path}.takeover`;
  try {
    await writeFile(guard, own, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    const age = await stat(guard).then((info) => Date.now() - info.mtimeMs, () => 0);
    if (age > TAKEOVER_GUARD_MS) await unlink(guard).catch(() => undefined);
    return false;
  }
  try {
    if (processAlive(await lockHolder(path))) return false;
    const temporary = `${path}.${own}.${randomBytes(4).toString('hex')}`;
    await writeFile(temporary, own);
    await rename(temporary, path);
    return (await readFile(path, 'utf8')).trim() === own;
  } finally {
    await unlink(guard).catch(() => undefined);
  }
}

/** Take the workspace's rent lock (O_EXCL); a lock of a dead process is taken over. Returns the release. */
async function takeRentLock(root: string): Promise<() => Promise<void>> {
  const path = gpuUpLockPath(root);
  await mkdir(join(resolve(root), '.cache'), { recursive: true });
  const own = String(process.pid);
  const release = async () => {
    if ((await lockHolder(path)) === process.pid) await unlink(path).catch(() => undefined);
  };
  try {
    await writeFile(path, own, { flag: 'wx' });
    return release;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  if (!processAlive(await lockHolder(path)) && (await takeOverStaleLock(path, own))) return release;
  throw new ValidationError(rentInProgressMessage(path));
}

function isCreditRefusal(error: unknown): error is VastApiError {
  return (
    error instanceof VastApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    /credit|balance|insufficient|funds/i.test(error.vastMessage ?? '')
  );
}

function clock(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function usd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** The text appended when a shutdown failed: the rental may still cost money. */
export function shutdownFailedText(reason: unknown): string {
  return `Shutting the rental down failed: ${asErrorMessage(reason).replace(/[.\s]*$/, '')}. It may still be billing – check vast.ai.`;
}

/** The text appended when a shutdown could not be recorded in the workspace. */
export function recordFailedText(reason: unknown): string {
  return `Its cost could not be recorded: ${asErrorMessage(reason).replace(/[.\s]*$/, '')}.`;
}

class Interrupted extends Error {}

/** A booting rental that was shut down by someone else (`gpu down`, the board): nothing is left to destroy. */
class GoneElsewhere extends Error {}

export const GPU_SHUT_DOWN_ELSEWHERE = 'The GPU rental was shut down by gpu down.';

/** `gpu up` ended because the rental was shut down while it booted; not a failure – the command exits 0. */
export class GpuShutDownElsewhere extends Error {
  constructor(readonly instanceId: string) {
    super(GPU_SHUT_DOWN_ELSEWHERE);
    this.name = 'GpuShutDownElsewhere';
  }
}

/** A boot failure whose rental was already shut down (or tried to be); its message is final. */
class BootEnded extends Error {}

/** The largest on-start script vast.ai takes (F4 in docs/research/vast-gpu-rental.md). */
export const VAST_ONSTART_LIMIT = 4048;

/** The ComfyUI image the rental runs: the template's own image at the version the MiniMax H3 Max graph needs (0.47+). */
export const VAST_COMFY_IMAGE = 'vastai/comfy:v0.49.0-cuda-13.2-py312';

/** Disk the rental needs besides the Max graph's files: the image's ComfyUI, its venv, the outputs. */
const VAST_BASE_DISK_GB = 40;

/**
 * The weights a rental downloads: `--weights`, else `VAST_H3_WEIGHTS` (comma-separated), else int8. int8 always
 * comes along, so a pick without `weights` runs.
 */
export function rentalWeights(requested: readonly string[] | undefined, env: Record<string, string | undefined>): H3Weights[] {
  const raw = requested?.length ? requested : (env.VAST_H3_WEIGHTS ?? '').split(',');
  const weights = raw.map((entry) => entry.trim()).filter(Boolean);
  const parsed = weights.map((entry) => parseH3Weights(entry, requested?.length ? '--weights' : 'VAST_H3_WEIGHTS')!);
  return [...new Set<H3Weights>(['int8', ...parsed])];
}

/**
 * The boot's expected minutes: the downloads at the rate of the first rental of the Max graph (89 GB of int8 files in
 * 16 minutes on an RTX PRO 6000 host, 2026-12-21), at least 15.
 */
export function bootMinutes(weights: readonly H3Weights[]): number {
  return Math.max(15, Math.round(h3MaxDownloadGb(weights) / (weights.some((entry) => entry !== 'int8') ? 3.5 : 5.5)));
}

/**
 * How long `gpu up` waits for the boot before it shuts the rental down: a minute per 3 GB of downloads, at least 20
 * minutes. Hosts differ: one had the 89 GB of int8 files ready in 16 minutes, another loaded each file at about
 * 25 MB/s and was not ready after 20; 394 GB of all three weights were not ready after 90 (2026-12-21).
 */
export function bootLimitMinutes(weights: readonly H3Weights[]): number {
  return Math.max(GPU_BOOT_LIMIT_MS / 60_000, Math.ceil(h3MaxDownloadGb(weights) / 3));
}

/** How many offers `gpu up` tries when vast.ai says the chosen one is gone. */
const OFFER_TRIES = 5;

/** vast.ai's answer to an offer that is no longer available (`no_such_ask`). */
function isOfferGone(error: unknown): boolean {
  return error instanceof VastApiError && /no_such_ask|is not available/i.test(`${error.vastMessage ?? ''} ${error.message}`);
}

/** The disk a rental with these weights needs, in GB. */
export function rentalDiskGb(weights: readonly H3Weights[]): number {
  return h3MaxDownloadGb(weights) + VAST_BASE_DISK_GB;
}

/**
 * The rental's on-start script: the Max graph's node packs and files, handed to the image's provisioner through
 * `PROVISIONING_GIT_REPOS` and `PROVISIONING_DOWNLOADS`, then the image's entrypoint. The provisioner clones and
 * downloads in parallel after it has put ComfyUI into the workspace; a folder created under `ComfyUI/` before that
 * keeps ComfyUI out of the workspace, and the rental never starts it (test rental of 2026-12-20). The template's own
 * on-start script is not used: it downloads the plain H3 graphs' files.
 */
export function provisionedOnstart(weights: readonly H3Weights[]): string {
  const minimax = 'Comfy-Org/MiniMax-H3/resolve/main';
  return [
    '#!/bin/bash',
    'C="${WORKSPACE}/ComfyUI" M=' + minimax,
    `for r in ${H3_MAX_NODE_PACKS.join(' ')}; do G="$G\${G:+,}https://github.com/$r|$C/custom_nodes/\${r##*/}"; done`,
    'while read -r d f; do [ -n "$f" ] && D="$D${D:+;}https://huggingface.co/$f|$C/models/$d/${f##*/}"; done <<E',
    ...h3MaxDownloads(weights).map((entry) => `${entry.folder} ${entry.path.replace(minimax, '$M')}`),
    'E',
    'export PROVISIONING_GIT_REPOS="$G" PROVISIONING_DOWNLOADS="$D"',
    'entrypoint.sh',
  ].join('\n');
}

export async function gpuUp(options: GpuUpOptions): Promise<GpuRental> {
  const config = readVastConfig(options.env ?? process.env);
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const log = options.log ?? console.log;
  /** A step's line; `terminalOnly` is said in the terminal, not in the board. */
  const step = (name: GpuUpStep, line: string, terminalOnly = '') => {
    log(line + terminalOnly);
    // A consumer never changes the rent's outcome: a throwing callback is only logged.
    try {
      options.progress?.(name, line);
    } catch (error) {
      log(`The rent's progress could not be shown: ${asErrorMessage(error)}`);
    }
  };
  const pollMs = options.pollMs ?? 15_000;
  const signals = options.signals ?? process;
  const label = workspaceRentalLabel(options.root);
  const client = new VastClient({
    apiKey: config.apiKey,
    fetchImpl: options.fetchImpl,
    ...(options.portalFetchImpl ? { portalFetchImpl: options.portalFetchImpl } : {}),
    sleep,
  });

  const weights = rentalWeights(options.weights, options.env ?? process.env);
  const diskGb = rentalDiskGb(weights);
  if (config.diskGb < diskGb) {
    throw new ValidationError(
      `The weights ${weights.join(', ')} need about ${diskGb} GB of disk; VAST_DISK_GB is ${config.diskGb}. ` +
        `Set VAST_DISK_GB=${diskGb} or more in .env.`,
    );
  }

  const release = await takeRentLock(options.root);
  try {
    // A record file that cannot be read would fail the record after the rent: refuse before vast.ai is asked.
    await readGpuRentals(options.root);
    if ((await client.instancesLabelled(label)).length) throw new ValidationError(GPU_ALREADY_ACTIVE);

    let offers = await client.searchOffers(config.gpus, config.diskGb, config.minDownloadMbps);
    const choice = pickGpuOffer(offers, config);
    if ('refused' in choice) throw new ValidationError(choice.refused);
    let { offer } = choice;

    // From the create on, a signal never ends the process: it waits for the create's answer and shuts down what
    // was created; a second signal during the shutdown only says that the shutdown is in progress.
    let interrupted = false;
    let shuttingDown = false;
    let wake: (() => void) | undefined;
    const onSignal = () => {
      if (shuttingDown) {
        log('The GPU rental is being shut down – wait for it to finish, or it may keep billing.');
        return;
      }
      if (!interrupted) log('Interrupted – the GPU rental is shut down as soon as vast.ai has answered.');
      interrupted = true;
      wake?.();
    };
    signals.on('SIGINT', onSignal);
    signals.on('SIGTERM', onSignal);
    const pause = (ms: number) =>
      new Promise<void>((done) => {
        wake = done;
        void sleep(ms).then(done, done);
      }).finally(() => {
        wake = undefined;
      });

    try {
      const token = randomBytes(32).toString('base64url');
      const onstart = provisionedOnstart(weights);
      if (onstart.length > VAST_ONSTART_LIMIT) {
        throw new ConfigError(
          `The provisioned on-start script is ${onstart.length} characters; vast.ai allows at most ${VAST_ONSTART_LIMIT}.`,
        );
      }
      let instanceId: string | undefined;
      // The search can list an offer somebody else has just taken: vast.ai then answers no_such_ask, and the next
      // offer under the cap is tried, at most OFFER_TRIES in all.
      for (let tries = 1; instanceId === undefined; tries += 1) {
        try {
          instanceId = await client.createInstance(offer.id, { template: config.template, image: VAST_COMFY_IMAGE, label, diskGb: config.diskGb, token, onstart });
        } catch (error) {
          if (isCreditRefusal(error)) throw new ValidationError(gpuCreditMessage(error.vastMessage ?? ''));
          if (error instanceof VastUncertainError) {
            shuttingDown = true;
            throw new Error(await afterUncertainRent(client, label, error, sleep));
          }
          if (!isOfferGone(error) || tries >= OFFER_TRIES) throw error;
          const taken = offer.id;
          offers = offers.filter((entry) => entry.id !== taken);
          const next = pickGpuOffer(offers, config);
          if ('refused' in next) throw error;
          log(`The offer ${taken} is no longer available; trying the next one.`);
          offer = next.offer;
        }
      }
      const rentedAt = now();
      const limitMinutes = bootLimitMinutes(weights);
      const deadline = rentedAt.getTime() + limitMinutes * 60_000;
      step('rented', `GPU rented: ${offer.gpu} at ${usd(offer.hourlyPrice)}/h (rental ${instanceId}, ${label}).`);
      step('booting', `Booting – vast.ai downloads the MiniMax H3 Max files (${weights.join(', ')}, ${h3MaxDownloadGb(weights)} GB), about ${bootMinutes(weights)} minutes.`, ' Ctrl-C shuts the rental down.');

      /** The rental's own hourly price once vast.ai names it (it may differ from the offer's, F10). */
      let hourlyPrice = offer.hourlyPrice;
      const costSoFar = () => gpuRentalCost(hourlyPrice, now().getTime() - rentedAt.getTime());
      const record: GpuRentalRecord = {
        instance_id: instanceId,
        label,
        gpu: offer.gpu,
        hourly_price: offer.hourlyPrice,
        rented_at: rentedAt.toISOString(),
        boot_limit_minutes: limitMinutes,
      };
      /**
       * Destroy the rental and complete its record; the message keeps its cause, and a failed shutdown or a
       * record that could not be written is appended, never swallowed.
       */
      const shutDown = async (reason: GpuShutdownReason, message: (cost: number) => string, whenShutDown = ''): Promise<BootEnded> => {
        shuttingDown = true;
        try {
          await client.destroyInstance(instanceId);
        } catch (error) {
          return new BootEnded(`${message(costSoFar())} ${shutdownFailedText(error)}`);
        }
        try {
          await recordGpuShutDown(options.root, { ...record, hourly_price: hourlyPrice }, reason, now());
        } catch (error) {
          return new BootEnded(`${message(costSoFar())}${whenShutDown} ${recordFailedText(error)}`);
        }
        return new BootEnded(`${message(costSoFar())}${whenShutDown}`);
      };

      try {
        await recordGpuRented(options.root, record);
        let serverUrl: string | undefined;
        while (now().getTime() < deadline) {
          if (interrupted) throw new Interrupted();
          if ((await readGpuRental(options.root, instanceId))?.shut_down_at) throw new GoneElsewhere();
          const instance = await client.instance(instanceId);
          if (!instance) {
            // Only a closed record means someone shut it down; a 404 alone is a failed boot, shut down and recorded.
            const ended = await shutDown(
              'boot timeout',
              (cost) => `The GPU rental vanished on vast.ai while booting (404) and was shut down; cost so far ${usd(cost)}.`,
            );
            log(`GPU shut down: boot failed (rental ${instanceId}).`);
            throw ended;
          }
          if (instance.hourlyPrice !== undefined) hourlyPrice = instance.hourlyPrice;
          if (instance.status && DEAD_STATES.has(instance.status)) {
            const status = instance.status;
            const ended = await shutDown(
              'boot timeout',
              (cost) => `The GPU rental failed while booting (vast.ai status "${status}") and was shut down; cost so far ${usd(cost)}.`,
            );
            log(`GPU shut down: boot failed (rental ${instanceId}).`);
            throw ended;
          }
          // The portal is asked only while no tunnel is known; a tunnel that stops answering is asked for again.
          serverUrl ??= await client.comfyServerUrl(instance, token);
          if (interrupted) throw new Interrupted();
          if (serverUrl) {
            const readiness = await client.comfyReadiness(serverUrl, token);
            if (readiness === 'ready') {
              // The vast provider finds the rental's ComfyUI in .env; a rental it cannot find is shut down below.
              await writeVastServer(options.root, serverUrl, token);
              const readyAt = now();
              const bootMs = readyAt.getTime() - rentedAt.getTime();
              // A ready rental is never shut down for its record: without ready_at, idle time counts from the rent.
              await recordGpuReady(options.root, instanceId, readyAt).catch((error: unknown) => log(`The ready time could not be recorded: ${asErrorMessage(error)}`));
              step('ready', `GPU ready at ${serverUrl} after ${clock(bootMs)}.`);
              return {
                instanceId,
                label,
                gpu: offer.gpu,
                hourlyPrice,
                rentedAt: rentedAt.toISOString(),
                serverUrl,
                bootSeconds: Math.round(bootMs / 1000),
              };
            }
            if (readiness === 'unreachable') serverUrl = undefined;
          }
          const remaining = deadline - now().getTime();
          if (remaining > 0) await pause(Math.min(pollMs, remaining));
        }
        const ended = await shutDown('boot timeout', (cost) => gpuBootTimeoutMessage(cost, limitMinutes));
        log(`GPU shut down: boot timeout (rental ${instanceId}).`);
        throw ended;
      } catch (error) {
        if (error instanceof BootEnded) throw error;
        if (error instanceof GoneElsewhere) {
          shuttingDown = true;
          log(GPU_SHUT_DOWN_ELSEWHERE);
          throw new GpuShutDownElsewhere(instanceId);
        }
        if (error instanceof Interrupted) {
          const ended = await shutDown('user', (cost) => `Interrupted while booting; the GPU rental was shut down; cost so far ${usd(cost)}.`);
          log(`GPU shut down: interrupted (rental ${instanceId}).`);
          throw ended;
        }
        // A rental whose boot cannot be followed is not left running.
        throw await shutDown('boot timeout', () => `${asErrorMessage(error).replace(/[.\s]*$/, '')}.`, ' The GPU rental was shut down.');
      }
    } finally {
      signals.off('SIGINT', onSignal);
      signals.off('SIGTERM', onSignal);
    }
  } finally {
    await release();
  }
}

/** Waits between the label lookups after an uncertain rent (about 30 s in all): vast.ai may list it late. */
const UNCERTAIN_LOOKUP_WAITS_MS = [5_000, 10_000, 15_000];

/** After an uncertain rent: find what vast.ai may have created under the label and destroy it. */
async function afterUncertainRent(
  client: VastClient,
  label: string,
  cause: VastUncertainError,
  sleep: (ms: number) => Promise<void>,
): Promise<string> {
  const start = `vast.ai gave no clear answer to the rent (${cause.message.replace(/[.\s]*$/, '')}); a rental may have been created`;
  let found: Awaited<ReturnType<VastClient['instancesLabelled']>> = [];
  for (let attempt = 0; attempt <= UNCERTAIN_LOOKUP_WAITS_MS.length; attempt += 1) {
    try {
      found = await client.instancesLabelled(label);
    } catch (error) {
      if (attempt === UNCERTAIN_LOOKUP_WAITS_MS.length) return `${start}. ${shutdownFailedText(error)}`;
    }
    if (found.length || attempt === UNCERTAIN_LOOKUP_WAITS_MS.length) break;
    await sleep(UNCERTAIN_LOOKUP_WAITS_MS[attempt]!);
  }
  if (!found.length) return `${start}, but none labelled ${label} was found. Check vast.ai.`;
  const failures: string[] = [];
  for (const instance of found) {
    try {
      await client.destroyInstance(instance.id);
    } catch (error) {
      failures.push(asErrorMessage(error));
    }
  }
  if (failures.length) return `${start}. ${shutdownFailedText(failures.join('; '))}`;
  return `${start} and was shut down.`;
}

export interface GpuDownOptions {
  /** The workspace root; its folder name is the workspace name in the rental label. */
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** Why it is shut down; `gpu down` is the user's. */
  reason?: GpuShutdownReason;
}

/** EVT-GpuShutDown of one rental. */
export interface GpuShutDown {
  instanceId: string;
  reason: GpuShutdownReason;
  shutDownAt: string;
  /** Whether vast.ai destroyed it; a rental whose destroy failed is not listed here, and the command fails. */
  destroyed: boolean;
  /** False when the destroy went through but the record could not be written; `error` says why. */
  recorded: boolean;
  error?: string;
  runningSeconds?: number;
  cost?: number;
}

export interface GpuDownResult {
  shutDown: GpuShutDown[];
}

/** Some labelled rentals could not be shut down; `shutDown` lists the ones that were. */
export class GpuDownFailed extends Error {
  constructor(
    message: string,
    readonly shutDown: GpuShutDown[],
  ) {
    super(message);
    this.name = 'GpuDownFailed';
  }
}

/** A shutdown that went through but could not be recorded: the command still exits non-zero. */
export function gpuDownUnrecorded(result: GpuDownResult): boolean {
  return result.shutDown.some((entry) => !entry.recorded);
}

/** What vast.ai knows of a rental without a local record (left behind by a crash). */
function recordFromVast(instance: VastInstance, label: string): GpuRentalRecord {
  return {
    instance_id: instance.id,
    label,
    ...(instance.gpu ? { gpu: instance.gpu } : {}),
    ...(instance.hourlyPrice !== undefined ? { hourly_price: instance.hourlyPrice } : {}),
    ...(instance.startedAt ? { rented_at: instance.startedAt } : {}),
  };
}

function runningClock(seconds: number): string {
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * CMD-ShutDownGpu for one rental vast.ai listed under the workspace's label: destroy it (never only stop it, F6)
 * and record its running time and cost. A failed destroy throws, naming the rental; a destroy that went through
 * but could not be recorded is returned with `recorded: false`.
 */
export async function shutDownRental(options: {
  client: VastClient;
  root: string;
  instance: VastInstance;
  label: string;
  reason: GpuShutdownReason;
  now: () => Date;
  log: (line: string) => void;
}): Promise<GpuShutDown> {
  const { client, instance, reason, log } = options;
  try {
    await client.destroyInstance(instance.id);
  } catch (error) {
    throw new Error(`rental ${instance.id}: ${shutdownFailedText(error)}`);
  }
  const at = options.now();
  // The rental is gone: no vast generation may call its tunnel or carry its token any more.
  await removeVastServer(options.root).catch((error: unknown) =>
    log(`The vast GPU's address could not be removed from .env (${asErrorMessage(error)}); remove VAST_COMFYUI_URL and VAST_COMFYUI_TOKEN by hand.`),
  );
  let closed: GpuRentalRecord;
  try {
    closed = await recordGpuShutDown(options.root, recordFromVast(instance, options.label), reason, at);
  } catch (error) {
    const text = recordFailedText(error);
    log(`GPU shut down (rental ${instance.id}). ${text}`);
    return { instanceId: instance.id, reason, shutDownAt: at.toISOString(), destroyed: true, recorded: false, error: text };
  }
  // A rental shut down before (gpu down, the board, gpu up's boot path) keeps that shutdown: one rental, one
  // shutdown, so the reason and time are the closed record's, not this call's.
  const entry: GpuShutDown = {
    instanceId: instance.id,
    reason: closed.shutdown_reason ?? reason,
    shutDownAt: closed.shut_down_at ?? at.toISOString(),
    destroyed: true,
    recorded: true,
    ...(closed.running_seconds !== undefined ? { runningSeconds: closed.running_seconds } : {}),
    ...(closed.cost_usd !== undefined ? { cost: closed.cost_usd } : {}),
  };
  const ran = entry.runningSeconds !== undefined ? `ran ${runningClock(entry.runningSeconds)}` : 'running time unknown';
  const cost = entry.cost !== undefined ? `cost ${usd(entry.cost)}` : 'cost unknown – see vast.ai';
  log(`GPU shut down (rental ${instance.id}, ${entry.reason}): ${ran}, ${cost}.`);
  return entry;
}

/**
 * CMD-ShutDownGpu (ST-072, ADR 0059): `gpu down` destroys the workspace's rental – found on vast.ai by its label,
 * also when the local record is missing – and records its running time and cost. Destroys, never stops (F6).
 */
export async function gpuDown(options: GpuDownOptions): Promise<GpuDownResult> {
  const config = readVastConfig(options.env ?? process.env);
  const now = options.now ?? (() => new Date());
  const log = options.log ?? console.log;
  const reason = options.reason ?? 'user';
  const label = workspaceRentalLabel(options.root);
  const client = new VastClient({ apiKey: config.apiKey, fetchImpl: options.fetchImpl, ...(options.sleep ? { sleep: options.sleep } : {}) });

  const instances = await client.instancesLabelled(label);
  if (!instances.length) {
    log(GPU_NONE_ACTIVE);
    return { shutDown: [] };
  }

  const shutDown: GpuShutDown[] = [];
  const failures: string[] = [];
  for (const instance of instances) {
    try {
      shutDown.push(await shutDownRental({ client, root: options.root, instance, label, reason, now, log }));
    } catch (error) {
      failures.push(asErrorMessage(error));
    }
  }
  if (failures.length) throw new GpuDownFailed(failures.join(' '), shutDown);
  return { shutDown };
}
