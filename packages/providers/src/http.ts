import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);
export const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv']);
export const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac']);

export function mimeForPath(path: string): string {
  const extension = extname(path).toLowerCase();
  if (extension === '.png') return 'image/png';
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.webp') return 'image/webp';
  if (extension === '.svg') return 'image/svg+xml';
  if (extension === '.avif') return 'image/avif';
  if (extension === '.gif') return 'image/gif';
  if (extension === '.mp4') return 'video/mp4';
  if (extension === '.webm') return 'video/webm';
  if (extension === '.mp3') return 'audio/mpeg';
  if (extension === '.wav') return 'audio/wav';
  if (extension === '.m4a') return 'audio/mp4';
  if (extension === '.ogg') return 'audio/ogg';
  if (extension === '.flac') return 'audio/flac';
  return 'application/octet-stream';
}

/** A mono 16-bit PCM WAV of silence, e.g. a placeholder for an unused audio input. */
export function silentWav(seconds: number, sampleRate = 16_000): Buffer {
  const dataSize = Math.max(1, Math.round(seconds * sampleRate)) * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

export async function fileToDataUri(path: string): Promise<string> {
  const data = await readFile(path);
  return `data:${mimeForPath(path)};base64,${data.toString('base64')}`;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

/** A request that got an answer, but not a 2xx one; `status` is the HTTP status. */
export class HttpStatusError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class NonRetryableHttpError extends HttpStatusError {}

/** The one retry budget: four attempts, 500 ms base, doubling per attempt. */
export const HTTP_RETRY = { attempts: 4, backoffMs: 500 } as const;

export interface FetchRetryOptions {
  attempts?: number;
  /** Base backoff in ms; doubles per attempt. */
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

/**
 * fetch with retries: network errors and 408/409/429/5xx are retried with exponential backoff; other statuses
 * are returned to the caller. The last network error is rethrown.
 */
export async function fetchResponseWithRetry(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  options: FetchRetryOptions = {},
): Promise<Response> {
  const attempts = options.attempts ?? HTTP_RETRY.attempts;
  const backoff = options.backoffMs ?? HTTP_RETRY.backoffMs;
  const sleep = options.sleep ?? delay;
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        ...init,
        ...(options.timeoutMs ? { signal: AbortSignal.timeout(options.timeoutMs) } : {}),
      });
      if (!isRetryableStatus(response.status) || attempt === attempts - 1) return response;
      lastError = new Error(`HTTP ${response.status}`);
      await response.body?.cancel().catch(() => undefined);
    } catch (error) {
      lastError = error;
      if (attempt === attempts - 1) break;
    }
    await sleep(backoff * 2 ** attempt);
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchJsonWithRetry(
  label: string,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: FetchLike = fetch,
  attempts: number = HTTP_RETRY.attempts,
): Promise<Record<string, unknown>> {
  const response = await fetchResponseWithRetry(fetchImpl, url, init, { attempts, timeoutMs });
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  if (!response.ok) {
    const message = `${label} ${response.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`;
    if (!isRetryableStatus(response.status)) throw new NonRetryableHttpError(message, response.status);
    throw new HttpStatusError(message, response.status);
  }
  return body as Record<string, unknown>;
}

export function collectUrls(value: unknown, keyHint = ''): string[] {
  const found: string[] = [];
  if (typeof value === 'string') {
    if (/^https?:\/\//.test(value)) {
      const extension = extname(new URL(value).pathname).toLowerCase();
      if (
        IMAGE_EXTENSIONS.has(extension) ||
        VIDEO_EXTENSIONS.has(extension) ||
        AUDIO_EXTENSIONS.has(extension) ||
        keyHint === 'url' ||
        keyHint.endsWith('_url')
      ) {
        found.push(value);
      }
    }
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) found.push(...collectUrls(item, keyHint));
    return found;
  }
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      found.push(...collectUrls(item, key));
    }
  }
  return found;
}

export function extensionFor(contentType: string | null, url: string): string {
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase();
  if (type === 'image/png') return '.png';
  if (type === 'image/jpeg') return '.jpg';
  if (type === 'image/webp') return '.webp';
  if (type === 'image/svg+xml') return '.svg';
  if (type === 'video/mp4') return '.mp4';
  if (type === 'video/webm') return '.webm';
  if (type === 'audio/mpeg') return '.mp3';
  if (type === 'audio/wav' || type === 'audio/x-wav') return '.wav';
  if (type === 'audio/mp4') return '.m4a';
  const extension = extname(new URL(url).pathname).toLowerCase();
  if (IMAGE_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension) || AUDIO_EXTENSIONS.has(extension)) {
    return extension;
  }
  return '.bin';
}

export async function downloadOutputs(
  prefix: string,
  urls: string[],
  outputDir: string,
  timeoutMs: number,
  fetchImpl: FetchLike = fetch,
): Promise<string[]> {
  await mkdir(outputDir, { recursive: true });
  const files: string[] = [];
  for (const [index, url] of urls.entries()) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) throw new Error(`Failed to download ${prefix} output ${url}: ${response.status}`);
    const extension = extensionFor(response.headers.get('content-type'), url);
    const name = createHash('sha256').update(url).digest('hex').slice(0, 16);
    const path = join(outputDir, `${prefix}-${name}-${index}${extension}`);
    await writeFile(path, Buffer.from(await response.arrayBuffer()));
    files.push(path);
  }
  return files;
}
