// A Tela server double for the tela provider's tests (ST-185 to ST-191), and the workspace around it: a project, a Tela
// model folder with the files of chosen model sets (sparse files at their listed sizes), and the batch options that
// point the tela provider at the fake.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { modelFileTarget, repoRoot, type TelaModelsConfig } from '@coreslopper/core';
import type { BatchRunOptions, BatchTarget } from '../../packages/cli/src/generate.ts';
import type { TelaStartDeps } from '../../packages/cli/src/tela-server.ts';

export const TELA_URL = 'http://127.0.0.1:8765';

export interface FakeTelaOptions {
  /** No server answers until something starts one (`startDeps().spawnServer`). */
  down?: boolean;
  /** The clip the server returns for a clip job; default a few bytes. */
  clip?: string;
  /** The clip it returns for an upscale job. */
  upscaled?: string;
  /** A PNG of this size is returned for a still. */
  image?: { width: number; height: number };
  /** The upscale over HTTP is refused with this message (a server started with a LoRA). */
  refuseUpscale?: string;
  /** The first clip jobs fail with these server messages, one per job (an out-of-memory failure, ST-197). */
  failJobs?: string[];
  /** Clip jobs never finish: they stay in progress until deleted. */
  hang?: boolean;
  /** A real image file every still and image edit answers with (for steps that decode the result). */
  stillFile?: string;
  /** The server answers but loads its models for this many readiness checks, and refuses generations until then. */
  loading?: number;
  /** The server reports a job of someone else in progress for this many health checks. */
  busy?: number;
  /** The free GPU memory (MB) the health answers report, one per answer, the last one for every later answer; default 15000. */
  vramFreeMb?: number[];
  /** The version the server reports; default 0.5.21. */
  version?: string;
  /** A clip request that carries one of these fields is refused as an unknown parameter (an extension or a dub, HS-288). */
  refuseFields?: string[];
}

/** A PNG header of a size: enough for `imageSize`. */
export function png(width: number, height: number): Buffer {
  const data = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(data, 0);
  data.writeUInt32BE(13, 8);
  data.write('IHDR', 12, 'ascii');
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

export function fakeTela(options: FakeTelaOptions = {}) {
  let up = !options.down;
  let loading = options.loading ?? 0;
  let busy = options.busy ?? 0;
  const freeMb = [...(options.vramFreeMb ?? [])];
  const calls: string[] = [];
  const videos: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [];
  const edits: Record<string, unknown>[] = [];
  const kinds = new Map<string, 'clip' | 'upscale'>();
  const failures = [...(options.failJobs ?? [])];
  const failing = new Map<string, string>();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    if (!up) return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }));
    calls.push(`${method} ${url.pathname}`);
    if (url.pathname === '/readyz' && loading > 0) {
      loading -= 1;
      return json({ ready: false }, 503);
    }
    if (loading > 0 && url.pathname.startsWith('/v1/')) return json({ error: { code: 'service_unavailable', message: 'server is still loading weights' } }, 503);
    if (url.pathname === '/health' && busy > 0) {
      busy -= 1;
      return json({ ok: true, ready: true, version: options.version ?? '0.5.21', jobs_in_progress: 1, jobs_queued: 0, vram_free_mb: 3_000, vram_total_mb: 16_302 });
    }
    if (url.pathname === '/health') {
      const free = freeMb.length > 1 ? freeMb.shift()! : (freeMb[0] ?? 15_000);
      return json({ ok: true, ready: loading === 0, version: options.version ?? '0.5.21', jobs_in_progress: 0, jobs_queued: 0, vram_free_mb: free, vram_total_mb: 16_302 });
    }
    if (url.pathname === '/readyz') return json({ ready: true });
    if (url.pathname === '/free') return json({ ok: true });
    if (url.pathname === '/v1/videos' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const unknown = (options.refuseFields ?? []).find((field) => field in body);
      if (unknown) return json({ error: { code: 'unknown_parameter', message: `unknown parameter "${unknown}"`, param: unknown, type: 'invalid_request_error' } }, 400);
      videos.push(body);
      const id = `vid_${videos.length}`;
      kinds.set(id, body.upscaler ? 'upscale' : 'clip');
      const failure = body.upscaler ? undefined : failures.shift();
      if (failure) failing.set(id, failure);
      return json({ id, status: 'queued' }, 202);
    }
    const job = /^\/v1\/videos\/([^/]+)(\/content)?$/.exec(url.pathname);
    if (job) {
      if (method === 'DELETE') return json({ deleted: true });
      if (job[2]) {
        const file = kinds.get(job[1]!) === 'upscale' ? options.upscaled : options.clip;
        return new Response(file ? readFileSync(file) : Buffer.from('mp4'), { status: 200 });
      }
      // Tela 0.5.21 accepts an upscale on a server started with a LoRA and fails the job (checked 2026-12-15).
      const failure = failing.get(job[1]!);
      if (failure) return json({ id: job[1], status: 'failed', progress: 0.2, error: { code: 'server_error', message: failure } });
      if (options.hang) return json({ id: job[1], status: 'in_progress', progress: 10 });
      if (kinds.get(job[1]!) === 'upscale' && options.refuseUpscale) {
        return json({ id: job[1], status: 'failed', progress: 1, error: { code: 'server_error', message: options.refuseUpscale } });
      }
      return json({ id: job[1], status: 'completed', progress: 100 });
    }
    if (url.pathname === '/v1/images/generations' || url.pathname === '/v1/images/edits') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      (url.pathname.endsWith('/edits') ? edits : images).push(body);
      if (options.stillFile) return json({ data: [{ b64_json: readFileSync(options.stillFile).toString('base64') }] });
      const [width, height] = String(body.size ?? '1024x1024').split('x').map(Number);
      const size = options.image ?? { width: width!, height: height! };
      return json({ data: [{ b64_json: png(size.width, size.height).toString('base64') }] });
    }
    return json({ error: { code: 'not_found', message: `no route ${url.pathname}` } }, 404);
  }) as typeof fetch;

  /** The processes behind a managed start: spawning the server brings the fake up. */
  const spawned: { args: string[]; env: Record<string, string | undefined> }[] = [];
  const startDeps = (): TelaStartDeps => ({
    findBinary: () => '/opt/tela/bin/tela',
    runVersion: async () => `sfumato tela ${options.version ?? '0.5.21'} (abi v5)`,
    readGpuMemory: async () => 16_302,
    spawnServer: (launch) => {
      spawned.push({ args: launch.args, env: launch.env });
      up = true;
      return { pid: 4242 };
    },
    stopServer: async () => {
      up = false;
    },
    isAlive: () => up,
    isTelaProcess: async () => true,
    sleep: async () => undefined,
  });
  return { fetchImpl, calls, videos, images, edits, spawned, startDeps, sent: () => calls.filter((call) => call.startsWith('POST /v1/')) };
}
export type FakeTela = ReturnType<typeof fakeTela>;

