import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { OpenverseSourceSchema, buildReleasePlan, openverseImageTodos, platformLimits, storyboardMediaPaths } from '../packages/core/src/index.ts';
import { OpenverseClient, OpenverseRateLimited } from '../packages/providers/src/openverse.ts';
import { openverseFetch, openverseSearch, usedOpenverseImages } from '../packages/cli/src/openverse.ts';
import { buildRelease, releaseCredits } from '../packages/cli/src/release.ts';
import { checkSoundLibrary, loadLibrarySound } from '../packages/cli/src/sound-library.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fakeDeps, fixture } from './helpers/release-fixture.ts';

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

/** A fake API: JSON by path, file bytes by URL, every request recorded. */
function fakeApi(routes: { json?: Record<string, unknown>; files?: Record<string, Buffer>; status?: number; headers?: Record<string, string> }) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    requests.push({ url, init });
    if (routes.status) return new Response('slow down', { status: routes.status, headers: routes.headers });
    const file = routes.files?.[url];
    if (file) return new Response(new Uint8Array(file), { status: 200 });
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
});
