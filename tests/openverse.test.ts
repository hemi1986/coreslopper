import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { OpenverseSourceSchema, UploadDataSchema, buildReleasePlan, openverseImageFailures, openverseImageTodos, platformLimits, storyboardMediaPaths, type ReleasePlan, type ReleasePlanInput } from '../packages/core/src/index.ts';
import { OPENVERSE_MAX_DOWNLOAD_BYTES, OpenverseClient, OpenverseRateLimited } from '../packages/providers/src/openverse.ts';
import type { PublishAdapter } from '../packages/providers/src/index.ts';
import { openverseFetch, openverseSearch, usedOpenverseImages } from '../packages/cli/src/openverse.ts';
import { buildRelease, releaseCredits } from '../packages/cli/src/release.ts';
import { releaseChecks } from '../packages/cli/src/release-qa.ts';
import { publishProject, type VideoProbe } from '../packages/cli/src/publish.ts';
import { checkSoundLibrary, loadLibrarySound } from '../packages/cli/src/sound-library.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fakeDeps, fixture, fixtureProbe, shortEpisodeUploadYaml, uploadYaml } from './helpers/release-fixture.ts';

// Openverse search and fetch against recorded API responses (ST-089); no test touches the network.

const fixtures = join(process.cwd(), 'tests', 'fixtures', 'openverse');
const search = JSON.parse(await readFile(join(fixtures, 'images-search.json'), 'utf8')) as { results: Record<string, unknown>[] };
const audio = JSON.parse(await readFile(join(fixtures, 'audio-detail.json'), 'utf8')) as Record<string, unknown>;
const [byImage, cc0Image, ncImage] = search.results;

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  await cleanupFixtures();
});

function hasFfmpeg(): boolean {
  try {
    resolveBinary('ffmpeg');
    resolveBinary('ffprobe');
    return true;
  } catch {
    return false;
  }
}

/** The content-type a file host sends for a URL's extension. */
function contentTypeOf(url: string): string {
  const extension = url.split('.').pop()!.toLowerCase();
  return { jpg: 'image/jpeg', png: 'image/png', wav: 'audio/wav' }[extension] ?? 'application/octet-stream';
}

/** A fake API: JSON by path, file bytes by URL, every request recorded. */
function fakeApi(routes: { json?: Record<string, unknown>; files?: Record<string, Buffer>; status?: number; headers?: Record<string, string> }) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    requests.push({ url, init });
    if (routes.status) return new Response('slow down', { status: routes.status, headers: routes.headers });
    const file = routes.files?.[url];
    if (file) return new Response(new Uint8Array(file), { status: 200, headers: { 'content-type': contentTypeOf(url) } });
    const path = new URL(url).pathname;
    const body = routes.json?.[path];
    if (body === undefined) return new Response(JSON.stringify({ detail: 'Not found.' }), { status: 404 });
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { requests, client: (env: Record<string, string | undefined> = {}) => new OpenverseClient({ fetchImpl, env }) };
}

async function project(): Promise<{ root: string; dir: string }> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-openverse-'));
  temporary.push(root);
  const dir = join(root, 'projects', 'neon');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'project.yaml'), 'slug: neon\n');
  return { root, dir };
}

