import { ConfigError, providersOfHosting, telaSettings, type ProviderNameOfHosting } from '@coreslopper/core';
import { comfyUIBaseUrl, type Provider } from '@coreslopper/providers';
import { appendEvents } from './production-watch.js';

/**
 * **GPU Handover** (AGG-TelaServer invariant, ST-184): both **Local Providers** keep their models in GPU memory between
 * generations, and on one card they do not fit together. Before a generation runs on one of them, the other is asked
 * to free its GPU memory – ComfyUI unloads its models (`POST /free`), Tela frees (`POST /free`). Only a server that
 * answers is asked, never one that is generating (the handover waits until it is idle), and nothing is stopped.
 */

/** The providers on the user's own GPU (`hosting: local` in the provider table): ComfyUI and Tela. */
export type LocalProvider = ProviderNameOfHosting<'local'>;

const LOCAL: readonly string[] = providersOfHosting('local');

export function isLocalProvider(kind: string): kind is LocalProvider {
  return LOCAL.includes(kind);
}

export interface GpuHandoverDeps {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Records the production event; default the workspace's event log. */
  record?: (detail: string) => Promise<void>;
  env?: Record<string, string | undefined>;
}

/** How often a busy provider is checked again, and how long the handover waits for it. */
export const HANDOVER_POLL_MS = 5_000;
export const HANDOVER_WAIT_MS = 30 * 60_000;
const REQUEST_MS = 5_000;

const otherOf = (kind: LocalProvider): LocalProvider => (kind === 'tela' ? 'comfyui' : 'tela');

/** One batch's handover: the first local generation hands over, then only a switch of provider does. */
export class GpuHandover {
  private last: LocalProvider | undefined;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly record: (detail: string) => Promise<void>;
  private readonly comfyUrl: string;
  private readonly env: Record<string, string | undefined>;

  constructor(root: string, deps: GpuHandoverDeps = {}) {
    const env = deps.env ?? process.env;
    this.fetchImpl = deps.fetchImpl ?? ((...args) => fetch(...args));
    this.sleep = deps.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
    this.now = deps.now ?? (() => Date.now());
    this.record =
      deps.record ??
      ((detail) => appendEvents(root, [{ at: new Date(this.now()).toISOString(), project: '', kind: 'gpu-memory-freed', detail }]));
    this.comfyUrl = comfyUIBaseUrl(env.COMFYUI_URL);
    this.env = env;
  }

  /**
   * Where Tela answers, read when it is first needed: a Tela setting the handover does not use (its start settings)
   * never fails a ComfyUI generation, and an invalid `TELA_URL` counts as no Tela running.
   */
  private tela(): { url: string; apiKey?: string } | undefined {
    try {
      const { url, apiKey } = telaSettings({ TELA_URL: this.env.TELA_URL, TELA_API_KEY: this.env.TELA_API_KEY });
      return { url, ...(apiKey ? { apiKey } : {}) };
    } catch {
      return undefined;
    }
  }

  /** Before a generation on `kind`: the other local provider frees its GPU memory, if it answers. */
  async before(kind: LocalProvider): Promise<void> {
    if (this.last === kind) return;
    const other = otherOf(kind);
    const started = this.now();
    for (;;) {
      const busy = await this.busy(other);
      // Not running: nothing to free and nothing is started; the next generation looks again (it may start meanwhile).
      if (busy === undefined) return;
      if (!busy) {
        await this.free(other);
        await this.record(`${other}, handover`);
        break;
      }
      if (this.now() - started >= HANDOVER_WAIT_MS) {
        throw new ConfigError(
          `${other === 'tela' ? 'Tela' : 'ComfyUI'} was still generating after ${HANDOVER_WAIT_MS / 60_000} minutes, so it could not free the GPU for ${kind}. Let it finish, then run this again.`,
        );
      }
      await this.sleep(HANDOVER_POLL_MS);
    }
    this.last = kind;
  }

  /** Whether the provider is generating; undefined when its server does not answer. */
  private async busy(kind: LocalProvider): Promise<boolean | undefined> {
    const count = (value: unknown) => (typeof value === 'number' ? value : Array.isArray(value) ? value.length : 0);
    try {
      if (kind === 'comfyui') {
        const response = await this.fetchImpl(`${this.comfyUrl}/queue`, { signal: AbortSignal.timeout(REQUEST_MS) });
        if (!response.ok) return undefined;
        const queue = (await response.json()) as { queue_running?: unknown; queue_pending?: unknown };
        return count(queue.queue_running) + count(queue.queue_pending) > 0;
      }
      const tela = this.tela();
      if (!tela) return undefined;
      const response = await this.fetchImpl(`${tela.url}/health`, {
        headers: tela.apiKey ? { authorization: `Bearer ${tela.apiKey}` } : {},
        signal: AbortSignal.timeout(REQUEST_MS),
      });
      if (!response.ok) return undefined;
      const health = (await response.json()) as { jobs_in_progress?: unknown; jobs_queued?: unknown };
      return count(health.jobs_in_progress) + count(health.jobs_queued) > 0;
    } catch {
      return undefined;
    }
  }

