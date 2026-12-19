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

  /** 404, and no script policy on the answer. */
  async function refused(url: string, root?: string): Promise<void> {
    const response = await get(root ?? (await workspace()), url);

    expect(response.status).toBe(404);
    expect(response.headers['content-security-policy']).toBeUndefined();
    expect(response.body).not.toContain('<script>');
  }

  it.each([
    ['/world-plan/neon/other.html'],
    ['/world-plan/neon/plates.htm'],
    ['/world-plan/neon/PLATES.html'],
    ['/world-plan/neon/review'],
    ['/world-plan/neon/'],
    ['/world-plan/neon'],
    ['/world-plan/neon/plates.html/'],
    ['/world-plan/neon/review/worlds/plates.html'],
    ['/series-world-plan/orbit/bible.md'],
  ])('answers any other name with 404: %s', async (url) => {
    const root = await workspace();
    for (const slug of ['neon', 'orbit']) await put(join(root, 'projects', slug, 'review', 'worlds', 'other.html'), VIEWER);

    await refused(url, root);
  });

  it.each([
    ['/world-plan/neon/../neon/plates.html'],
    ['/world-plan/orbit/../neon/plates.html'],
    ['/world-plan/neon/sub/../plates.html'],
    ['/world-plan/neon/./plates.html'],
    ['/world-plan/../plates.html'],
    ['/world-plan/neon/..'],
    ['/world-plan/%2e%2e/plates.html'],
    ['/world-plan/neon/%2e%2e/neon/plates.html'],
  ])('answers .. with 404: %s', (url) => refused(url));

  it.each([
    ['/world-plan/neon%2Fplates.html'],
    ['/world-plan%2Fneon/plates.html'],
    ['/world-plan/neon/..%2Fneon%2Freview%2Fworlds%2Fplates.html'],
    ['/world-plan/neon%2F..%2Forbit/plates.html'],
    ['/series-world-plan/orbit%2fshots.html'],
    ['/world-plan/neon/plate%73.html'],
    ['/world-plan/neon/plates.html%00'],
  ])('answers an encoded slash or any other escape with 404: %s', (url) => refused(url));

  it.each([
    ['/world-plan/nope/plates.html'],
    ['/series-world-plan/nope/plates.html'],
    // A series is no project, and a project no series.
    ['/world-plan/orbit/plates.html'],
    ['/series-world-plan/neon/plates.html'],
  ])('answers an unknown project or series with 404: %s', (url) => refused(url));

  it('answers 404 for a folder the board does not know as a project, though it holds a viewer', async () => {
    const root = await workspace();
    await put(join(root, 'projects', 'stray', 'review', 'worlds', 'plates.html'), VIEWER);

    await refused('/world-plan/stray/plates.html', root);
  });

  it('answers 404 while the viewer is not written', async () => {
    const root = await workspace();
    await rm(join(root, 'projects', 'neon', 'review', 'worlds', 'shots.html'));

    const response = await get(root, '/world-plan/neon/shots.html');

    expect(response.status).toBe(404);
  });
});