describe('openverse search', () => {
  it('prints results with licence and attribution, and the request carries the licence filter', async () => {
    const api = fakeApi({ json: { '/v1/images/': search } });
    const lines = await openverseSearch('neon city', { type: 'image', aspect: 'wide', limit: '5' }, api.client());
    const url = new URL(api.requests[0]!.url);
    expect(url.pathname).toBe('/v1/images/');
    expect(url.searchParams.get('q')).toBe('neon city');
    expect(url.searchParams.get('license')).toBe('cc0,pdm,by,by-sa');
    expect(url.searchParams.get('aspect_ratio')).toBe('wide');
    expect(url.searchParams.get('page_size')).toBe('5');
    // The NC result is never printed, even when the API returns it.
    expect(lines.map((line) => line.id)).toEqual([byImage!.id, cc0Image!.id]);
    expect(lines[0]).toMatchObject({
      title: 'Neon City at Night',
      creator: 'Jane Example',
      licence: 'CC BY 2.0',
      landing_url: 'https://www.flickr.com/photos/example/1111111111',
      url: 'https://live.staticflickr.com/1111/1111111111_neon_b.jpg',
      width: 3840,
      height: 2160,
      attribution: byImage!.attribution,
    });
    expect(JSON.parse(JSON.stringify(lines[1]))).toMatchObject({ licence: 'CC0 1.0' });
  });

  it('reports a rate-limit answer with its wait time and does not retry', async () => {
    const api = fakeApi({ status: 429, headers: { 'retry-after': '42' } });
    const error = await openverseSearch('neon', { type: 'audio' }, api.client()).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OpenverseRateLimited);
    expect((error as Error).message).toContain('wait 42 s');
    expect(api.requests).toHaveLength(1);
  });

  it('takes a token with the client credentials and sends it', async () => {
    const api = fakeApi({ json: { '/v1/auth_tokens/token/': { access_token: 'tok-1', token_type: 'Bearer', expires_in: 43200 }, '/v1/audio/': { results: [audio] } } });
    const lines = await openverseSearch('whoosh', { type: 'audio' }, api.client({ OPENVERSE_CLIENT_ID: 'id', OPENVERSE_CLIENT_SECRET: 'secret' }));
    expect(lines[0]).toMatchObject({ id: audio.id, licence: 'CC BY 4.0', duration: 1 });
    expect(api.requests[0]!.init?.method).toBe('POST');
    expect(String(api.requests[0]!.init?.body)).toContain('grant_type=client_credentials');
    expect((api.requests[1]!.init?.headers as Record<string, string>).authorization).toBe('Bearer tok-1');
  });

  it('refuses an aspect for audio and a type outside image and audio', async () => {
    const api = fakeApi({});
    await expect(openverseSearch('x', { type: 'audio', aspect: 'wide' }, api.client())).rejects.toThrow('images only');
    await expect(openverseSearch('x', { type: 'video' }, api.client())).rejects.toThrow('image or audio');
    expect(api.requests).toHaveLength(0);
  });
});

describe('openverse fetch', () => {
  const imageBytes = Buffer.from('jpeg bytes');
  const imageApi = () =>
    fakeApi({
      json: { [`/v1/images/${byImage!.id}/`]: byImage, [`/v1/images/${ncImage!.id}/`]: ncImage },
      files: { [byImage!.url as string]: imageBytes },
    });

  it('writes the image and a sidecar that validates', async () => {
    const { root, dir } = await project();
    const api = imageApi();
    const now = new Date('2026-11-29T10:00:00Z');
    const fetched = await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root, now });
    const file = join(dir, 'assets', 'openverse', 'neon-sky.jpg');
    const sidecar = join(dir, 'assets', 'openverse', 'neon-sky.source.yaml');
    expect(fetched.type).toBe('image');
    expect(await readFile(file)).toEqual(imageBytes);
    const source = OpenverseSourceSchema.parse(parse(await readFile(sidecar, 'utf8')));
    expect(source).toMatchObject({
      source: 'openverse',
      id: byImage!.id,
      landing_url: byImage!.foreign_landing_url,
      creator: 'Jane Example',
      licence: 'CC BY 2.0',
      licence_url: 'https://creativecommons.org/licenses/by/2.0/',
      credit: byImage!.attribution,
      retrieved: '2026-11-29T10:00:00.000Z',
    });
    expect(await validateChangedFile(sidecar)).toBe('openverse source');
  });

  it('refuses an NC licence with the licence in the message, and a name that exists', async () => {
    const { root, dir } = await project();
    const api = imageApi();
    await expect(openverseFetch(dir, ncImage!.id as string, { type: 'image', as: 'sign' }, { client: api.client(), root })).rejects.toThrow('CC BY-NC 2.0');
    expect(existsSync(join(dir, 'assets', 'openverse', 'sign.jpg'))).toBe(false);
    await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root });
    const before = api.requests.length;
    await expect(openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root })).rejects.toThrow('taken');
    expect(api.requests.length).toBe(before);
  });

  it('refuses a broken sidecar in validate-file', async () => {
    const { dir } = await project();
    const sidecar = join(dir, 'assets', 'openverse', 'x.source.yaml');
    await mkdir(join(dir, 'assets', 'openverse'), { recursive: true });
    await writeFile(sidecar, stringify({ source: 'openverse', id: 'x', licence: 'CC BY 4.0' }));
    await expect(validateChangedFile(sidecar)).rejects.toThrow();
  });

  it.skipIf(!hasFfmpeg())('creates a library sound with licence, source and credit, and sound check is green', async () => {
    const { root, dir } = await project();
    const tone = join(root, 'tone.wav');
    execFileSync(resolveBinary('ffmpeg'), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=1', tone]);
    const api = fakeApi({ json: { [`/v1/audio/${audio.id}/`]: audio }, files: { [audio.url as string]: await readFile(tone) } });
    const fetched = await openverseFetch(dir, audio.id as string, { type: 'audio', as: 'whoosh-sting', useWhen: 'a fast reveal' }, { client: api.client(), root });
    expect(fetched.type).toBe('audio');
    const sound = await loadLibrarySound(root, 'whoosh-sting');
    expect(sound).toMatchObject({ title: 'Whoosh Sting', use_when: 'a fast reveal', licence: 'CC BY 4.0', source: audio.foreign_landing_url, credit: audio.attribution });
    expect((await checkSoundLibrary(root)).issues).toEqual([]);
  });

  it('refuses audio without --use-when before it downloads', async () => {
    const { root, dir } = await project();
    const api = fakeApi({ json: { [`/v1/audio/${audio.id}/`]: audio } });
    await expect(openverseFetch(dir, audio.id as string, { type: 'audio', as: 'whoosh' }, { client: api.client(), root })).rejects.toThrow('--use-when');
    expect(api.requests).toHaveLength(0);
  });
});

