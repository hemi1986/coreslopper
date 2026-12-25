import { createHash } from 'node:crypto';
import { mkdir, rename, rm, stat, utimes } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { serveMedia } from './board-http.js';
import { runFfmpeg, type FfmpegRunner } from './release-media.js';

// Small previews of the pictures the board shows in lists (ADR 0080): `?w=480` on a file route answers a WebP of that
// width from `.cache/thumbs/`, made on the first request. A keyframe is a PNG of about 2 MB; its preview has some 30 kB
// and lies on the workspace's own disk even when the picture is on a media drive.

/** The widths a preview comes in; any other `w` serves the picture itself. */
export const THUMB_WIDTHS: readonly number[] = [480, 960];
const PICTURE = /^\.(png|jpe?g|webp)$/;
/** ffmpeg processes at the same time. */
const RUNS = 3;

export function thumbnails(options: { root: string; run?: FfmpegRunner }) {
  const run = options.run ?? runFfmpeg;
  const folder = join(options.root, '.cache', 'thumbs');
  const making = new Map<string, Promise<void>>();
  let active = 0;
  const waiting: (() => void)[] = [];
  let count = 0;

  async function make(source: string, target: string, width: number, modified: Date): Promise<void> {
    if (active >= RUNS) await new Promise<void>((next) => waiting.push(next));
    else active++;
    const draft = `${target}.tmp-${process.pid}-${count++}.webp`;
    try {
      await mkdir(folder, { recursive: true });
      await run(['-v', 'error', '-i', source, '-frames:v', '1', '-vf', `scale='min(${width},iw)':-2`, '-c:v', 'libwebp', '-quality', '80', draft]);
      // The preview carries its picture's change time: a picture that changes makes it stale.
      await utimes(draft, modified, modified);
      await rename(draft, target);
    } finally {
      await rm(draft, { force: true });
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  /** Serve `rel` of `base` like `serveMedia`, as a preview when the address asks for one (`w`) and one can be made. */
  return async function serve(req: IncomingMessage, res: ServerResponse, base: string, rel: string, query: URLSearchParams): Promise<void> {
    const width = Number(query.get('w'));
    const source = resolve(base, rel);
    if (!THUMB_WIDTHS.includes(width) || !PICTURE.test(extname(source).toLowerCase()) || !source.startsWith(resolve(base) + sep)) return serveMedia(req, res, base, rel);
    const info = await stat(source).catch(() => undefined);
    if (!info?.isFile()) return serveMedia(req, res, base, rel);
    const name = `${createHash('sha256').update(`${width}\n${source}`).digest('hex').slice(0, 32)}.webp`;
    const target = join(folder, name);
    const kept = await stat(target).catch(() => undefined);
    if (!kept || Math.abs(kept.mtimeMs - info.mtimeMs) > 5) {
      const key = `${target}\n${info.mtimeMs}`;
      let job = making.get(key);
      if (!job) making.set(key, (job = make(source, target, width, info.mtime).finally(() => making.delete(key))));
      try {
        await job;
      } catch {
        // No ffmpeg, or a picture it cannot read: the picture itself is the preview.
        return serveMedia(req, res, base, rel);
      }
    }
    return serveMedia(req, res, folder, name);
  };
}
