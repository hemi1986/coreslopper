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
 * rented and completed with its running time and cost when it is shut down. Git-ignored, next to the rent lock.
 */

export function gpuRentalsPath(root: string): string {
  return join(resolve(root), '.cache', 'gpu-rentals.json');
}

function lockPath(root: string): string {
  return `${gpuRentalsPath(root)}.lock`;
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

/** EVT-GpuRented: the rental's record, without its access token. */
export async function recordGpuRented(root: string, record: GpuRentalRecord): Promise<void> {
  await updateRentals(root, (rentals) => [...rentals.filter((entry) => entry.instance_id !== record.instance_id), record]);
}

/**
 * EVT-GpuShutDown: completes the rental's open record with the shutdown, its running time and cost. A rental
 * without a record (left behind by a crash) gets one from what vast.ai knows of it. Returns the completed record.
 */
export async function recordGpuShutDown(
  root: string,
  known: GpuRentalRecord,
  reason: GpuShutdownReason,
  at: Date,
): Promise<GpuRentalRecord> {
  let closed: GpuRentalRecord = known;
  await updateRentals(root, (rentals) => {
    const index = rentals.findIndex((entry) => entry.instance_id === known.instance_id && !entry.shut_down_at);
    const open = index >= 0 ? rentals[index]! : known;
    closed = shutDownGpuRental(open, reason, at);
    return index >= 0 ? rentals.map((entry, position) => (position === index ? closed : entry)) : [...rentals, closed];
  });
  return closed;
}
