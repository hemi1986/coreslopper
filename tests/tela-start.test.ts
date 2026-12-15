import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFile, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { acquireHolderLock } from '../packages/cli/src/file-lock.ts';
import { dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, TELA_MINIMUM_VERSION, TelaServerRecordSchema, telaServerPaths } from '../packages/core/src/index.ts';
import { startTela, TelaStartRefused, isTelaServeCommand, telaProcessEnvironment, type TelaStartDeps } from '../packages/cli/src/tela-server.ts';
import { loadEvents } from '../packages/cli/src/production-watch.ts';

const repo = join(import.meta.dirname, '..');

/** A Tela server as the start sees it: what answers at the URL once it was started (or from the beginning). */
interface FakeServer {
  /** The server answers from this point of the fake clock on; `Infinity` never. */
  readyAt: number;
  version: string;
}

/** A workspace in a temp folder with the catalog files, and the fakes of everything outside the process. */
function setup(root: string, options: { server?: FakeServer; installed?: string; gpuMb?: number; logLines?: string[]; neverReady?: boolean; dies?: boolean } = {}) {
  let clock = 0;
  let server: FakeServer | undefined = options.server;
  const spawned: { bin: string; args: string[]; env: Record<string, string | undefined>; logPath: string }[] = [];
  const stopped: number[] = [];
  const requests: string[] = [];
  const alive = new Set<number>();
  const versionEnvs: Record<string, string | undefined>[] = [];
  const gpuEnvs: Record<string, string | undefined>[] = [];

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
    runVersion: async (_bin, env) => {
      versionEnvs.push({ ...env });
      return `sfumato tela ${options.installed ?? TELA_MINIMUM_VERSION} (abi v5)`;
    },
    readGpuMemory: async (_bin, env) => {
      gpuEnvs.push({ ...env });
      return options.gpuMb ?? 16_302;
    },
    spawnServer: (launch) => {
      spawned.push(launch);
      if (!options.dies) alive.add(4242);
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
  return { deps, spawned, stopped, requests, alive, versionEnvs, gpuEnvs };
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
    // The start is a production event of the workspace (ST-202).
    expect(await loadEvents(root)).toEqual([expect.objectContaining({ project: '', kind: 'tela-started', detail: expect.stringMatching(/^12gb · ready after \d+ min$/) })]);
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

describe('tela start: what a review of ST-182 pinned down', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tela-review-'));
    await mkdir(join(root, 'config'), { recursive: true });
    for (const file of ['models.yaml', 'tela-models.yaml']) await copyFile(join(repo, 'config', file), join(root, 'config', file));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  const paths = () => telaServerPaths(root);
  const record = (pid: number, url = 'http://127.0.0.1:8765') => ({
    version: 1,
    pid,
    url,
    telaVersion: TELA_MINIMUM_VERSION,
    start: { checkpoint: 'c.safetensors', vramBudget: '12gb' },
    startedFor: 'user',
    startedAt: '2026-12-14T12:00:00.000Z',
  });
  const writeRecordFile = (value: unknown) => {
    mkdirSync(paths().dir, { recursive: true });
    writeFileSync(paths().record, JSON.stringify(value));
  };
  const attempt = (fakes: ReturnType<typeof setup>, env: NodeJS.ProcessEnv = {}, log: (line: string) => void = () => {}) =>
    startTela({ root, env, deps: fakes.deps, log }).catch((error: unknown) => error);

  it('gives no Tela process a key it was not meant to have: the version, the GPU read and the server share one filtered environment', async () => {
    const fakes = setup(root);
    const env = {
      PATH: '/usr/bin',
      FAL_KEY: 'fal-secret',
      NVIDIA_API_KEY: 'nvapi-secret',
      HF_TOKEN: 'hf-secret',
      HIGGSFIELD_API_KEY: 'higgs-secret',
      CUDA_API_KEY: 'cuda-secret',
      TELA_OTHER_TOKEN: 'tela-token',
      CUDA_VISIBLE_DEVICES: '0',
      H3_CODEC_FFMPEG: '/opt/ffmpeg',
      TELA_FFMPEG: '/usr/bin/ffmpeg',
      TELA_API_KEY: 'the-key',
      TELA_VRAM_BUDGET: 'auto',
    };
    await startTela({ root, env, deps: fakes.deps, log: () => {} });

    const everyone = [...fakes.versionEnvs, ...fakes.gpuEnvs, fakes.spawned[0]!.env];
    expect(everyone).toHaveLength(3);
    for (const seen of everyone) {
      for (const secret of ['FAL_KEY', 'NVIDIA_API_KEY', 'HF_TOKEN', 'HIGGSFIELD_API_KEY', 'CUDA_API_KEY', 'TELA_OTHER_TOKEN']) expect(seen[secret]).toBeUndefined();
      expect(Object.values(seen).join(' ')).not.toMatch(/fal-secret|nvapi-secret|hf-secret|higgs-secret|cuda-secret|tela-token/);
      expect(seen).toMatchObject({ PATH: '/usr/bin', CUDA_VISIBLE_DEVICES: '0', H3_CODEC_FFMPEG: '/opt/ffmpeg', TELA_FFMPEG: '/usr/bin/ffmpeg', TELA_API_KEY: 'the-key' });
    }
    // The budget is the server's alone, and it is the resolved size, not auto.
    expect(fakes.versionEnvs[0]!.TELA_VRAM_BUDGET).toBeUndefined();
    expect(fakes.spawned[0]!.env.TELA_VRAM_BUDGET).toBe('12gb');
  });

  it('keeps a name that looks like a secret out of the environment, the key Tela is given excepted', () => {
    const seen = telaProcessEnvironment(
      { PATH: '/bin', NVIDIA_API_KEY: 'x', CUDA_PASSWORD: 'x', TELA_FOO_SECRET: 'x', TELA_API_KEY: 'from-env', LC_ALL: 'C', NVIDIA_VISIBLE_DEVICES: 'all', LD_PRELOAD: '/evil.so', SSH_AUTH_SOCK: '/s' },
      { models: '/m', apiKey: 'from-settings' },
    );
    expect(seen).toEqual({ PATH: '/bin', LC_ALL: 'C', NVIDIA_VISIBLE_DEVICES: 'all', TELA_MODELS: '/m', TELA_API_KEY: 'from-settings' });
  });

  it.each([
    ['/home/me/.local/bin/tela serve --models /m --listen 127.0.0.1:8765 --vram-budget 12gb', true],
    ['tela serve', true],
    ['C:\\tools\\tela.exe serve --port 8765', true],
    ['tela status', false],
    ['/home/me/.local/bin/tela render --prompt serve', false],
    ['vim notes-on-tela serve.md', false],
    ['/usr/bin/python3 serve_tela.py', false],
    ['node server.js', false],
  ])('knows a Tela server by its command line: %s', (commandLine, isServer) => {
    expect(isTelaServeCommand(commandLine)).toBe(isServer);
  });

  it('refuses a start while another start holds the lock, and starts nothing', async () => {
    const fakes = setup(root);
    const release = await acquireHolderLock(paths().lock, { staleMs: 60_000, alive: () => true });
    const refusal = await attempt(fakes);
    await release!();
    expect(refusal).toBeInstanceOf(TelaStartRefused);
    expect(refusal).toMatchObject({ reason: 'managed' });
    expect((refusal as Error).message).toContain('Another tela start of this workspace is in progress');
    expect(fakes.spawned).toHaveLength(0);
    // The lock is released after a start, so the next one is not held up.
    expect(existsSync(paths().lock)).toBe(false);
    expect(await startTela({ root, env: {}, deps: setup(root).deps, log: () => {} })).toMatchObject({ state: 'started' });
    expect(existsSync(paths().lock)).toBe(false);
  });

  it('gives up without deleting the record of a server another start wrote meanwhile', async () => {
    const fakes = setup(root, { neverReady: true });
    const sleep = fakes.deps.sleep!;
    let wrote = false;
    fakes.deps.sleep = async (ms) => {
      if (!wrote) {
        wrote = true;
        writeRecordFile(record(9999));
      }
      return sleep(ms);
    };
    const refusal = await attempt(fakes, { TELA_START_TIMEOUT_MINUTES: '1' });
    expect(refusal).toMatchObject({ reason: 'timeout' });
    expect(fakes.stopped).toEqual([4242]);
    expect(JSON.parse(await readFile(paths().record, 'utf8')).pid).toBe(9999);
  });

  it('masks the API key in the log lines it shows and in the progress it prints', async () => {
    const fakes = setup(root, { neverReady: true, logLines: ['request ok', 'GET /health Authorization: Bearer the-secret-key', 'key the-secret-key echoed'] });
    const lines: string[] = [];
    const refusal = await attempt(fakes, { TELA_START_TIMEOUT_MINUTES: '1', TELA_API_KEY: 'the-secret-key' }, (line) => lines.push(line));
    const text = `${(refusal as Error).message}\n${lines.join('\n')}`;
    expect(text).not.toContain('the-secret-key');
    expect(text).toContain('Bearer ***');
    expect(text).toContain('key *** echoed');
    expect(lines.some((line) => line.startsWith('Tela is loading'))).toBe(true);
  });

  it.each([
    ['CUDA out of memory: tried to allocate 2 GiB', 'gpu-memory'],
    ['bind: Address already in use', 'port'],
    ['segmentation fault', 'exited'],
  ])('names why a server that stopped before it was ready ended: %s', async (line, reason) => {
    const fakes = setup(root, { dies: true, neverReady: true, logLines: ['loading', line] });
    const refusal = await attempt(fakes);
    expect(refusal).toBeInstanceOf(TelaStartRefused);
    expect(refusal).toMatchObject({ reason });
    expect((refusal as Error).message).toContain(line);
    expect(existsSync(paths().record)).toBe(false);
  });

  it('refuses while a recorded server still runs, and names server.json', async () => {
    const fakes = setup(root);
    fakes.alive.add(31337);
    fakes.deps.isTelaProcess = async () => true;
    writeRecordFile(record(31337));
    const refusal = await attempt(fakes);
    expect(refusal).toMatchObject({ reason: 'managed' });
    expect((refusal as Error).message).toMatch(/process 31337, \.cache\/tela\/server\.json\) does not answer at http:\/\/127\.0\.0\.1:8765 yet/);
    expect(fakes.spawned).toHaveLength(0);
    expect(JSON.parse(await readFile(paths().record, 'utf8')).pid).toBe(31337);
  });

  it('says that the recorded server has to be stopped first when TELA_URL moved', async () => {
    const fakes = setup(root);
    fakes.alive.add(31337);
    fakes.deps.isTelaProcess = async () => true;
    writeRecordFile(record(31337, 'http://127.0.0.1:9000'));
    const refusal = await attempt(fakes);
    expect(refusal).toMatchObject({ reason: 'managed' });
    expect((refusal as Error).message).toContain('already manages a Tela server at http://127.0.0.1:9000');
    expect((refusal as Error).message).toContain('server.json');
    expect((refusal as Error).message).toContain('Stop that server first');
  });

  it.each([
    ['its process is gone', async () => false, false],
    ['its number belongs to another program now', async () => false, true],
  ])('drops a record when %s, and starts', async (_name, isTela, alive) => {
    const fakes = setup(root);
    if (alive) fakes.alive.add(31337);
    fakes.deps.isTelaProcess = isTela;
    writeRecordFile(record(31337));
    const result = await startTela({ root, env: {}, deps: fakes.deps, log: () => {} });
    expect(result).toMatchObject({ state: 'started' });
    expect(JSON.parse(await readFile(paths().record, 'utf8')).pid).toBe(4242);
  });

  it('names TELA_API_KEY when the server answers 401', async () => {
    const fakes = setup(root);
    fakes.deps.fetchImpl = (async () => new Response('{"error":"unauthorized"}', { status: 401 })) as typeof fetch;
    const refusal = await attempt(fakes);
    expect(refusal).toBeInstanceOf(ConfigError);
    expect((refusal as Error).message).toContain('answered HTTP 401: check TELA_API_KEY');
    expect(fakes.spawned).toHaveLength(0);
  });

  it('asks whether a server that does not answer in time is busy, and does not call the port taken', async () => {
    const fakes = setup(root);
    fakes.deps.fetchImpl = (async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }) as typeof fetch;
    fakes.deps.portFree = async () => false;
    const refusal = await attempt(fakes);
    expect(refusal).toMatchObject({ reason: 'no-answer' });
    expect((refusal as Error).message).toContain('within 5 s – is the server busy?');
    expect((refusal as Error).message).not.toContain('taken by another program');
    expect(fakes.spawned).toHaveLength(0);
  });

  it('starts the server when a silent loopback port is free: a firewall that drops connections is no busy server', async () => {
    const fakes = setup(root);
    const answering = fakes.deps.fetchImpl!;
    fakes.deps.fetchImpl = (async (input: string | URL | Request) => {
      if (fakes.spawned.length === 0) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      return answering(input);
    }) as typeof fetch;
    fakes.deps.portFree = async () => true;
    const result = await startTela({ root, env: {}, deps: fakes.deps, log: () => {} });
    expect(result.state).toBe('started');
    expect(fakes.spawned).toHaveLength(1);
  });

  it('reports a remote TELA_URL that does not answer as the user\'s server, not as a taken port', async () => {
    const fakes = setup(root);
    fakes.deps.fetchImpl = (async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    }) as typeof fetch;
    const refusal = await attempt(fakes, { TELA_URL: 'http://192.168.1.5:8765' });
    expect(refusal).toBeInstanceOf(ConfigError);
    expect((refusal as Error).message).toContain('starts a server on this computer only');
    expect((refusal as Error).message).not.toContain('taken by another program');
  });

  it('starts no server on https, which tela serve cannot speak', async () => {
    const fakes = setup(root);
    const refusal = await attempt(fakes, { TELA_URL: 'https://127.0.0.1:8765' });
    expect(refusal).toBeInstanceOf(ConfigError);
    expect((refusal as Error).message).toContain('plain http');
    expect(fakes.spawned).toHaveLength(0);
  });
});
