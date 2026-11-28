import { randomBytes } from 'node:crypto';
import { basename, resolve } from 'node:path';
import {
  GPU_ALREADY_ACTIVE,
  GPU_BOOT_LIMIT_MS,
  ValidationError,
  gpuBootTimeoutMessage,
  gpuCreditMessage,
  gpuRentalCost,
  gpuRentalLabel,
  pickGpuOffer,
  readVastConfig,
} from '@coreslopper/core';
import { VastApiError, VastClient, type FetchLike } from '@coreslopper/providers';

/** CMD-RentGpu (ST-071, ADR 0059): `gpu up` rents one GPU on vast.ai for the `vast` provider. */

export interface GpuUpOptions {
  /** The workspace root; its folder name is the workspace name in the rental label. */
  root: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  /** Wait between two readiness checks while the rental boots. */
  pollMs?: number;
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

/** The rental label of a workspace: `coreslopper:<workspace folder name>`. */
export function workspaceRentalLabel(root: string): string {
  return gpuRentalLabel(basename(resolve(root)));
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

export async function gpuUp(options: GpuUpOptions): Promise<GpuRental> {
  const config = readVastConfig(options.env ?? process.env);
  const now = options.now ?? (() => new Date());
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const log = options.log ?? console.log;
  const pollMs = options.pollMs ?? 15_000;
  const label = workspaceRentalLabel(options.root);
  const client = new VastClient({ apiKey: config.apiKey, fetchImpl: options.fetchImpl, sleep });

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
    throw error;
  }
  const rentedAt = now();
  log(`GPU rented: ${offer.gpu} at $${offer.hourlyPrice.toFixed(2)}/h (instance ${instanceId}, ${label}).`);
  log('Booting – vast.ai downloads the MiniMax H3 models, about 12 minutes.');

  const shutDown = async (): Promise<number> => {
    await client.destroyInstance(instanceId);
    return gpuRentalCost(offer.hourlyPrice, now().getTime() - rentedAt.getTime());
  };

  try {
    while (now().getTime() - rentedAt.getTime() < GPU_BOOT_LIMIT_MS) {
      const instance = await client.instance(instanceId);
      const serverUrl = await client.comfyServerUrl(instance, token);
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
      await sleep(pollMs);
    }
  } catch (error) {
    // A rental whose boot cannot be followed is not left running.
    await shutDown().catch(() => undefined);
    throw error;
  }
  const cost = await shutDown();
  log(`GPU shut down: boot timeout (instance ${instanceId}).`);
  throw new Error(gpuBootTimeoutMessage(cost));
}
