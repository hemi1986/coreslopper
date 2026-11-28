import type { GpuOffer } from '@coreslopper/core';
import { delay, type FetchLike } from './http.js';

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

export interface VastClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  /** Tries per request when vast.ai answers 429; the wait doubles from `backoffMs`, capped at 60 s. */
  rateLimitAttempts?: number;
  backoffMs?: number;
}

export interface VastInstance {
  id: string;
  label?: string;
  status?: string;
  publicIp?: string;
  /** Internal port (`8188/tcp`) → the external port on the public IP. */
  ports: Record<string, string>;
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
  };
}

export class VastClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly rateLimitAttempts: number;
  private readonly backoffMs: number;

  constructor(private readonly options: VastClientOptions) {
    this.baseUrl = (options.baseUrl ?? VAST_API_URL).replace(/\/$/, '');
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? delay;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.rateLimitAttempts = options.rateLimitAttempts ?? 8;
    this.backoffMs = options.backoffMs ?? 1_000;
  }

  /**
   * One API call. A 429 is always waited out and tried again (vast.ai sends no Retry-After, F7). A network error
   * or a 5xx is tried again only for a read or a destroy; a create is never sent twice on an uncertain answer.
   */
  private async call(method: string, path: string, body?: unknown, { safe = true } = {}): Promise<unknown> {
    const url = `${this.baseUrl}${path}`;
    let lastError: unknown;
    for (let attempt = 0; attempt < this.rateLimitAttempts; attempt += 1) {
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
        if (!safe) throw error;
        lastError = error;
        continue;
      }
      const parsed = await readBody(response);
      if (response.ok) return parsed;
      const vastMessage = vastMessageOf(parsed);
      const error = new VastApiError(
        `vast.ai ${method} ${path.split('?')[0]} ${response.status}${vastMessage ? `: ${vastMessage}` : ''}`,
        response.status,
        vastMessage,
      );
      if (response.status === 429 || (safe && response.status >= 500)) {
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
      verified: raw.verified === true,
      // An offer from an on-demand search is on-demand unless vast.ai says otherwise.
      onDemand: raw.type === undefined || raw.type === 'ondemand' || raw.type === 'on-demand',
    }));
  }

  /** The instances with this label, whatever their state. */
  async instancesLabelled(label: string): Promise<VastInstance[]> {
    const filters = encodeURIComponent(JSON.stringify({ label: { eq: label } }));
    const body = await this.call('GET', `/instances/?select_filters=${filters}`);
    const instances = (body as { instances?: unknown }).instances;
    if (!Array.isArray(instances)) return [];
    return instances.map((raw: Record<string, unknown>) => instanceOf(raw)).filter((instance) => instance.label === label);
  }

  /** Rent an offer with a template; the access token becomes the portal's `WEB_PASSWORD` (F4, F8, F10). */
  async createInstance(
    offerId: string,
    request: { template: string; label: string; diskGb: number; token: string },
  ): Promise<string> {
    const body = await this.call(
      'PUT',
      `/asks/${encodeURIComponent(offerId)}/`,
      { template_hash_id: request.template, label: request.label, disk: request.diskGb, env: { WEB_PASSWORD: request.token } },
      { safe: false },
    );
    const id = (body as { new_contract?: unknown }).new_contract;
    if (id === undefined || id === null) throw new VastApiError('vast.ai created no instance (no new_contract).', 200);
    return String(id);
  }

  async instance(id: string): Promise<VastInstance> {
    const body = await this.call('GET', `/instances/${encodeURIComponent(id)}/`);
    const raw = (body as { instances?: unknown }).instances;
    return instanceOf({ id, ...(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}) });
  }

  /** Destroy, never stop: a stopped instance keeps costing storage (F6). */
  async destroyInstance(id: string): Promise<void> {
    await this.call('DELETE', `/instances/${encodeURIComponent(id)}/`);
  }

  /**
   * The HTTPS tunnel URL of the rental's ComfyUI, asked from the instance portal with the access token (F12);
   * undefined while the container, the portal or the tunnel is not up yet.
   */
  async comfyServerUrl(instance: VastInstance, token: string): Promise<string | undefined> {
    const portalPort = instance.ports[`${PORTAL_PORT}/tcp`];
    if (!instance.publicIp || !portalPort) return undefined;
    try {
      const response = await this.fetchImpl(`http://${instance.publicIp}:${portalPort}/get-all-quick-tunnels`, {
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
          typeof tunnel.tunnelUrl === 'string' &&
          tunnel.tunnelUrl.startsWith('https://'),
      ) as { tunnelUrl: string } | undefined;
      return comfy?.tunnelUrl.replace(/\/$/, '');
    } catch {
      return undefined;
    }
  }

  /** Ready: ComfyUI answers with the access token and refuses a request without it (F11, F13). */
  async comfyReady(serverUrl: string, token: string): Promise<boolean> {
    const probe = async (headers: Record<string, string>): Promise<number | undefined> => {
      try {
        const response = await this.fetchImpl(`${serverUrl}/system_stats`, { headers, signal: AbortSignal.timeout(this.timeoutMs) });
        await response.body?.cancel().catch(() => undefined);
        return response.status;
      } catch {
        return undefined;
      }
    };
    if ((await probe({ authorization: `Bearer ${token}` })) !== 200) return false;
    const without = await probe({});
    return without === 401 || without === 403;
  }
}