describe('openverse fetch hardening', () => {
  const imageUrl = byImage!.url as string;
  /** A file host that answers the image URL with the given response. */
  function host(respond: (url: string, init?: RequestInit) => Response) {
    const requests: string[] = [];
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      requests.push(url);
      if (url.includes('/v1/images/')) return new Response(JSON.stringify(byImage), { status: 200, headers: { 'content-type': 'application/json' } });
      return respond(url, init);
    };
    return { requests, client: new OpenverseClient({ fetchImpl, env: {} }) };
  }
  const fetchInto = async (client: OpenverseClient) => {
    const { root, dir } = await project();
    const error = (await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client, root }).catch((caught: unknown) => caught)) as Error;
    return { dir, error };
  };
  const nothingWritten = (dir: string) => {
    expect(existsSync(join(dir, 'assets', 'openverse', 'neon-sky.jpg'))).toBe(false);
    expect(existsSync(join(dir, 'assets', 'openverse', 'neon-sky.source.yaml'))).toBe(false);
  };

  it('refuses a body that is not of the fetch type, and writes nothing', async () => {
    const { client } = host(() => new Response('<html>blocked</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));
    const { dir, error } = await fetchInto(client);
    expect(error.message).toContain('is not an image: its content-type is "text/html"');
    nothingWritten(dir);
    await expect(new OpenverseClient({ fetchImpl: async () => new Response('x', { headers: { 'content-type': 'image/png' } }), env: {} }).download('https://x.test/a.wav', 'audio')).rejects.toThrow('is not audio');
  });

  it('refuses a file over the cap by its length, and aborts a body that streams past it', async () => {
    const declared = host(() => new Response('x', { status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': String(OPENVERSE_MAX_DOWNLOAD_BYTES + 1) } }));
    const first = await fetchInto(declared.client);
    expect(first.error.message).toContain('larger than 50 MB');
    nothingWritten(first.dir);
    let pulled = 0;
    const chunk = new Uint8Array(4 * 1024 * 1024);
    const endless = host(() => new Response(new ReadableStream({ pull(controller) { pulled += 1; controller.enqueue(chunk); } }), { status: 200, headers: { 'content-type': 'image/jpeg' } }));
    const second = await fetchInto(endless.client);
    expect(second.error.message).toContain('larger than 50 MB');
    expect(pulled * chunk.byteLength).toBeLessThan(OPENVERSE_MAX_DOWNLOAD_BYTES + 3 * chunk.byteLength);
    nothingWritten(second.dir);
  });

  it('downloads over https only and refuses a redirect to http', async () => {
    const plain = new OpenverseClient({ fetchImpl: async () => new Response('x', { headers: { 'content-type': 'image/jpeg' } }), env: {} });
    await expect(plain.download('http://example.test/a.jpg', 'image')).rejects.toThrow('https only');
    const redirected = host((url) => (url === imageUrl ? new Response(null, { status: 302, headers: { location: 'http://cdn.example.test/a.jpg' } }) : new Response('x', { headers: { 'content-type': 'image/jpeg' } })));
    const { dir, error } = await fetchInto(redirected.client);
    expect(error.message).toContain('https only, not http://cdn.example.test/a.jpg');
    expect(redirected.requests).not.toContain('http://cdn.example.test/a.jpg');
    nothingWritten(dir);
    const followed = host((url) => (url === imageUrl ? new Response(null, { status: 301, headers: { location: 'https://cdn.example.test/a.jpg' } }) : new Response('jpeg', { headers: { 'content-type': 'image/jpeg' } })));
    const ok = await fetchInto(followed.client);
    expect(ok.error).toMatchObject({ type: 'image' });
    expect(await readFile(join(ok.dir, 'assets', 'openverse', 'neon-sky.jpg'), 'utf8')).toBe('jpeg');
  });

  it('takes only JPEG, PNG and WebP', async () => {
    for (const filetype of ['gif', 'svg', 'tiff', 'avif']) {
      const fetchImpl = async (url: string) =>
        url.includes('/v1/images/')
          ? new Response(JSON.stringify({ ...byImage, filetype, url: `https://example.test/a.${filetype}` }), { status: 200, headers: { 'content-type': 'application/json' } })
          : new Response('x', { headers: { 'content-type': `image/${filetype}` } });
      const { root, dir } = await project();
      await expect(openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'x' }, { client: new OpenverseClient({ fetchImpl, env: {} }), root })).rejects.toThrow('(JPEG, PNG, WebP)');
    }
  });

  it('leaves neither file nor sidecar when the sidecar cannot be written', async () => {
    const { root, dir } = await project();
    const api = fakeApi({ json: { [`/v1/images/${byImage!.id}/`]: byImage }, files: { [imageUrl]: Buffer.from('jpeg') } });
    const writeText = async () => {
      throw new Error('disk full');
    };
    await expect(openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root, writeText })).rejects.toThrow('disk full');
    nothingWritten(dir);
    const { readdir } = await import('node:fs/promises');
    expect(await readdir(join(dir, 'assets', 'openverse'))).toEqual([]);
    // The name stays free for the next fetch.
    await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root });
    expect(existsSync(join(dir, 'assets', 'openverse', 'neon-sky.jpg'))).toBe(true);
  });

  it('strips < and > from the credit and keeps # and @', async () => {
    const { root, dir } = await project();
    const attribution = '"<b>Neon</b> #city" by @jane is licensed under CC BY 2.0.';
    const api = fakeApi({ json: { [`/v1/images/${byImage!.id}/`]: { ...byImage, attribution } }, files: { [imageUrl]: Buffer.from('jpeg') } });
    const fetched = await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root });
    expect(fetched.type === 'image' && fetched.source.credit).toBe('"bNeon/b #city" by @jane is licensed under CC BY 2.0.');
  });

  it('refuses an audio fetch whose library id is taken, before any request', async () => {
    const { root, dir } = await project();
    await mkdir(join(root, 'library', 'sounds', 'whoosh'), { recursive: true });
    const api = fakeApi({ json: { [`/v1/audio/${audio.id}/`]: audio } });
    await expect(openverseFetch(dir, audio.id as string, { type: 'audio', as: 'whoosh', useWhen: 'a reveal' }, { client: api.client(), root })).rejects.toThrow('the id "whoosh" is taken in the sound library');
    expect(api.requests).toHaveLength(0);
  });
});

