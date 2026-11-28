import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  ConfigError,
  GpuRentalsSchema,
  shutDownGpuRental,
  writeJsonAtomic,
  type GpuRentalRecord,
  type GpuShutdownReason,
} from '@coreslopper/core';
import { withFileLock } from './file-lock.js';

/**
 * The workspace's GPU rental records (AGG-GpuRental, ADR 0059): one per rental, written by `gpu up` when it is
 * rented and completed with its running time and cost when it is shut down. The workspace's only account of GPU
 * spend, so it lives outside the disposable `.cache/` and is tracked by git (it holds no secret); only its lock is
 * in `.cache/`. One record per instance ID: a closed record is never replaced, dropped or closed a second time.
 */

export function gpuRentalsPath(root: string): string {
  return join(resolve(root), 'gpu', 'rentals.json');
}

function lockPath(root: string): string {
  return join(resolve(root), '.cache', 'gpu-rentals.lock');
}

/** Every rental record, oldest first; none when the file does not exist yet. */
export async function readGpuRentals(root: string): Promise<GpuRentalRecord[]> {
  const path = gpuRentalsPath(root);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ConfigError(`${path} is not valid JSON.`);
  }
  const parsed = GpuRentalsSchema.safeParse(raw);
  if (!parsed.success) throw new ConfigError(`${path} is not a valid GPU rental record: ${parsed.error.issues[0]?.message ?? 'invalid'}.`);
  return parsed.data.rentals;
}

async function updateRentals(root: string, change: (rentals: GpuRentalRecord[]) => GpuRentalRecord[]): Promise<void> {
  await withFileLock(lockPath(root), async () => {
    const rentals = change(await readGpuRentals(root));
    await writeJsonAtomic(gpuRentalsPath(root), { version: 1, rentals });
  });
}

/** The rental's record, if there is one; a closed one wins over an open one. */
function recordOf(rentals: GpuRentalRecord[], instanceId: string): GpuRentalRecord | undefined {
  const own = rentals.filter((entry) => entry.instance_id === instanceId);
  return own.find((entry) => entry.shut_down_at) ?? own[0];
}

/** The rental's record as the workspace has it now. */
export async function readGpuRental(root: string, instanceId: string): Promise<GpuRentalRecord | undefined> {
  return recordOf(await readGpuRentals(root), instanceId);
}

/** EVT-GpuRented: the rental's record, without its access token. A record that is already closed stays as it is. */
export async function recordGpuRented(root: string, record: GpuRentalRecord): Promise<void> {
  await updateRentals(root, (rentals) => {
    if (recordOf(rentals, record.instance_id)?.shut_down_at) return rentals;
    return [...rentals.filter((entry) => entry.instance_id !== record.instance_id), record];
  });
}

/**
 * EVT-GpuShutDown: completes the rental's open record with the shutdown, its running time and cost. The price is
 * the rental's own from vast.ai when `known` has it, else the recorded one. A rental without a record (left behind
 * by a crash) gets one from what vast.ai knows of it. A rental already shut down keeps its record, and that record
 * is returned: one rental, one shutdown, one cost.
 */
export async function recordGpuShutDown(
  root: string,
  known: GpuRentalRecord,
  reason: GpuShutdownReason,
  at: Date,
): Promise<GpuRentalRecord> {
  let closed: GpuRentalRecord = known;
  await updateRentals(root, (rentals) => {
    const existing = recordOf(rentals, known.instance_id);
    if (existing?.shut_down_at) {
      closed = existing;
      return rentals;
    }
    const index = rentals.findIndex((entry) => entry.instance_id === known.instance_id && !entry.shut_down_at);
    const open = index >= 0 ? rentals[index]! : known;
    const price = known.hourly_price ?? open.hourly_price;
    closed = shutDownGpuRental({ ...open, ...(price !== undefined ? { hourly_price: price } : {}) }, reason, at);
    return index >= 0 ? rentals.map((entry, position) => (position === index ? closed : entry)) : [...rentals, closed];
  });
  return closed;
}

/** EVT-GpuReady: the time the rental became ready, on its open record. A closed or missing record stays as it is. */
export async function recordGpuReady(root: string, instanceId: string, at: Date): Promise<void> {
  await updateRentals(root, (rentals) => {
    if (recordOf(rentals, instanceId)?.shut_down_at) return rentals;
    return rentals.map((entry) => (entry.instance_id === instanceId && !entry.shut_down_at ? { ...entry, ready_at: at.toISOString() } : entry));
  });
}
