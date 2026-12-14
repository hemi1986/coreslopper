import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TELA_MINIMUM_VERSION, TelaServerRecordSchema } from '../packages/core/src/index.ts';
import { startTela, TelaStartRefused, type TelaStartDeps } from '../packages/cli/src/tela-server.ts';

const repo = join(import.meta.dirname, '..');

/** A Tela server as the start sees it: what answers at the URL once it was started (or from the beginning). */
interface FakeServer {
  /** The server answers from this point of the fake clock on; `Infinity` never. */
  readyAt: number;
  version: string;
}

/** A workspace in a temp folder with the catalog files, and the fakes of everything outside the process. */
function setup(root: string, options: { server?: FakeServer; installed?: string; gpuMb?: number; logLines?: string[]; neverReady?: boolean } = {}) {
  let clock = 0;
  let server: FakeServer | undefined = options.server;
  const spawned: { bin: string; args: string[]; env: Record<string, string | undefined>; logPath: string }[] = [];
  const stopped: number[] = [];
  const requests: string[] = [];
  const alive = new Set<number>();

  const fetchImpl = (async (input: string | URL | Request) => {
    const url = String(input);
    requests.push(url);
    if (!server) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    const ready = clock >= server.readyAt;
    if (url.endsWith('/readyz')) {
      return ready
        ? new Response(JSON.stringify({ ready: true, status: 'ready' }), { status: 200 })
        : new Response(JSON.stringify({ ready: false, status: 'loading' }), { status: 503 });
    }
    return new Response(JSON.stringify({ ok: true, ready, status: ready ? 'ready' : 'loading', version: server.version, jobs_in_progress: 0 }), { status: 200 });
  }) as typeof fetch;

  const deps: TelaStartDeps = {
    fetchImpl,
    findBinary: () => '/fake/bin/tela',
    runVersion: async () => `sfumato tela ${options.installed ?? TELA_MINIMUM_VERSION} (abi v5)`,
    readGpuMemory: async () => options.gpuMb ?? 16_302,
    spawnServer: (launch) => {
      spawned.push(launch);
      alive.add(4242);
      // The fake server loads for 60 s of the fake clock, unless the test says it never gets ready.
      server = { readyAt: options.neverReady ? Infinity : clock + 60_000, version: TELA_MINIMUM_VERSION };
      mkdirSync(dirname(launch.logPath), { recursive: true });
      writeFileSync(launch.logPath, `${(options.logLines ?? ['loading checkpoint']).join('\n')}\n`);
      return { pid: 4242 };
    },
    stopServer: async (pid) => {
      stopped.push(pid);
      alive.delete(pid);
    },
    isAlive: (pid) => alive.has(pid),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
    home: root,
  };
  return { deps, spawned, stopped, requests, alive };
}