  private async free(kind: LocalProvider): Promise<void> {
    const response =
      kind === 'comfyui'
        ? await this.fetchImpl(`${this.comfyUrl}/free`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ unload_models: true, free_memory: true }),
            signal: AbortSignal.timeout(60_000),
          })
        : await freeTela(this.tela()!.url, this.tela()!.apiKey, this.fetchImpl);
    if (!response.ok) throw new ConfigError(`${kind === 'tela' ? 'Tela' : 'ComfyUI'} did not free its GPU memory: HTTP ${response.status}.`);
  }
}

/** `POST /free` on a Tela server: it unloads its models from the GPU and keeps running. */
export function freeTela(url: string, apiKey: string | undefined, fetchImpl: typeof fetch = fetch): Promise<Response> {
  return fetchImpl(`${url}/free`, {
    method: 'POST',
    headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(60_000),
  });
}

/** The provider with the handover before every call that generates (a cache hit never reaches it). */
export function withGpuHandover(provider: Provider, kind: LocalProvider, handover: GpuHandover): Provider {
  return new Proxy(provider, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver) as unknown;
      if (typeof value !== 'function' || property === 'fingerprint') return value;
      return async (...args: unknown[]) => {
        await handover.before(kind);
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

export interface TelaFreeResult {
  url: string;
  /** Free GPU memory in MB before and after, as the server's health check reports it. */
  freeMbBefore?: number;
  freeMbAfter?: number;
}

/**
 * The free after a failed tela generation (POL-FreeTelaOnFailure): Tela frees its GPU memory, recorded as
 * `gpu-memory-freed`. A server that does not answer has nothing to free; false then, and no event.
 */
export async function freeTelaAfterFailure(root: string, options: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch } = {}): Promise<boolean> {
  const { url, apiKey } = telaSettings(options.env ?? process.env);
  const response = await freeTela(url, apiKey, options.fetchImpl ?? ((...args) => fetch(...args))).catch(() => undefined);
  if (!response?.ok) return false;
  await appendEvents(root, [{ at: new Date().toISOString(), project: '', kind: 'gpu-memory-freed', detail: 'tela, failed generation' }]);
  return true;
}

/** `tela free`: Tela frees its GPU memory on request and keeps running; the free memory before and after is reported. */
export async function telaFree(root: string, options: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; log?: (line: string) => void } = {}): Promise<TelaFreeResult> {
  const env = options.env ?? process.env;
  const fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  const log = options.log ?? console.log;
  const { url, apiKey } = telaSettings(env);
  const headers: Record<string, string> = apiKey ? { authorization: `Bearer ${apiKey}` } : {};
  const freeMb = async (): Promise<number | undefined> => {
    const response = await fetchImpl(`${url}/health`, { headers, signal: AbortSignal.timeout(REQUEST_MS) });
    const health = (await response.json()) as { vram_free_mb?: unknown };
    return typeof health.vram_free_mb === 'number' ? health.vram_free_mb : undefined;
  };
  let before: number | undefined;
  try {
    before = await freeMb();
  } catch {
    throw new ConfigError(`No Tela server answers at ${url}; there is nothing to free.`);
  }
  const response = await freeTela(url, apiKey, fetchImpl);
  if (!response.ok) throw new ConfigError(`Tela did not free its GPU memory: HTTP ${response.status}.`);
  const after = await freeMb().catch(() => undefined);
  const gb = (mb: number | undefined) => (mb === undefined ? 'unknown' : `${(mb / 1024).toFixed(1)} GB`);
  log(`Tela freed its GPU memory: ${gb(before)} free before, ${gb(after)} after. It keeps running and loads its model again with the next generation.`);
  await appendEvents(root, [{ at: new Date().toISOString(), project: '', kind: 'gpu-memory-freed', detail: 'tela, request' }]);
  return { url, ...(before !== undefined ? { freeMbBefore: before } : {}), ...(after !== undefined ? { freeMbAfter: after } : {}) };
}