describe('the hook validates an Openverse sidecar', () => {
  // The payload sits under workspace/ in the repository and at the root of a workspace.
  const payload = existsSync(join(process.cwd(), 'workspace', '.claude')) ? join(process.cwd(), 'workspace') : process.cwd();
  const hook = join(payload, '.claude', 'hooks', 'validate-artifacts.mjs');
  const runHook = (file: string) => spawnSync(process.execPath, [hook], { cwd: process.cwd(), input: JSON.stringify({ tool_input: { file_path: file } }), encoding: 'utf8', timeout: 60_000 });

  it('blocks a broken sidecar in assets/openverse/ and passes a valid one', async () => {
    const { dir } = await project();
    const folder = join(dir, 'assets', 'openverse');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'bad.source.yaml'), stringify({ source: 'openverse', id: 'x', licence: 'CC BY 4.0' }));
    await writeFile(join(folder, 'good.source.yaml'), stringify({ source: 'openverse', id: 'x', landing_url: 'https://example.test/x', licence: 'CC BY 4.0', retrieved: '2026-11-29T10:00:00.000Z' }));
    const bad = runHook(join(folder, 'bad.source.yaml'));
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('landing_url');
    expect(runHook(join(folder, 'good.source.yaml')).status).toBe(0);
  }, 120_000);

  it('leaves a .source.yaml outside assets/openverse/ alone', async () => {
    const { dir } = await project();
    await mkdir(join(dir, 'assets', 'footage'), { recursive: true });
    const other = join(dir, 'assets', 'footage', 'x.source.yaml');
    await writeFile(other, 'not: [valid');
    expect(runHook(other).status).toBe(0);
  });
});