describe('tela start', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tela-start-'));
    await mkdir(join(root, 'config'), { recursive: true });
    for (const file of ['models.yaml', 'tela-models.yaml']) await copyFile(join(repo, 'config', file), join(root, 'config', file));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("ST-182: The server starts with the workspace's settings and is recorded", async () => {
    const fakes = setup(root);
    const lines: string[] = [];
    const result = await startTela({
      root,
      env: { TELA_VRAM_BUDGET: 'auto', TELA_FFMPEG: '/usr/bin/ffmpeg', TELA_API_KEY: 'secret-key', FAL_KEY: 'must-not-leak' },
      deps: fakes.deps,
      log: (line) => lines.push(line),
    });

    // A Tela server answers the readiness check at the default URL.
    expect(result).toMatchObject({ state: 'started', url: 'http://127.0.0.1:8765', version: TELA_MINIMUM_VERSION });
    expect(fakes.requests).toContain('http://127.0.0.1:8765/readyz');

    // It was started on the loopback address with the GPU memory budget 12gb (16 GB card, three quarters).
    expect(fakes.spawned).toHaveLength(1);
    const { args, env } = fakes.spawned[0]!;
    expect(args).toContain('serve');
    expect(args[args.indexOf('--vram-budget') + 1]).toBe('12gb');
    expect(args[args.indexOf('--listen') + 1]).toBe('127.0.0.1:8765');
    expect(args[args.indexOf('--checkpoint') + 1]).toBe('minimax_h3_ref2va_pruned_int8_convrot.safetensors');
    expect(args[args.indexOf('--text-encoder') + 1]).toBe('qwen3vl_32b_minimax_h3_int4.safetensors');
    expect(args[args.indexOf('--lora') + 1]).toBe('pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch');
    expect(args.join(' ')).not.toContain('secret-key');
    // The server gets the API key and TELA_FFMPEG through its environment, and no other secret of the workspace.
    expect(env.TELA_API_KEY).toBe('secret-key');
    expect(env.TELA_FFMPEG).toBe('/usr/bin/ffmpeg');
    expect(env.FAL_KEY).toBeUndefined();

    // .cache/tela/server.json names its process, its URL and its start settings, but not the key.
    const text = await readFile(join(root, '.cache', 'tela', 'server.json'), 'utf8');
    expect(text).not.toContain('secret-key');
    expect(TelaServerRecordSchema.parse(JSON.parse(text))).toMatchObject({
      pid: 4242,
      url: 'http://127.0.0.1:8765',
      telaVersion: TELA_MINIMUM_VERSION,
      start: {
        checkpoint: 'minimax_h3_ref2va_pruned_int8_convrot.safetensors',
        textEncoder: 'qwen3vl_32b_minimax_h3_int4.safetensors',
        lora: 'pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch',
        vramBudget: '12gb',
      },
      startedFor: 'user',
    });
    // Progress is printed while the server loads.
    expect(lines.join('\n')).toMatch(/loading/i);
    expect(lines.at(-1)).toContain('Tela started at http://127.0.0.1:8765');
  });

  it('ST-182: A server that already runs is used and not started again', async () => {
    const fakes = setup(root, { server: { readyAt: 0, version: '0.5.22' } });
    const lines: string[] = [];
    const result = await startTela({ root, env: {}, deps: fakes.deps, log: (line) => lines.push(line) });

    expect(result).toMatchObject({ state: 'running', url: 'http://127.0.0.1:8765', version: '0.5.22' });
    expect(lines.join('\n')).toContain('Tela already runs at http://127.0.0.1:8765');
    expect(lines.join('\n')).toContain('0.5.22');
    // No second server process, and nothing is recorded for a server the workspace did not start.
    expect(fakes.spawned).toHaveLength(0);
    expect(existsSync(join(root, '.cache', 'tela', 'server.json'))).toBe(false);
  });

  it('ST-182: A Tela that is too old is refused with the update hint', async () => {
    const fakes = setup(root, { installed: '0.5.20' });
    const refusal = await startTela({ root, env: {}, deps: fakes.deps, log: () => {} }).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(TelaStartRefused);
    expect((refusal as TelaStartRefused).message).toBe(
      `Tela 0.5.20 is too old; coreslopper needs ${TELA_MINIMUM_VERSION} or later. Update Tela with its installer, then run tela start again.`,
    );
    expect(refusal).toMatchObject({ reason: 'version', installedVersion: '0.5.20', neededVersion: TELA_MINIMUM_VERSION });
    // No server process was started, so none is left running, and nothing is recorded.
    expect(fakes.spawned).toHaveLength(0);
    expect(fakes.alive.size).toBe(0);
    expect(existsSync(join(root, '.cache', 'tela', 'server.json'))).toBe(false);
  });

  it('ST-182: A server that is not ready in time is stopped and its log is shown', async () => {
    const log = Array.from({ length: 30 }, (_, index) => `log line ${index + 1}`);
    const fakes = setup(root, { logLines: log, neverReady: true });
    const refusal = await startTela({ root, env: { TELA_START_TIMEOUT_MINUTES: '1' }, deps: fakes.deps, log: () => {} }).catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(TelaStartRefused);
    const message = (refusal as TelaStartRefused).message;
    expect(message).toContain('Tela did not become ready within 1 min.');
    // The last 20 lines of the log: 11 to 30.
    expect(message).toContain('log line 30');
    expect(message).toContain('log line 11');
    expect(message).not.toMatch(/log line 10\b/);
    expect(refusal).toMatchObject({ reason: 'timeout' });
    // The server process it started is stopped, and its record is gone.
    expect(fakes.stopped).toEqual([4242]);
    expect(existsSync(join(root, '.cache', 'tela', 'server.json'))).toBe(false);
  });
});
