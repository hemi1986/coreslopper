import { existsSync, readFileSync } from 'node:fs';
import { Agent, request as httpsRequest } from 'node:https';
import { join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { ConfigError, GpuNotReadyError, VAST_SERVER_KEYS, readVastServer, repoRoot, type GpuOffer } from '@coreslopper/core';
import { ComfyUIProvider, type ComfyUIProviderOptions } from './comfyui.js';
import { HttpStatusError, delay, type FetchLike } from './http.js';

/**
 * The vast.ai REST API and a rental's instance portal, translated into the GPU rental's words (ADR 0059: an
 * anti-corruption layer over `fetch`, no `vastai` CLI). Sources: F2–F12 in docs/research/vast-gpu-rental.md.
 */

export const VAST_API_URL = 'https://console.vast.ai/api/v0';

/** The ComfyUI port behind the portal's token check, and the portal's own port (F10–F12). */
const COMFY_PORT = '8188';
const PORTAL_PORT = '1111';

export class VastApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** vast.ai's own message, when it sent one. */
    readonly vastMessage?: string,
  ) {
    super(message);
    this.name = 'VastApiError';
  }
}

/**
 * vast.ai gave no clear answer to a create (network error, timeout, 5xx, or no instance id): a rental may exist
 * anyway.
 */
export class VastUncertainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VastUncertainError';
  }
}

/**
 * The instance portal serves HTTPS with a self-signed certificate (`ENABLE_HTTPS=true`, F9). This agent accepts
 * it, and it is used for the portal call alone – never globally, never for ComfyUI or the vast.ai API.
 */
const portalAgent = new Agent({ rejectUnauthorized: false });

/** GET over HTTPS to an instance portal; refuses any other scheme, so the token never goes out in clear text. */
export const portalHttpsFetch: FetchLike = (input, init = {}) =>
  new Promise<Response>((resolvePromise, reject) => {
    const url = new URL(input);
    if (url.protocol !== 'https:') {
      reject(new Error(`The instance portal is called over HTTPS only (got ${url.protocol}).`));
      return;
    }
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value;
    });
    const call = httpsRequest(url, { method: init.method ?? 'GET', headers, agent: portalAgent, timeout: 30_000 }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () => resolvePromise(new Response(Buffer.concat(chunks), { status: response.statusCode ?? 500 })));
      response.on('error', reject);
    });
    call.on('timeout', () => call.destroy(new Error('instance portal timeout')));
    call.on('error', reject);
    init.signal?.addEventListener('abort', () => call.destroy(new Error('aborted')));
    call.end();
  });

/** A tunnel URL is trusted only when it is HTTPS on a Cloudflare quick tunnel (F9, F12). */
export function isQuickTunnelUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.trycloudflare.com') && !url.username && !url.password;
  } catch {
    return false;
  }
}

export interface VastClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  /** The instance portal's HTTPS client; defaults to `portalHttpsFetch`. */
  portalFetchImpl?: FetchLike;
  /** Tries per API request that may be repeated (a 429 always; a network error or 5xx only when idempotent); the wait doubles from `backoffMs`, capped at 60 s. */
  maxAttempts?: number;
  backoffMs?: number;
}

export interface VastInstance {
  id: string;
  label?: string;
  status?: string;
  publicIp?: string;
  /** Internal port (`8188/tcp`) → the external port on the public IP. */
  ports: Record<string, string>;
  gpu?: string;
  /** `dph_total`: what the rental costs per hour. */
  hourlyPrice?: number;
  /** `start_date` (unix seconds) as an ISO time: when vast.ai started the rental. */
  startedAt?: string;
}