/** A Tela model folder holding every file of the named sets at its listed size (sparse), minus the `missing` file names. */
export function modelFolder(sets: string[], missing: string[] = []): string {
  const folder = mkdtempSync(join(tmpdir(), 'cs-tela-models-'));
  const config = parse(readFileSync(join(repoRoot(), 'config', 'tela-models.yaml'), 'utf8')) as TelaModelsConfig;
  for (const name of sets) {
    for (const file of config.sets[name]!.files) {
      const target = modelFileTarget(folder, file);
      if (missing.some((item) => target.endsWith(item))) continue;
      mkdirSync(join(target, '..'), { recursive: true });
      closeSync(openSync(target, 'w'));
      execFileSync('truncate', ['-s', String(file.size), target]);
    }
  }
  return folder;
}

/** A project whose groups pick the given models, e.g. `{ video: 'tela/minimax-h3' }`. */
export function telaProject(
  choice: Record<string, string>,
  options: { master?: { width: number; height: number }; providers?: Record<string, string> } = {},
): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-tela-project-'));
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  const master = options.master ?? { width: 1920, height: 1080 };
  const model_choice = Object.fromEntries(
    Object.entries(choice).map(([group, pick]) => {
      const [provider, model] = pick.split('/');
      return [group, { provider, model }];
    }),
  );
  return {
    label: 'project',
    config: {
      providers: { image: 'mock', video: 'mock', ...options.providers },
      models: {},
      formats: { master: { id: 'master', aspect: '16:9', ...master, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 1.25, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

/** A file in the project, written with the given content. */
export function projectFile(target: BatchTarget, path: string, content: Buffer | string): string {
  const full = join(target.paths.root, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return path;
}

/** The batch options that run tela items against the fake, with this model folder and environment. */
export function telaOptions(fake: FakeTela, models: string, env: Record<string, string> = {}, extra: Partial<NonNullable<BatchRunOptions['tela']>> = {}): BatchRunOptions {
  const root = mkdtempSync(join(tmpdir(), 'cs-tela-ws-'));
  return {
    log: false,
    gpuHandover: false,
    // The generation cache lives in the repository: every run of a test gets its own key.
    cacheKey: { test: randomUUID() },
    tela: {
      root,
      env: { HOME: root, TELA_URL, TELA_MODELS: models, TELA_VRAM_BUDGET: 'auto', ...env },
      fetchImpl: fake.fetchImpl,
      startDeps: fake.startDeps(),
      pollMs: 0,
      log: () => undefined,
      ...extra,
    },
  };
}

/** The manifest lines of a project. */
export function manifest(target: BatchTarget): Record<string, unknown>[] {
  try {
    return readFileSync(target.paths.manifest, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
}

/** A media file made with ffmpeg (lavfi sources), e.g. a clip with sound or a WAV of a given length. */
export function ffmpegFile(args: string[], name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'cs-tela-media-'));
  const out = join(dir, name);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args, out]);
  return out;
}
