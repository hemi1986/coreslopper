import { randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import {
  GPU_ALREADY_ACTIVE,
  GPU_BOOT_LIMIT_MS,
  ValidationError,
  asErrorMessage,
  gpuBootTimeoutMessage,
  gpuCreditMessage,
  gpuRentalCost,
  gpuRentalLabel,
  pickGpuOffer,
  readVastConfig,
} from '@coreslopper/core';
import { VastApiError, VastClient, VastUncertainError, type FetchLike } from '@coreslopper/providers';

/** CMD-RentGpu (ST-071, ADR 0059): `gpu up` rents one GPU on vast.ai for the `vast` provider. */

/** The signals an interrupted boot reacts to. */
export interface SignalSource {
  once(signal: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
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
}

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

/** The rental label of a workspace: `coreslopper:<workspace folder name>`. */
export function workspaceRentalLabel(root: string): string {
  return gpuRentalLabel(basename(resolve(root)));
}

/** The lock that keeps two `gpu up` runs of one workspace apart (git-ignored `.cache/`). */
export function gpuUpLockPath(root: string): string {
  return join(resolve(root), '.cache', 'gpu-up.lock');
}

function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Take the workspace's rent lock (O_EXCL); a lock of a dead process is taken over. Returns the release. */
async function takeRentLock(root: string): Promise<() => Promise<void>> {
  const path = gpuUpLockPath(root);
  await mkdir(join(resolve(root), '.cache'), { recursive: true });
  const own = String(process.pid);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(path, own, { flag: 'wx' });
      return async () => {
        const holder = await readFile(path, 'utf8').catch(() => undefined);
        if (holder?.trim() === own) await unlink(path).catch(() => undefined);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const holder = Number((await readFile(path, 'utf8').catch(() => '')).trim());
      if (processAlive(holder)) throw new ValidationError(GPU_RENT_IN_PROGRESS);
      await unlink(path).catch(() => undefined);
    }
  }
  throw new ValidationError(GPU_RENT_IN_PROGRESS);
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

class Interrupted extends Error {}

/** A boot failure whose rental was already shut down (or tried to be); its message is final. */
class BootEnded extends Error {}

export async function gpuUp(options: GpuUpOptions): Promise<GpuRental> {
  const config = readVastConfig(options.env ?? process.env);
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const log = options.log ?? console.log;
  const pollMs = options.pollMs ?? 15_000;
  const signals = options.signals ?? process;
  const label = workspaceRentalLabel(options.root);
  const client = new VastClient({
    apiKey: config.apiKey,
    fetchImpl: options.fetchImpl,
    ...(options.portalFetchImpl ? { portalFetchImpl: options.portalFetchImpl } : {}),
    sleep,
  });

  const release = await takeRentLock(options.root);
  try {
    if ((await client.instancesLabelled(label)).length) throw new ValidationError(GPU_ALREADY_ACTIVE);

    const choice = pickGpuOffer(await client.searchOffers(config.gpus, config.diskGb), config);
    if ('refused' in choice) throw new ValidationError(choice.refused);
    const { offer } = choice;

    const token = randomBytes(32).toString('base64url');
    let instanceId: string;
    try {
      instanceId = await client.createInstance(offer.id, { template: config.template, label, diskGb: config.diskGb, token });
    } catch (error) {
      if (isCreditRefusal(error)) throw new ValidationError(gpuCreditMessage(error.vastMessage ?? ''));
      if (error instanceof VastUncertainError) throw new Error(await afterUncertainRent(client, label, error));
      throw error;
    }
    const rentedAt = now();
    const deadline = rentedAt.getTime() + GPU_BOOT_LIMIT_MS;
    log(`GPU rented: ${offer.gpu} at ${usd(offer.hourlyPrice)}/h (rental ${instanceId}, ${label}).`);
    log('Booting – vast.ai downloads the MiniMax H3 models, about 12 minutes. Ctrl-C shuts the rental down.');

    const costSoFar = () => gpuRentalCost(offer.hourlyPrice, now().getTime() - rentedAt.getTime());
    /** Destroy the rental; the message keeps its cause, and a failed shutdown is appended, never swallowed. */
    const shutDown = async (message: (cost: number) => string, whenShutDown = ''): Promise<BootEnded> => {
      try {
        await client.destroyInstance(instanceId);
        return new BootEnded(`${message(costSoFar())}${whenShutDown}`);
      } catch (error) {
        return new BootEnded(`${message(costSoFar())} ${shutdownFailedText(error)}`);
      }
    };

    let interrupted = false;
    let wake: (() => void) | undefined;
    const onSignal = () => {
      interrupted = true;
      wake?.();
    };
    signals.once('SIGINT', onSignal);
    signals.once('SIGTERM', onSignal);
    const pause = (ms: number) =>
      new Promise<void>((done) => {
        wake = done;
        void sleep(ms).then(done, done);
      }).finally(() => {
        wake = undefined;
      });

    try {
      let serverUrl: string | undefined;
      while (now().getTime() < deadline) {
        if (interrupted) throw new Interrupted();
        const instance = await client.instance(instanceId);
        if (instance.status && DEAD_STATES.has(instance.status)) {
          const status = instance.status;
          const ended = await shutDown(
            (cost) => `The GPU rental failed while booting (vast.ai status "${status}") and was shut down; cost so far ${usd(cost)}.`,
          );
          log(`GPU shut down: boot failed (rental ${instanceId}).`);
          throw ended;
        }
        // The portal is asked only until the tunnel is known; the URL is kept.
        serverUrl ??= await client.comfyServerUrl(instance, token);
        if (interrupted) throw new Interrupted();
        if (serverUrl && (await client.comfyReady(serverUrl, token))) {
          const bootMs = now().getTime() - rentedAt.getTime();
          log(`GPU ready at ${serverUrl} after ${clock(bootMs)}.`);
          return {
            instanceId,
            label,
            gpu: offer.gpu,
            hourlyPrice: offer.hourlyPrice,
            rentedAt: rentedAt.toISOString(),
            serverUrl,
            bootSeconds: Math.round(bootMs / 1000),
          };
        }
        const remaining = deadline - now().getTime();
        if (remaining > 0) await pause(Math.min(pollMs, remaining));
      }
      const ended = await shutDown(gpuBootTimeoutMessage);
      log(`GPU shut down: boot timeout (rental ${instanceId}).`);
      throw ended;
    } catch (error) {
      if (error instanceof BootEnded) throw error;
      if (error instanceof Interrupted) {
        const ended = await shutDown((cost) => `Interrupted while booting; the GPU rental was shut down; cost so far ${usd(cost)}.`);
        log(`GPU shut down: interrupted (rental ${instanceId}).`);
        throw ended;
      }
      // A rental whose boot cannot be followed is not left running.
      throw await shutDown(() => `${asErrorMessage(error).replace(/[.\s]*$/, '')}.`, ' The GPU rental was shut down.');
    } finally {
      signals.off('SIGINT', onSignal);
      signals.off('SIGTERM', onSignal);
    }
  } finally {
    await release();
  }
}

/** After an uncertain rent: find what vast.ai may have created under the label and destroy it. */
async function afterUncertainRent(client: VastClient, label: string, cause: VastUncertainError): Promise<string> {
  const start = `vast.ai gave no clear answer to the rent (${cause.message.replace(/[.\s]*$/, '')}); a rental may have been created`;
  let found;
  try {
    found = await client.instancesLabelled(label);
  } catch (error) {
    return `${start}. ${shutdownFailedText(error)}`;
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
