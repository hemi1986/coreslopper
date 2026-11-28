import { randomBytes } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { VAST_SERVER_KEYS } from '@coreslopper/core';
import { updateEnvFile } from './publish-auth.js';

/**
 * Where the ready rental's ComfyUI is named (ADR 0059, decided by the user 2026-11-28): the workspace's `.env`, next
 * to every other key. `gpu up` writes the tunnel URL and the access token once the rental is ready; `gpu down` and
 * the watchdog's shutdown remove them. Never in `gpu/rentals.json`.
 */

function envPath(root: string): string {
  return join(resolve(root), '.env');
}

/** EVT-GpuReady: name the ready rental's ComfyUI in `.env`. */
export async function writeVastServer(root: string, serverUrl: string, token: string): Promise<void> {
  await updateEnvFile({ [VAST_SERVER_KEYS.url]: serverUrl, [VAST_SERVER_KEYS.token]: token }, envPath(root));
}

/** EVT-GpuShutDown: the rental is gone, so `.env` and this process forget its ComfyUI. */
export async function removeVastServer(root: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  delete env[VAST_SERVER_KEYS.url];
  delete env[VAST_SERVER_KEYS.token];
  await updateEnvFile({ [VAST_SERVER_KEYS.url]: undefined, [VAST_SERVER_KEYS.token]: undefined }, envPath(root));
}

/** Whether a process with this id runs (a process of another user counts as running). */
export function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function runningDir(root: string): string {
  return join(resolve(root), '.cache', 'vast-running');
}

/**
 * A vast generation runs outside a queue (generate, patch, voice-track): a marker under `.cache/vast-running/`
 * holds this process's id while it runs, so the watchdog does not shut the rental down as idle under it. Returns
 * the removal.
 */
export async function markVastRunning(root: string): Promise<() => Promise<void>> {
  const dir = runningDir(root);
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${process.pid}-${randomBytes(4).toString('hex')}`);
  await writeFile(path, String(process.pid));
  return () => rm(path, { force: true });
}

/** Whether a vast generation runs now: a marker whose process is alive. A marker of a dead process is cleared. */
export async function vastRunning(root: string): Promise<boolean> {
  return (await vastRunningCount(root)) > 0;
}

/** How many vast generations run outside a queue now: the markers whose process is alive. */
export async function vastRunningCount(root: string): Promise<number> {
  const dir = runningDir(root);
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  let running = 0;
  for (const name of names) {
    const path = join(dir, name);
    const pid = Number((await readFile(path, 'utf8').catch(() => '')).trim());
    if (processAlive(pid)) running += 1;
    else await rm(path, { force: true }).catch(() => undefined);
  }
  return running;
}
