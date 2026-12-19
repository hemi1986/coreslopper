// The board's plan viewer route (ST-270, HS-309): Meridian's plan viewers are the only served files that may run a
// script, in a sandbox without origin and without network. Every other served file keeps the policy of ADR 0030.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const PLAN_POLICY =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'; sandbox allow-scripts";
const WITHOUT_SCRIPTS ="default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox";

const VIEWER = '<!doctype html><title>Plan</title><script>document.title = "drawn";</script>';

async function put(path: string, content: string): Promise<void> {
  await mkdir(join(path, '..'), { recursive: true });
  await writeFile(path, content);
}

/** A workspace with the project "neon" and the series "orbit", each with both plan viewers. */
async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-plan-viewer-'));
  temporary.push(root);
  await put(join(root, 'projects', 'neon', 'project.yaml'), 'slug: neon\n');
  await put(join(root, 'projects', 'orbit', 'series.yaml'), 'slug: orbit\n');
  for (const slug of ['neon', 'orbit']) {
    for (const name of ['plates.html', 'shots.html']) await put(join(root, 'projects', slug, 'review', 'worlds', name), VIEWER);
  }
  return root;
}

async function get(root: string, url: string) {
  const handler = boardHandler({ root });
  const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host: '127.0.0.1:4848' } });
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((done) => {
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      headers: {} as Record<string, unknown>,
      setHeader(name: string, value: unknown) { this.headers[name.toLowerCase()] = value; },
      writeHead(status: number, head: Record<string, unknown> = {}) { this.statusCode = status; Object.assign(this.headers, head); return this; },
      write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
      end(chunk?: Buffer | string) { if (chunk) chunks.push(Buffer.from(chunk)); done({ status: this.statusCode, headers: this.headers, body: Buffer.concat(chunks).toString('utf8') }); },
      on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
    };
    void handler(req as never, res as never);
  });
}

describe('the file routes', () => {
  it.each([
    '/files/neon/review/worlds/plates.html',
    '/files/neon/review/worlds/shots.html',
    '/series-files/orbit/review/worlds/plates.html',
    '/series-files/orbit/review/worlds/shots.html',
  ])('serve the plan viewer at %s with the policy without scripts', async (url) => {
    const response = await get(await workspace(), url);

    expect(response.status).toBe(200);
    expect(response.headers['content-security-policy']).toBe(WITHOUT_SCRIPTS);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('the plan viewer route', () => {
  it.each([
    '/world-plan/neon/plates.html',
    '/world-plan/neon/shots.html',
    '/series-world-plan/orbit/plates.html',
    '/series-world-plan/orbit/shots.html',
  ])('serves %s with scripts in a sandbox without origin and network, to the character', async (url) => {
    const response = await get(await workspace(), url);

    expect(response.status).toBe(200);
    expect(response.headers['content-security-policy']).toBe(PLAN_POLICY);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(response.body).toBe(VIEWER);
  });
});
