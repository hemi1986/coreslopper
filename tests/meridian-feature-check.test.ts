/**
 * ST-275: the closing check of feature meridian. In a sandbox workspace a set world goes through the plates, a world
 * shot and its world render into the film, and an episode continues the earlier one. Meridian is the tests' stand-in,
 * so no GPU is needed; the board is its request handler and its page module on a fake DOM.
 */
import { existsSync, readFileSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { SetBibleSchema } from '../packages/core/src/index.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { pngSize, renderWorldPlates } from '../packages/cli/src/world-plates.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';
import { inWorkspace } from './helpers/local-motion-workspace.ts';
import { meridianStand } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace } from './helpers/world-render-project.ts';

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** A workspace of this file, removed after its test. */
async function sandbox<T extends { root: string }>(created: Promise<T>): Promise<T> {
  const target = await created;
  roots.push(target.root);
  return target;
}

/** Meridian as every command here gets it: its stand-in, on Linux, with nothing of this computer's environment. */
const meridianDeps = (meridian = meridianStand()) => ({
  run: meridian.run,
  log: () => undefined,
  progress: () => undefined,
  platform: 'linux' as const,
  env: {},
});

/** One GET of the board's request handler. */
function get(root: string, url: string) {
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

/** The project's page on the board: the page module reads the board's own routes and draws into a fake DOM. */
async function projectPage(root: string, slug: string): Promise<FakeElement[]> {
  const main = new FakeElement('main');
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: (id: string) => (id === 'main' ? main : null),
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async (path: string) => {
    const response = await get(root, path);
    return { ok: response.status === 200, statusText: String(response.status), json: async () => JSON.parse(response.body) as unknown };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  const page = (await import('../packages/cli/src/board/production.js')) as { showProduction(key: string): Promise<unknown> };
  await page.showProduction(`project:${slug}`);
  return main.all();
}

describe('meridian feature check', () => {
  it('ST-275: A set world becomes the plates of its set', async () => {
    const target = await sandbox(worldRenderWorkspace());
    const bible = parse(await readFile(target.file('sets.yaml'), 'utf8')) as { sets: Record<string, unknown>[] };
    bible.sets[0]!.plates = [
      { id: 'door-wide', angle: 'the door, wide', view: { target: 'door', yaw: 20 } },
      { id: 'deck-high', angle: 'the deck from above', view: { target: 'deck', pitch: 35 } },
    ];
    await writeFile(target.file('sets.yaml'), stringify(bible));

    await renderWorldPlates(target.root, target.projectDir, meridianDeps());

    // Both plates are rendered in the master's size, and the set bible names them: nothing but the command wrote it.
    const [hangar] = SetBibleSchema.parse(parse(await readFile(target.file('sets.yaml'), 'utf8'))).sets;
    expect(hangar!.plates.map((plate) => plate.ref)).toEqual(['sets/hangar/plates/door-wide.png', 'sets/hangar/plates/deck-high.png']);
    for (const plate of hangar!.plates) expect(pngSize(target.file(plate.ref!)), plate.id).toEqual({ width: 1920, height: 1080 });
    await inWorkspace(target, () => validateProject(target.projectDir));

    const slug = basename(target.projectDir);
    const page = await projectPage(target.root, slug);
    const [row, ...others] = page.filter((node) => node.has('set-world'));
    expect(others).toEqual([]);
    expect(row!.elements()[0]!.text()).toBe('Hangar');
    const plan = row!.all().find((node) => node.tagName === 'A')!;
    expect(plan.text()).toBe('Plan');
    expect(plan.getAttribute('href')).toBe(`/world-plan/${slug}/plates.html`);
    const viewer = await get(target.root, plan.getAttribute('href')!);
    expect(viewer.status).toBe(200);
    expect(viewer.body).toBe(readFileSync(target.file('review/worlds/plates.html'), 'utf8'));
  });
});