function vastMessageOf(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return typeof body === 'string' && body.trim() ? body.trim() : undefined;
  const record = body as Record<string, unknown>;
  for (const key of ['msg', 'message', 'error', 'detail']) {
    if (typeof record[key] === 'string' && (record[key] as string).trim()) return (record[key] as string).trim();
  }
  return undefined;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function instanceOf(raw: Record<string, unknown>): VastInstance {
  const ports: Record<string, string> = {};
  if (raw.ports && typeof raw.ports === 'object') {
    for (const [internal, mappings] of Object.entries(raw.ports as Record<string, unknown>)) {
      const first = Array.isArray(mappings) ? (mappings[0] as { HostPort?: unknown } | undefined) : undefined;
      if (first?.HostPort !== undefined) ports[internal] = String(first.HostPort);
    }
  }
  return {
    id: String(raw.id),
    ...(typeof raw.label === 'string' ? { label: raw.label } : {}),
    ...(typeof raw.actual_status === 'string' ? { status: raw.actual_status } : {}),
    ...(typeof raw.public_ipaddr === 'string' && raw.public_ipaddr.trim() ? { publicIp: raw.public_ipaddr.trim() } : {}),
    ports,
    ...(typeof raw.gpu_name === 'string' && raw.gpu_name.trim() ? { gpu: raw.gpu_name.trim() } : {}),
    ...(typeof raw.dph_total === 'number' && Number.isFinite(raw.dph_total) && raw.dph_total > 0 ? { hourlyPrice: raw.dph_total } : {}),
    ...(typeof raw.start_date === 'number' && Number.isFinite(raw.start_date) && raw.start_date > 0
      ? { startedAt: new Date(raw.start_date * 1000).toISOString() }
      : {}),
  };
}

export class VastClient {
  private readonly baseUrl: string;
  /** The instance list's API version (v1); every other call is on v0. */
  private readonly listBaseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly portalFetchImpl: FetchLike;
  private readonly maxAttempts: number;
  private readonly backoffMs: number;

  constructor(private readonly options: VastClientOptions) {
    this.baseUrl = (options.baseUrl ?? VAST_API_URL).replace(/\/$/, '');
    this.listBaseUrl = this.baseUrl.replace(/\/v0$/, '/v1');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? delay;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.portalFetchImpl = options.portalFetchImpl ?? portalHttpsFetch;
    this.maxAttempts = options.maxAttempts ?? 8;
    this.backoffMs = options.backoffMs ?? 1_000;
  }

  /**
   * One API call. A 429 is always waited out and tried again (vast.ai sends no Retry-After, F7). A network error
   * or a 5xx is tried again only for an idempotent call (a read or a destroy); a create is never sent twice, and
   * its uncertain answer is a `VastUncertainError`.
   */
  private async call(method: string, path: string, body?: unknown, { idempotent = true, base = this.baseUrl } = {}): Promise<unknown> {
    const url = `${base}${path}`;
    let lastError: unknown;
    for (let attempt = 0; attempt < this.maxAttempts; attempt += 1) {
      if (attempt > 0) await this.sleep(Math.min(60_000, this.backoffMs * 2 ** (attempt - 1)));
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: {
            authorization: `Bearer ${this.options.apiKey}`,
            accept: 'application/json',
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (!idempotent) throw new VastUncertainError(`vast.ai ${method} ${path.split('?')[0]}: ${error instanceof Error ? error.message : String(error)}`);
        lastError = error;
        continue;
      }
      let parsed: unknown;
      try {
        parsed = await readBody(response);
      } catch (error) {
        if (!idempotent) throw new VastUncertainError(`vast.ai ${method} ${path.split('?')[0]}: ${error instanceof Error ? error.message : String(error)}`);
        lastError = error;
        continue;
      }
      if (response.ok) return parsed;
      const vastMessage = vastMessageOf(parsed);
      const error = new VastApiError(
        `vast.ai ${method} ${path.split('?')[0]} ${response.status}${vastMessage ? `: ${vastMessage}` : ''}`,
        response.status,
        vastMessage,
      );
      if (!idempotent && response.status >= 500 && response.status !== 429) throw new VastUncertainError(error.message);
      if (response.status === 429 || (idempotent && response.status >= 500)) {
        lastError = error;
        continue;
      }
      throw error;
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /** On-demand, verified, rentable single-GPU offers of the wanted GPUs with enough disk, cheapest first. */
  async searchOffers(gpus: string[], diskGb: number): Promise<GpuOffer[]> {
    const body = await this.call('POST', '/bundles/', {
      gpu_name: { in: gpus },
      num_gpus: { eq: 1 },
      verified: { eq: true },
      rentable: { eq: true },
      rented: { eq: false },
      disk_space: { gte: diskGb },
      type: 'ondemand',
      order: [['dph_total', 'asc']],
      limit: 64,
    });
    const offers = (body as { offers?: unknown }).offers;
    if (!Array.isArray(offers)) return [];
    return offers.map((raw: Record<string, unknown>) => ({
      id: String(raw.id),
      gpu: String(raw.gpu_name ?? ''),
      hourlyPrice: Number(raw.dph_total),
      // The search answers `verification: "verified"` and `is_bid: false` (observed 2026-11-29, F18); an offer
      // that does not say so is skipped.
      verified: raw.verification === 'verified' || raw.verified === true,
      onDemand: raw.is_bid === false,
    }));
  }

  /** The instances with this label, whatever their state. */
  async instancesLabelled(label: string): Promise<VastInstance[]> {
    const filters = encodeURIComponent(JSON.stringify({ label: { eq: label } }));
    // The list is on v1; v0 answers 410 deprecated_endpoint (observed 2026-11-29, F18).
    const body = await this.call('GET', `/instances/?select_filters=${filters}`, undefined, { base: this.listBaseUrl });
    const instances = (body as { instances?: unknown }).instances;
    if (!Array.isArray(instances)) return [];
    return instances.map((raw: Record<string, unknown>) => instanceOf(raw)).filter((instance) => instance.label === label);
  }

  /** The on-start script of a template, so a rent can add its provisioning before the entrypoint runs. */
  async templateOnstart(template: string): Promise<string> {
    const filters = encodeURIComponent(JSON.stringify({ hash_id: { eq: template } }));
    const body = await this.call('GET', `/template/?select_filters=${filters}`);
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const nested = record.templates ?? record.template;
    const list = Array.isArray(nested) ? (nested as Record<string, unknown>[]) : [nested && typeof nested === 'object' ? (nested as Record<string, unknown>) : record];
    const entry = list.find((candidate) => candidate.hash_id === template) ?? list[0];
    const onstart = entry?.onstart ?? entry?.on_start;
    if (typeof onstart !== 'string' || onstart.trim() === '') {
      throw new ConfigError(`vast.ai template ${template} has no on-start script; cannot provision the Fun ControlNet files.`);
    }
    return onstart;
  }

  /** Rent an offer with a template; the access token becomes the portal's `WEB_PASSWORD` (F4, F8, F10). */
  async createInstance(
    offerId: string,
    request: { template: string; label: string; diskGb: number; token: string; onstart?: string },
  ): Promise<string> {
    const body = await this.call(
      'PUT',
      `/asks/${encodeURIComponent(offerId)}/`,
      {
        template_hash_id: request.template,
        label: request.label,
        disk: request.diskGb,
        ...(request.onstart ? { onstart: request.onstart } : {}),
        // The portal serves HTTPS, so the token is never sent to it in clear text.
        env: { WEB_PASSWORD: request.token, ENABLE_HTTPS: 'true' },
      },
      { idempotent: false },
    );
    const id = (body as { new_contract?: unknown }).new_contract;
    if (id === undefined || id === null || id === '') throw new VastUncertainError('vast.ai answered the rent without an instance id (no new_contract).');
    return String(id);
  }

  /** The instance, or undefined when vast.ai answers 404: it no longer has it. */
  async instance(id: string): Promise<VastInstance | undefined> {
    let body: unknown;
    try {
      body = await this.call('GET', `/instances/${encodeURIComponent(id)}/`);
    } catch (error) {
      if (error instanceof VastApiError && error.status === 404) return undefined;
      throw error;
    }
    // An answer without the instance is not taken as gone: right after the rent vast.ai may not know it yet.
    const raw = (body as { instances?: unknown }).instances;
    return instanceOf({ id, ...(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}) });
  }

  /**
   * Destroy, never stop: a stopped instance keeps costing storage (F6). A 404 – on the first try, or on a retry
   * after an answer that was lost – means the instance is gone, so it counts as destroyed.
   */
  async destroyInstance(id: string): Promise<void> {
    try {
      await this.call('DELETE', `/instances/${encodeURIComponent(id)}/`);
    } catch (error) {
      if (error instanceof VastApiError && error.status === 404) return;
      throw error;
    }
  }

  /**
   * The HTTPS tunnel URL of the rental's ComfyUI, asked from the instance portal over HTTPS with the access token
   * (F12); undefined while the container, the portal or the tunnel is not up yet, or when the answer names no
   * Cloudflare quick tunnel.
   */
  async comfyServerUrl(instance: VastInstance, token: string): Promise<string | undefined> {
    const portalPort = instance.ports[`${PORTAL_PORT}/tcp`];
    if (!instance.publicIp || !portalPort) return undefined;
    try {
      const response = await this.portalFetchImpl(`https://${instance.publicIp}:${portalPort}/get-all-quick-tunnels`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) return undefined;
      const tunnels = (await response.json()) as unknown;
      if (!Array.isArray(tunnels)) return undefined;
      const comfy = tunnels.find(
        (tunnel: { targetUrl?: unknown; tunnelUrl?: unknown }) =>
          typeof tunnel.targetUrl === 'string' &&
          new URL(tunnel.targetUrl).port === COMFY_PORT &&
          isQuickTunnelUrl(tunnel.tunnelUrl),
      ) as { tunnelUrl: string } | undefined;
      return comfy?.tunnelUrl.replace(/\/$/, '');
    } catch {
      return undefined;
    }
  }

  /**
   * Ready: ComfyUI answers with the access token and refuses a request without it (F11, F13). `unreachable`: the
   * tunnel itself does not answer (a network error, or Cloudflare's 530 for a tunnel without origin), so a new
   * tunnel URL has to be asked for (quick tunnels are random per start, F9).
   */
  async comfyReadiness(serverUrl: string, token: string): Promise<'ready' | 'booting' | 'unreachable'> {
    if (!isQuickTunnelUrl(serverUrl)) return 'unreachable';
    const probe = async (headers: Record<string, string>, readBody = false): Promise<{ status?: number; stats?: boolean }> => {
      try {
        const response = await this.fetchImpl(`${serverUrl}/system_stats`, { headers, signal: AbortSignal.timeout(this.timeoutMs) });
        if (!readBody || response.status !== 200) {
          await response.body?.cancel().catch(() => undefined);
          return { status: response.status };
        }
        const body = await response.json().catch(() => undefined);
        return { status: 200, stats: Boolean(body && typeof body === 'object' && 'system' in body) };
      } catch {
        return { status: undefined };
      }
    };
    const withToken = await probe({ authorization: `Bearer ${token}` }, true);
    if (withToken.status === undefined || withToken.status === 530) return 'unreachable';
    // While ComfyUI boots, the portal's proxy answers 200 with a "Loading..." HTML page (observed 2026-11-29, F18):
    // only ComfyUI's own JSON counts.
    if (withToken.status !== 200 || !withToken.stats) return 'booting';
    const without = await probe({});
    return without.status === 401 || without.status === 403 ? 'ready' : 'booting';
  }

  async comfyReady(serverUrl: string, token: string): Promise<boolean> {
    return (await this.comfyReadiness(serverUrl, token)) === 'ready';
  }
}

/** The shipped MiniMax H3 workflows of the vast provider (ST-076). */
export function vastWorkflowsDir(): string {
  return join(repoRoot(), 'comfyui/vast');
}

/**
 * The ready rental's ComfyUI as a vast generation sees it now (`VAST_COMFYUI_URL`, `VAST_COMFYUI_TOKEN`). `gpu up`
 * writes them to the workspace's `.env` and `gpu down` removes them, maybe in another process (the board, a terminal)
 * since this one started, so the file is read again; when it exists it alone decides. Without a `.env` the process
 * environment names them (a container).
 */
export function vastServerEnv(root = repoRoot(), env: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const path = join(resolve(root), '.env');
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

export interface VastProviderOptions extends Omit<ComfyUIProviderOptions, 'baseUrl' | 'name'> {
  /** The ready rental's environment (`VAST_COMFYUI_URL`, `VAST_COMFYUI_TOKEN`); default `vastServerEnv()`. */
  env?: Record<string, string | undefined>;
}

/**
 * The `vast` provider (ADR 0059, ST-074): the ComfyUI adapter on the ready rental's ComfyUI, with the MiniMax H3
 * workflows of `comfyui/vast/`. Every request goes to the rental's HTTPS quick tunnel and carries its access token;
 * `COMFYUI_URL` is never used. Without a ready rental it is not built (`GpuNotReadyError`), so nothing is queued.
 */
export class VastProvider extends ComfyUIProvider {
  constructor(options: VastProviderOptions = {}) {
    const { serverUrl, token } = readVastServer(options.env ?? vastServerEnv());
    if (!isQuickTunnelUrl(serverUrl)) {
      throw new ConfigError('VAST_COMFYUI_URL in .env is not the HTTPS tunnel of a vast rental. Shut it down with gpu down and rent again with gpu up.');
    }
    const origin = new URL(serverUrl).origin;
    const inner = options.fetchImpl ?? fetch;
    // The token goes only to the rental's tunnel, never anywhere else.
    const fetchImpl: FetchLike = (input, init = {}) => {
      if (new URL(input).origin !== origin) return Promise.reject(new Error(`The vast provider only calls its rental (${origin}), not ${input}.`));
      const headers = new Headers(init.headers);
      headers.set('authorization', `Bearer ${token}`);
      return inner(input, { ...init, headers });
    };
    super({
      ...options,
      baseUrl: serverUrl,
      workflowsDir: options.workflowsDir ?? vastWorkflowsDir(),
      fetchImpl,
      name: 'vast',
    });
  }

  /**
   * The rental's tunnel does not answer, or answers Cloudflare's 530 for a tunnel without origin: the rental is gone
   * (ST-075), so the generation stops with a `GpuNotReadyError` and the hint to rent the GPU again.
   */
  protected override modelFilesInstallHint(): string {
    return (
      'Download them into the rental\'s ComfyUI models folder, or run gpu down && gpu up: ' +
      'a fresh rental downloads the Fun ControlNet patch, SDPose and RT-DETR at boot.'
    );
  }

  protected override connectionError(error: unknown): Error {
    const unreachable = super.connectionError(error);
    const gone = unreachable instanceof ConfigError || (error instanceof HttpStatusError && error.status === 530);
    return gone ? new GpuNotReadyError({ cause: error }) : unreachable;
  }
}