describe('Openverse credits in the release', () => {
  /** Fetch the CC BY image into the release fixture and use it in shot-001's motion component; a second image is a look reference only. */
  async function releaseWithImage(options: { credit?: boolean } = {}): Promise<string> {
    const dir = await fixture();
    const api = fakeApi({
      json: { [`/v1/images/${byImage!.id}/`]: options.credit === false ? { ...byImage, attribution: null } : byImage, [`/v1/images/${cc0Image!.id}/`]: cc0Image },
      files: { [byImage!.url as string]: Buffer.from('jpeg'), [cc0Image!.url as string]: Buffer.from('png') },
    });
    await openverseFetch(dir, byImage!.id as string, { type: 'image', as: 'neon-sky' }, { client: api.client(), root: dir });
    await openverseFetch(dir, cc0Image!.id as string, { type: 'image', as: 'street-look' }, { client: api.client(), root: dir });
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Record<string, unknown>[] };
    storyboard.shots[0]!.motion = { ...((storyboard.shots[0]!.motion as object) ?? {}), props: { src: 'assets/openverse/neon-sky.jpg' } };
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    const style = parse(await readFile(join(dir, 'style.yaml'), 'utf8')) as Record<string, { references?: string[] } & Record<string, unknown>>;
    style.look = { ...(style.look ?? {}), references: ['assets/openverse/street-look.png'] };
    await writeFile(join(dir, 'style.yaml'), stringify(style));
    return dir;
  }

  it("puts a used CC BY image's attribution into the release credits; a look reference adds none", async () => {
    const dir = await releaseWithImage();
    const { loadProject } = await import('../packages/core/src/index.ts');
    const loaded = await loadProject(dir);
    expect(await releaseCredits(loaded, dir)).toEqual([byImage!.attribution]);
    const result = await buildRelease({ projectDir: dir, deps: fakeDeps() });
    const youtube = await readFile(join(dir, 'renders', 'release', 'texts', 'youtube.md'), 'utf8');
    expect(youtube).toContain(byImage!.attribution as string);
    expect(youtube).not.toContain(cc0Image!.attribution as string);
    expect(result.todos.filter((todo) => todo.startsWith('image '))).toEqual([]);
  });

  it('flags a used CC BY image without its credit as a TODO', async () => {
    const dir = await releaseWithImage({ credit: false });
    const { loadProject } = await import('../packages/core/src/index.ts');
    const images = await usedOpenverseImages(await loadProject(dir));
    expect(images).toEqual([{ path: 'assets/openverse/neon-sky.jpg', sidecar: 'assets/openverse/neon-sky.source.yaml', licence: 'CC BY 2.0' }]);
    expect(openverseImageTodos(images)).toEqual([
      'image assets/openverse/neon-sky.jpg: the licence "CC BY 2.0" asks for a credit that is missing (assets/openverse/neon-sky.source.yaml credit)',
    ]);
    const result = await buildRelease({ projectDir: dir, deps: fakeDeps() });
    expect(result.todos.some((todo) => todo.includes('neon-sky.jpg'))).toBe(true);
  });

  it("credits a library sound a music video's sound cue plays, and flags one without its credit", async () => {
    const dir = await fixture();
    const root = join(dir, '..', '..');
    const entry = (id: string, credit?: string) => ({ version: 1, id, title: id, use_when: 'a reveal', length: 1, loudness: -20, licence: 'CC BY 4.0', ...(credit ? { credit } : {}), hash: 'a'.repeat(64), added: '2026-11-29T10:00:00.000Z' });
    for (const [id, credit] of [['whoosh', '"Whoosh" by example is licensed under CC BY 4.0.'], ['ping', undefined]] as const) {
      await mkdir(join(root, 'library', 'sounds', id), { recursive: true });
      await writeFile(join(root, 'library', 'sounds', id, 'sound.yaml'), stringify(entry(id, credit)));
    }
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Record<string, unknown>[] };
    storyboard.shots[0]!.motion = { props: { chimes: [{ src: '../../library/sounds/whoosh/sound.wav', at: 0 }, { src: '../../library/sounds/ping/sound.wav', at: 1 }] } };
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    const { loadProject } = await import('../packages/core/src/index.ts');
    expect(await releaseCredits(await loadProject(dir), root)).toEqual(['"Whoosh" by example is licensed under CC BY 4.0.']);
    const result = await buildRelease({ projectDir: dir, root, deps: fakeDeps() });
    expect(await readFile(join(dir, 'renders', 'release', 'texts', 'youtube.md'), 'utf8')).toContain('"Whoosh" by example');
    expect(result.todos.some((todo) => todo.startsWith('sound ping:'))).toBe(true);
  });

  it('reads every place a storyboard uses media', () => {
    expect(
      storyboardMediaPaths({
        shots: [
          { asset: 'a.mp4', layers: [{ asset: 'b.png' }, {}], motion: { props: { src: 'c.jpg' } } },
          { asset: 'a.mp4', motion: { props: { src: 3 } } },
        ],
      }),
    ).toEqual(['a.mp4', 'b.png', 'c.jpg']);
  });

  it("carries the credits into a main video's YouTube description", () => {
    const plan = buildReleasePlan({
      kind: 'music-video',
      shape: 'music-video',
      language: 'en',
      slug: 's',
      title: 'T',
      limits: platformLimits(),
      chapters: [],
      credits: ['"X" by Y is licensed under CC BY 4.0.'],
      files: { thumbnails: [], shorts: [] },
      data: { language: 'en', main: { title: 'T', description: 'Body', hashtags: [], tags: [] }, shorts: [] } as never,
    });
    const description = plan.posts.find((post) => post.id === 'youtube')!.texts.description!.value;
    expect(description).toBe('Body\n\n"X" by Y is licensed under CC BY 4.0.');
  });

  it('flags a used file in assets/openverse/ without its sidecar as a TODO, in release and in qa', async () => {
    const dir = await releaseWithImage();
    await rm(join(dir, 'assets', 'openverse', 'neon-sky.source.yaml'));
    const { loadProject } = await import('../packages/core/src/index.ts');
    const images = await usedOpenverseImages(await loadProject(dir));
    expect(images).toEqual([{ path: 'assets/openverse/neon-sky.jpg', sidecar: 'assets/openverse/neon-sky.source.yaml', missing: true }]);
    const result = await buildRelease({ projectDir: dir, root: dir, deps: fakeDeps() });
    expect(result.todos).toContain('image assets/openverse/neon-sky.jpg: assets/openverse/neon-sky.source.yaml is missing, so its licence and credit are unknown (fetch the image again with openverse fetch)');
    const row = (await releaseChecks(dir, fixtureProbe(), { root: dir })).find((check) => check.name === 'Release images');
    expect(row?.result).toBe('TODO');
  });

  it('fails the release check for a sidecar licence the filter refuses', async () => {
    const dir = await releaseWithImage();
    const sidecar = join(dir, 'assets', 'openverse', 'neon-sky.source.yaml');
    await buildRelease({ projectDir: dir, root: dir, deps: fakeDeps() });
    for (const licence of ['CC BY-NC 2.0', 'CC BY-ND 4.0', 'unknown']) {
      const source = parse(await readFile(sidecar, 'utf8'));
      await writeFile(sidecar, stringify({ ...source, licence }));
      const row = (await releaseChecks(dir, fixtureProbe(), { root: dir })).find((check) => check.name === 'Release images');
      expect(row?.result, licence).toBe('FAIL');
      expect(row?.evidence, licence).toContain(`the licence "${licence}"`);
    }
    const result = await buildRelease({ projectDir: dir, root: dir, deps: fakeDeps() });
    expect(result.errors.some((error) => error.includes('outside the Openverse filter'))).toBe(true);
    expect(openverseImageFailures([{ path: 'a.jpg', sidecar: 'a.source.yaml', licence: 'CC BY-SA 4.0' }, { path: 'b.jpg', sidecar: 'b.source.yaml', licence: 'Public Domain Mark 1.0' }])).toEqual([]);
  });

  it("uses release's credit mapping in publish without a release folder, and uploads no refused licence", async () => {
    const dir = await releaseWithImage();
    const forbidden: Record<'youtube' | 'tiktok', PublishAdapter> = {
      youtube: { platform: 'youtube', mock: false, publish: () => Promise.reject(new Error('network call in a dry run')) },
      tiktok: { platform: 'tiktok', mock: false, publish: () => Promise.reject(new Error('network call in a dry run')) },
    };
    const probe = (path: string): VideoProbe => (path.includes('shorts') ? { width: 1080, height: 1920, duration: 40 } : { width: 1920, height: 1080, duration: 12 });
    const summary = await publishProject({ projectDir: dir, root: dir, dryRun: true, probe, adapters: forbidden, log: () => undefined });
    expect(summary.plan.warnings.join('\n')).toContain('no release plan yet');
    const descriptions = summary.plan.steps.filter((step) => step.platform === 'youtube').map((step) => step.item.description);
    expect(descriptions.length).toBeGreaterThan(1);
    for (const description of descriptions) expect(description).toContain(byImage!.attribution as string);
    const sidecar = join(dir, 'assets', 'openverse', 'neon-sky.source.yaml');
    await writeFile(sidecar, stringify({ ...parse(await readFile(sidecar, 'utf8')), licence: 'CC BY-NC 2.0' }));
    await expect(publishProject({ projectDir: dir, root: dir, dryRun: true, probe, adapters: forbidden, log: () => undefined })).rejects.toThrow('nothing was uploaded');
  });
});

