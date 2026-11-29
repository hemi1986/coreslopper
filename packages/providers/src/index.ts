import { MockProvider } from './mock.js';
import { FalProvider } from './fal.js';
import { HiggsfieldProvider } from './higgsfield.js';
import { ComfyUIProvider } from './comfyui.js';
import { TopviewProvider } from './topview.js';
import { VastProvider } from './vast.js';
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
export * from './openverse.js';
export * from './runner.js';
export * from './duration.js';
export * from './publish/index.js';

export type ProviderKind = 'mock' | 'fal' | 'higgsfield' | 'topview' | 'comfyui' | 'vast';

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
  if (kind === 'vast') return new VastProvider({ ...(options.env ? { env: options.env } : {}), ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) });
  return new MockProvider();
}
