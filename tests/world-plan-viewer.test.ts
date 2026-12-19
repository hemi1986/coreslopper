// The board's plan viewer route (ST-270, HS-309): Meridian's plan viewers are the only served files that may run a
// script, in a sandbox without origin and without network. Every other served file keeps the policy of ADR 0030.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { parse, stringify } from 'yaml';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';
import { worldRenderWorkspace, type WorldRenderWorkspace } from './helpers/world-render-project.ts';
import { worldSeriesWorkspace } from './helpers/world-series-project.ts';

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
  it('serve a plan viewer of a project and of a canon with the policy without scripts', async () => {
    const root = await workspace();

    for (const url of [
      '/files/neon/review/worlds/plates.html',
      '/files/neon/review/worlds/shots.html',
      '/series-files/orbit/review/worlds/plates.html',
      '/series-files/orbit/review/worlds/shots.html',
    ]) {
      const response = await get(root, url);

      expect(response.status, url).toBe(200);
      expect(response.headers['content-security-policy'], url).toBe(WITHOUT_SCRIPTS);
      expect(response.headers['x-content-type-options'], url).toBe('nosniff');
    }
  });
});

describe('the plan viewer route', () => {
  it('serves both viewers of a project and of a canon with scripts in a sandbox without origin and network, the header to the character', async () => {
    const root = await workspace();

    for (const url of [
      '/world-plan/neon/plates.html',
      '/world-plan/neon/shots.html',
      '/series-world-plan/orbit/plates.html',
      '/series-world-plan/orbit/shots.html',
    ]) {
      const response = await get(root, url);

      expect(response.status, url).toBe(200);
      expect(response.headers['content-security-policy'], url).toBe(PLAN_POLICY);
      expect(response.headers['x-content-type-options'], url).toBe('nosniff');
      expect(response.headers['content-type'], url).toBe('text/html; charset=utf-8');
      expect(response.body, url).toBe(VIEWER);
    }
  });

  /** 404, and no script policy on the answer. */
  async function refused(url: string, root?: string): Promise<void> {
    const response = await get(root ?? (await workspace()), url);

    expect(response.status, url).toBe(404);
    expect(response.headers['content-security-policy'], url).toBeUndefined();
    expect(response.body, url).not.toContain('<script>');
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

  it('answers an encoded slash or any other percent escape with 404', async () => {
    const root = await workspace();

    for (const url of [
      '/world-plan/neon%2Fplates.html',
      '/world-plan%2Fneon/plates.html',
      '/world-plan/neon/..%2Fneon%2Freview%2Fworlds%2Fplates.html',
      '/world-plan/neon%2F..%2Forbit/plates.html',
      '/series-world-plan/orbit%2fshots.html',
      '/world-plan/neon/plate%73.html',
      '/world-plan/neon/plates.html%00',
    ]) {
      await refused(url, root);
    }
  });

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

// ---- the links: what the board's data names and what its page modules show ----

interface SheetModule {
  sheetBody(slug: string, sheet: unknown): FakeElement[];
}
interface ProductionModule {
  showProduction(key: string): Promise<unknown>;
}
let sheetView: SheetModule;
let productionView: ProductionModule;
let main: FakeElement;
/** The workspace the page's requests go to. */
let served = '';

beforeAll(async () => {
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: (id: string) => (id === 'main' ? main : null),
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async (path: string) => {
    const response = await get(served, path);
    return { ok: response.status === 200, statusText: String(response.status), json: async () => JSON.parse(response.body) as unknown };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  sheetView = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
  // @ts-expect-error the board's page modules are plain JS without type declarations
  productionView = (await import('../packages/cli/src/board/production.js')) as ProductionModule;
});
afterAll(() => vi.unstubAllGlobals());

const linksIn = (nodes: FakeElement[]) =>
  nodes
    .flatMap((node) => [node, ...node.all()])
    .filter((node) => node.tagName === 'A' && /world-plan\//.test(node.getAttribute('href') ?? ''));
const link = (node: FakeElement) => ({
  text: node.text(),
  href: node.getAttribute('href'),
  target: node.getAttribute('target'),
  rel: node.getAttribute('rel'),
});
const planLink = (href: string, text = 'Plan') => ({ text, href, target: '_blank', rel: 'noopener noreferrer' });

describe('the contact-sheet tab', () => {
  async function renderVideo(): Promise<WorldRenderWorkspace> {
    const target = await worldRenderWorkspace();
    temporary.push(target.root);
    return target;
  }
  async function sheetOf(target: WorldRenderWorkspace): Promise<FakeElement[]> {
    const response = await get(target.root, `/api/production/projects/${basename(target.projectDir)}/contact-sheet`);
    return sheetView.sheetBody(basename(target.projectDir), JSON.parse(response.body));
  }

  it('shows "3D world · Plan" above the cards, into a new tab, once the plan viewer of the shots is written', async () => {
    const target = await renderVideo();
    await put(target.file('review/worlds/shots.html'), VIEWER);

    const body = await sheetOf(target);

    const slug = basename(target.projectDir);
    expect(linksIn(body).map(link)).toEqual([planLink(`/world-plan/${slug}/shots.html`, '3D world · Plan')]);
    const holds = (match: (node: FakeElement) => boolean) => body.findIndex((part) => [part, ...part.all()].some(match));
    expect(holds((node) => node === linksIn(body)[0])).toBeLessThan(holds((node) => node.has('sheet-card')));
    expect((await get(target.root, linksIn(body)[0]!.getAttribute('href')!)).body).toBe(VIEWER);
  });

  it('shows no link without the shots\' viewer, also beside the plates\' one', async () => {
    const target = await renderVideo();
    await put(target.file('review/worlds/plates.html'), VIEWER);

    expect(linksIn(await sheetOf(target))).toEqual([]);
  });
});

describe('a project\'s and a series\' view', () => {
  async function show(root: string, key: string): Promise<FakeElement[]> {
    served = root;
    main = new FakeElement('main');
    await productionView.showProduction(key);
    return main.all();
  }
  /** Each listed set world: its name and its link. */
  const listed = (nodes: FakeElement[]) =>
    nodes.filter((node) => node.has('set-world')).map((row) => ({ name: row.elements()[0]!.text(), plan: linksIn([row]).map(link) }));

  async function video(): Promise<WorldRenderWorkspace> {
    const target = await worldRenderWorkspace();
    temporary.push(target.root);
    // A second set without a set world: it is no set world to list.
    const bible = parse(await readFile(target.file('sets.yaml'), 'utf8')) as { sets: Record<string, unknown>[] };
    bible.sets.push({ id: 'street', name: 'Street', description: 'A street.', prompt: 'Street.' });
    await writeFile(target.file('sets.yaml'), stringify(bible));
    return target;
  }

  it('lists the project\'s set worlds by set name with "Plan", into a new tab, once the plates\' viewer is written', async () => {
    const target = await video();
    await put(target.file('review/worlds/plates.html'), VIEWER);
    const slug = basename(target.projectDir);

    const view = await show(target.root, `project:${slug}`);

    expect(listed(view)).toEqual([{ name: 'Hangar', plan: [planLink(`/world-plan/${slug}/plates.html`)] }]);
    expect(view.filter((node) => node.tagName === 'H3').map((node) => node.text())).toContain('3D world');
  });

  it('lists none in a project without the plates\' viewer, also beside the shots\' one', async () => {
    const target = await video();
    await put(target.file('review/worlds/shots.html'), VIEWER);

    const view = await show(target.root, `project:${basename(target.projectDir)}`);

    expect(linksIn(view)).toEqual([]);
    expect(view.filter((node) => node.tagName === 'H3').map((node) => node.text())).not.toContain('3D world');
  });

  async function series() {
    const target = await worldSeriesWorkspace();
    temporary.push(target.root);
    return target;
  }

  it('lists the series\' set worlds with "Plan" once the canon holds the plates\' viewer', async () => {
    const target = await series();
    await put(target.canon('review/worlds/plates.html'), VIEWER);

    const view = await show(target.root, 'series:orbit');

    const plan = [planLink('/series-world-plan/orbit/plates.html')];
    expect(listed(view)).toEqual([{ name: 'hangar', plan }, { name: 'bridge', plan }]);
    expect((await get(target.root, plan[0]!.href)).body).toBe(VIEWER);
  });

  it('lists none in a series without the plates\' viewer', async () => {
    const target = await series();

    const view = await show(target.root, 'series:orbit');

    expect(linksIn(view)).toEqual([]);
    expect(listed(view)).toEqual([]);
  });

  it('lists none in an episode, whose plates\' viewer is the canon\'s: the series\' view links it', async () => {
    const target = await series();
    await target.episode(1, 'hangar');
    await put(target.canon('review/worlds/plates.html'), VIEWER);

    const view = await show(target.root, 'project:orbit-e01');

    expect(linksIn(view)).toEqual([]);
    expect(view.filter((node) => node.tagName === 'H2')).toHaveLength(1);
  });
});