describe('credits in every post that shows the video', () => {
  const CREDIT = '"X" by Y is licensed under CC BY 4.0.';
  const texts = (plan: ReleasePlan, id: string) => Object.fromEntries(Object.entries(plan.posts.find((post) => post.id === id)?.texts ?? {}).map(([key, text]) => [key, text.value]));
  const plan = (input: Partial<ReleasePlanInput>): ReleasePlan =>
    buildReleasePlan({ kind: 'music-video', shape: 'music-video', language: 'de', slug: 'neon', title: 'T', limits: platformLimits(), chapters: [], credits: [CREDIT], files: { thumbnails: [], shorts: [] }, ...input } as ReleasePlanInput);

  it("a music video's cut Shorts on YouTube, TikTok and Instagram", () => {
    const data = UploadDataSchema.parse(uploadYaml());
    const built = plan({ data, shortsSource: 'cut' });
    const short = texts(built, 'short:Z1-intro:youtube');
    expect(short.description).toBe(`Moment 1.\nGanzes Video: Link oben ☝️\n\n${CREDIT}\n\n#synthwave #shorts`);
    expect(texts(built, 'short:Z1-intro:tiktok').caption).toBe(`Teil 1 im Regen\n\nGanzes Video auf YouTube: @neonstatic\n\n${CREDIT}\n\n#synthwave`);
    expect(texts(built, 'short:Z1-intro:instagram').caption).toBe(`Reel 1: Neonregen.\n\n${CREDIT}\n\n#synthwave #neon`);
    // A Short without TikTok texts falls back to its title, with the credits all the same.
    const bare = UploadDataSchema.parse({ ...uploadYaml(), shorts: uploadYaml().shorts.map(({ tiktok: _tiktok, ...short }) => short) });
    expect(texts(plan({ data: bare, shortsSource: 'cut' }), 'short:Z1-intro:tiktok').caption).toBe(`Regen 1 🌧️ #synthwave\n\n${CREDIT}`);
  });

  it("an episode's cut Shorts", () => {
    const data = UploadDataSchema.parse(uploadYaml());
    const built = plan({ kind: 'episode', shape: 'episode', data, shortsSource: 'cut', durationSeconds: 600 });
    for (const id of ['short:Z2-chorus:youtube']) expect(texts(built, id).description).toContain(CREDIT);
    for (const id of ['short:Z2-chorus:tiktok', 'short:Z2-chorus:instagram']) expect(texts(built, id).caption).toContain(CREDIT);
  });

  it('the vertical version', () => {
    const yaml = uploadYaml();
    const data = UploadDataSchema.parse({ ...yaml, shorts: [{ ...yaml.shorts[0]!, name: 'neon', file: 'renders/shorts/neon-9x16.mp4' }] });
    const built = plan({ kind: 'episode', shape: 'episode', data, shortsSource: 'vertical-version', durationSeconds: 150, files: { thumbnails: [], shorts: [{ name: 'neon', video: 'shorts/neon-9x16.mp4' }] } });
    expect(texts(built, 'short:neon:youtube').description).toContain(`\n\n${CREDIT}\n\n`);
    expect(texts(built, 'short:neon:tiktok').caption).toContain(`\n\n${CREDIT}\n\n`);
    expect(texts(built, 'short:neon:instagram').caption).toContain(`\n\n${CREDIT}\n\n`);
  });

  it('the Instagram feed post', () => {
    const data = UploadDataSchema.parse(uploadYaml());
    expect(texts(plan({ data, durationSeconds: 12 }), 'instagram-post').caption).toBe(`Neon Rain, das ganze Video im Feed.\n\n${CREDIT}\n\n#synthwave`);
  });

  it("a short episode's YouTube description and its TikTok and Reel captions", () => {
    const data = UploadDataSchema.parse(shortEpisodeUploadYaml());
    const built = plan({ kind: 'episode', shape: 'short-episode', data, durationSeconds: 22 });
    expect(texts(built, 'youtube').description).toBe(`Eine Nachricht kurz vor Geschäftsschluss.\n\n${CREDIT}\n\n#nightdesk #shorts`);
    expect(texts(built, 'tiktok').caption).toBe(`Kurz vor Geschäftsschluss kommt noch eine Nachricht.\n\n${CREDIT}\n\n#nightdesk`);
    expect(texts(built, 'instagram').caption).toBe(`Folge 1: die letzte Nachricht des Tages.\n\n${CREDIT}\n\n#nightdesk`);
  });

  it('lays out several credits as paragraphs in the main description too', () => {
    const data = UploadDataSchema.parse(uploadYaml());
    const description = texts(plan({ data, credits: [CREDIT, 'second credit'] }), 'youtube').description!;
    expect(description).toContain(`Zwölf Sekunden Neonregen.\n\n${CREDIT}\n\nsecond credit\n\n#synthwave #neon`);
  });
});
