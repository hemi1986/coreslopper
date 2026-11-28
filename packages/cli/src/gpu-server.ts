import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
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

/**
 * The rental's ComfyUI as a vast generation sees it now. The workspace's `.env` is read again, because `gpu up` or
 * `gpu down` may have run in another process (the board, a terminal) since this one started; when the file exists it
 * alone decides. Without a `.env` the process environment names it (a container).
 */
export function vastServerEnv(root: string, env: NodeJS.ProcessEnv = process.env): Record<string, string | undefined> {
  const path = envPath(root);
  let source: Record<string, string | undefined> = env;
  if (existsSync(path)) {
    try {
      source = parseEnv(readFileSync(path, 'utf8'));
    } catch {
      source = {};
    }
  }
  return { [VAST_SERVER_KEYS.url]: source[VAST_SERVER_KEYS.url], [VAST_SERVER_KEYS.token]: source[VAST_SERVER_KEYS.token] };
}
