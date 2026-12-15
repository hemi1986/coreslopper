import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { MockProvider } from './mock.js';
import { FalProvider } from './fal.js';
import { HiggsfieldProvider, resolveHiggsfieldCredentials } from './higgsfield.js';
import { ComfyUIProvider } from './comfyui.js';
import { TopviewProvider, resolveTopviewApiKey } from './topview.js';
import { VastProvider } from './vast.js';
import { TelaProvider } from './tela.js';
import { providerFacts, telaSettings, type ProviderName } from '@coreslopper/core';
import type { FetchLike } from './http.js';
import type { Provider } from './types.js';

export * from './types.js';
export * from './http.js';
export * from './mock.js';
export * from './fal.js';
export * from './higgsfield.js';
export * from './comfyui.js';
export * from './topview.js';
export * from './vast.js';
export * from './tela.js';
export * from './openverse.js';
export * from './runner.js';
export * from './duration.js';
export * from './publish/index.js';

/** A provider's name; the provider table in core (`provider-table.ts`) names them all. */
export type ProviderKind = ProviderName;

export interface CreateProviderOptions {
  /** `vast`: the environment that names the ready rental; default the workspace's `.env` (`vastServerEnv`). */
  env?: Record<string, string | undefined>;
  /** `comfyui` and `vast`: the HTTP client, e.g. a test double. */
  fetchImpl?: FetchLike;
}

export function createProvider(kind: ProviderKind, options: CreateProviderOptions = {}): Provider {
  if (kind === 'fal') return new FalProvider();
  if (kind === 'higgsfield') return new HiggsfieldProvider();
  if (kind === 'topview') return new TopviewProvider();
  if (kind === 'comfyui') return new ComfyUIProvider(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {});
  // Bare HTTP to TELA_URL; a batch builds it with the hooks that start the server and run the local binary (cli).
  if (kind === 'tela') {
    const { url, apiKey } = telaSettings(options.env ?? process.env);
    return new TelaProvider({ url, ...(apiKey ? { apiKey } : {}), ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) });
  }
  if (kind === 'vast') return new VastProvider({ ...(options.env ? { env: options.env } : {}), ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) });
  return new MockProvider();
}

/** Whether a file is there and may be run. */
function isExecutableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The executable of Tela: `bin` (default `tela`; `TELA_BIN`) as a path, or as a name looked up on the `PATH` and in
 * the installer's folder (`TELA_INSTALL_DIR`, default `~/.local`, plus `/bin`). The home folder is the environment's
 * `HOME`; the real one only for the process's own environment. Undefined when there is none.
 */
export function findTelaBinary(env: NodeJS.ProcessEnv, bin = 'tela'): string | undefined {
  if (bin.includes('/') || bin.includes('\\')) return isExecutableFile(bin) ? bin : undefined;
  const folders = (env.PATH ?? '').split(delimiter).filter(Boolean);
  const home = env.HOME?.trim() || (env === process.env ? homedir() : '');
  const installDir = env.TELA_INSTALL_DIR?.trim() || (home ? join(home, '.local') : '');
  if (installDir) folders.push(join(installDir, 'bin'));
  return folders.map((folder) => join(folder, bin)).find(isExecutableFile);
}

/**
 * Whether a workspace is set up for a provider: the `.env` name of its row in the provider table, or, for the two that
 * accept several names (Higgsfield, Topview), their credential resolver. ComfyUI is also set up by the workflows the
 * workspace ships (`comfyui/workflows/` under `root`), Tela by a `tela` binary. A provider with no `.env` name (the
 * mock) is never "set up".
 */
export function providerConfigured(name: ProviderName, env: NodeJS.ProcessEnv = process.env, root?: string): boolean {
  if (name === 'higgsfield') return Boolean(resolveHiggsfieldCredentials(env));
  if (name === 'topview') return Boolean(resolveTopviewApiKey(env));
  const envName = providerFacts(name).env;
  const named = envName ? Boolean(env[envName]?.trim()) : false;
  if (name === 'comfyui') return named || (root !== undefined && existsSync(join(root, 'comfyui', 'workflows')));
  if (name === 'tela') return named || findTelaBinary(env) !== undefined;
  return named;
}
