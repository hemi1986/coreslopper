import { createReadStream, type ReadStream } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { ValidationError } from '@coreslopper/core';

/** The board's HTTP helpers, shared by the shell and a view's routes. */

export const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.lrc': 'text/plain; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.ics': 'text/calendar; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.yaml': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

export function send(res: ServerResponse, status: number, value: string | Buffer, type = 'application/json; charset=utf-8'): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(value);
}

export const json = (res: ServerResponse, value: unknown, status = 200) => send(res, status, JSON.stringify(value));

export async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new ValidationError('request body too large');
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    // A body a client cannot make sense of is the client's mistake, never a server error.
    throw new ValidationError('request body is not valid JSON');
  }
}

/**
 * Served files are data, never a page that runs: an SVG or HTML file opened from the board gets no scripts (ADR 0030).
 * This holds for every served file but the plan viewers on their own route (`PLAN_VIEWER_POLICY`).
 */
const SERVED_FILE_POLICY = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox";

/**
 * The one exception (ADR 0075 decision 9, HS-309): Meridian's plan viewer draws with an inline script. `sandbox`
 * without `allow-same-origin` gives it an opaque origin – no cookie, no storage, no request to the board – and
 * `default-src 'none'` forbids every fetch. Only the plan viewer route may send it.
 */
export const PLAN_VIEWER_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; sandbox allow-scripts";

/** Serve a file of a release folder, with byte ranges so videos seek. */
export async function serveMedia(req: IncomingMessage, res: ServerResponse, base: string, rel: string, policy = SERVED_FILE_POLICY): Promise<void> {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('content-security-policy', policy);
  const target = resolve(base, rel);
  if (!target.startsWith(resolve(base) + sep)) return send(res, 403, 'forbidden', 'text/plain');
  const info = await stat(target).catch(() => undefined);
  if (!info?.isFile()) return send(res, 404, 'not found', 'text/plain');
  const type = MIME[extname(target).toLowerCase()] ?? 'application/octet-stream';
  // An address that names the file's version (`?v=<change time>`) never changes its content; any other is asked for
  // again, and an unchanged file answers 304 without its bytes.
  const etag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`;
  res.setHeader('etag', etag);
  res.setHeader('cache-control', /[?&]v=[^&]/.test(req.url ?? '') ? 'private, max-age=31536000, immutable' : 'private, no-cache');
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304);
    return void res.end();
  }
  const ifRange = req.headers['if-range'];
  const range = ifRange === undefined || ifRange === etag ? /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '') : null;
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, info.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1;
    if (start > end || start >= info.size) {
      res.writeHead(416, { 'content-range': `bytes */${info.size}` });
      return void res.end();
    }
    res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${info.size}`, 'content-length': end - start + 1 });
    return pipeFile(createReadStream(target, { start, end }), res);
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': info.size });
  pipeFile(createReadStream(target), res);
}

/** Send a file; a page that stops listening (a video that seeks) closes it, so no file stays open. */
function pipeFile(file: ReadStream, res: ServerResponse): void {
  file.on('error', () => res.destroy());
  res.on('close', () => file.destroy());
  file.pipe(res);
}
