import { OPENVERSE_LICENCES, ValidationError, type OpenverseMediaType } from '@coreslopper/core';
import type { FetchLike } from './http.js';

// The public Openverse API (https://api.openverse.org/v1/). Anonymous calls get
// the anonymous rate limit; with OPENVERSE_CLIENT_ID and OPENVERSE_CLIENT_SECRET
// the client takes a token first and gets the higher one. Nothing is retried:
// a rate-limit answer is reported with its wait time.

export const OPENVERSE_API = 'https://api.openverse.org/v1';
const TIMEOUT_MS = 30_000;
/** The largest file `download` takes; a larger body is aborted while it streams. */
export const OPENVERSE_MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024;
/** Redirects `download` follows, each to an https URL. */
const MAX_REDIRECTS = 5;

export type OpenverseAspect = 'wide' | 'tall' | 'square';

/** One search or detail result, as the API returns it (the fields this client reads). */
export interface OpenverseResult {
  id: string;
  title?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  license?: string | null;
  license_version?: string | null;
  license_url?: string | null;
  foreign_landing_url?: string | null;
  url?: string | null;
  filetype?: string | null;
  filesize?: number | null;
  width?: number | null;
  height?: number | null;
  /** Audio: milliseconds. */
  duration?: number | null;
  attribution?: string | null;
}

/** A rate-limit answer (HTTP 429): the caller reports it and waits, never loops. */
export class OpenverseRateLimited extends ValidationError {
  constructor(readonly waitSeconds: number | undefined) {
    super(
      `Openverse rate limit reached; ${waitSeconds !== undefined ? `wait ${waitSeconds} s` : 'wait a while'} before the next call` +
        ' (OPENVERSE_CLIENT_ID and OPENVERSE_CLIENT_SECRET in .env give a higher limit).',
    );
    this.name = 'OpenverseRateLimited';
  }
}

export interface OpenverseClientOptions {
  fetchImpl?: FetchLike;
  env?: Record<string, string | undefined>;
  baseUrl?: string;
}

const endpoint = (type: OpenverseMediaType) => (type === 'image' ? 'images' : 'audio');

/** Seconds from a `Retry-After` header: a number of seconds or an HTTP date. */
function retryAfter(response: Response): number | undefined {
  const header = response.headers.get('retry-after');
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - Date.now()) / 1000)) : undefined;
}

export class OpenverseClient {
  private readonly fetchImpl: FetchLike;
  private readonly env: Record<string, string | undefined>;
  private readonly baseUrl: string;
  private token?: string;

  constructor(options: OpenverseClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.env = options.env ?? process.env;
    this.baseUrl = (options.baseUrl ?? OPENVERSE_API).replace(/\/+$/, '');
  }

  /** The search URL: the licence filter is always the fixed one. */
  searchUrl(query: string, type: OpenverseMediaType, options: { limit?: number; aspect?: OpenverseAspect } = {}): string {
    const params = new URLSearchParams({ q: query, license: OPENVERSE_LICENCES.join(',') });
    if (options.limit !== undefined) params.set('page_size', String(options.limit));
    if (options.aspect && type === 'image') params.set('aspect_ratio', options.aspect);
    return `${this.baseUrl}/${endpoint(type)}/?${params.toString()}`;
  }

  async search(query: string, type: OpenverseMediaType, options: { limit?: number; aspect?: OpenverseAspect } = {}): Promise<OpenverseResult[]> {
    const body = await this.getJson(this.searchUrl(query, type, options));
    const results = (body as { results?: unknown }).results;
    if (!Array.isArray(results)) throw new ValidationError('Openverse answered without a results list');
    return results.filter((entry): entry is OpenverseResult => Boolean(entry) && typeof (entry as OpenverseResult).id === 'string');
  }

  async get(id: string, type: OpenverseMediaType): Promise<OpenverseResult> {
    if (!/^[A-Za-z0-9-]+$/.test(id)) throw new ValidationError(`not an Openverse id: ${id}`);
    const body = (await this.getJson(`${this.baseUrl}/${endpoint(type)}/${id}/`)) as OpenverseResult;
    if (typeof body?.id !== 'string') throw new ValidationError(`Openverse answered without the ${type} ${id}`);
    return body;
  }

  /**
   * The bytes of a result's file: over https only (every redirect too), with a
   * `content-type` of the fetch's type (`image/*`, `audio/*`), and at most
   * OPENVERSE_MAX_DOWNLOAD_BYTES, counted while the body streams.
   */
  async download(url: string, type: OpenverseMediaType): Promise<Buffer> {
    let current = url;
    let response: Response | undefined;
    for (let hop = 0; ; hop++) {
      if (!/^https:\/\//i.test(current)) throw new ValidationError(`Openverse file ${url}: downloads go over https only, not ${current}`);
      response = await this.call(current, { redirect: 'manual' });
      if (response.status < 300 || response.status >= 400) break;
      const location = response.headers.get('location');
      if (!location) throw new ValidationError(`downloading ${url} failed: HTTP ${response.status} without a location`);
      if (hop >= MAX_REDIRECTS) throw new ValidationError(`downloading ${url} failed: more than ${MAX_REDIRECTS} redirects`);
      current = new URL(location, current).toString();
    }
    if (!response.ok) throw new ValidationError(`downloading ${url} failed: HTTP ${response.status}`);
    const contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!contentType.startsWith(`${type}/`)) {
      await response.body?.cancel().catch(() => undefined);
      throw new ValidationError(`Openverse file ${url} is not ${type === 'image' ? 'an image' : 'audio'}: its content-type is "${contentType || 'missing'}"`);
    }
    const tooLarge = () => new ValidationError(`Openverse file ${url} is larger than ${OPENVERSE_MAX_DOWNLOAD_BYTES / (1024 * 1024)} MB; it was not downloaded`);
    if (Number(response.headers.get('content-length') ?? 0) > OPENVERSE_MAX_DOWNLOAD_BYTES) {
      await response.body?.cancel().catch(() => undefined);
      throw tooLarge();
    }
    if (!response.body) return Buffer.alloc(0);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > OPENVERSE_MAX_DOWNLOAD_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw tooLarge();
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks);
  }

  private async authorization(): Promise<Record<string, string>> {
    const id = this.env.OPENVERSE_CLIENT_ID?.trim();
    const secret = this.env.OPENVERSE_CLIENT_SECRET?.trim();
    if (!id || !secret) return {};
    if (!this.token) {
      const response = await this.call(`${this.baseUrl}/auth_tokens/token/`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
      });
      if (!response.ok) throw new ValidationError(`Openverse refused OPENVERSE_CLIENT_ID/OPENVERSE_CLIENT_SECRET: HTTP ${response.status}`);
      const token = ((await response.json()) as { access_token?: unknown }).access_token;
      if (typeof token !== 'string' || !token) throw new ValidationError('Openverse answered the token request without an access token');
      this.token = token;
    }
    return { authorization: `Bearer ${this.token}` };
  }

  private async getJson(url: string): Promise<unknown> {
    const response = await this.call(url, { headers: { accept: 'application/json', ...(await this.authorization()) } });
    if (response.status === 404) throw new ValidationError(`Openverse has no such result (${url})`);
    if (!response.ok) {
      const text = (await response.text()).slice(0, 300);
      throw new ValidationError(`Openverse ${response.status}: ${text}`);
    }
    return response.json();
  }

  private async call(url: string, init: RequestInit): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (error) {
      throw new ValidationError(`Openverse could not be reached: ${(error as Error).message}`);
    }
    if (response.status === 429) throw new OpenverseRateLimited(retryAfter(response));
    return response;
  }
}
