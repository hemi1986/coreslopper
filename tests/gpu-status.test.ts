// RM-GpuStatus (ST-077): gpu status and the board's vast GPU routes, read from a mocked vast.ai.
import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gpuUp, gpuUpLockPath } from '../packages/cli/src/gpu.ts';
import { markVastRunning } from '../packages/cli/src/gpu-server.ts';
import { readGpuRentals } from '../packages/cli/src/gpu-rentals.ts';
import { recordGpuRented, recordGpuShutDown } from '../packages/cli/src/gpu-rentals.ts';
import { formatGpuStatus, gpuChipText, gpuStatus } from '../packages/cli/src/gpu-status.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { env, fakeVast, offer, workspace, type Fake } from './helpers/fake-vast.ts';

async function rent(vast: Fake, root: string) {
  return gpuUp({
    root,
    env,
    fetchImpl: vast.fetchImpl,
    portalFetchImpl: vast.fetchImpl,
    now: vast.now,
    sleep: vast.sleep,
    log: () => undefined,
    signals: new EventEmitter() as never,
  });
}

const status = (vast: Fake, root: string, overrides: Record<string, string | undefined> = env) =>
  gpuStatus({ root, env: overrides, fetchImpl: vast.fetchImpl, now: vast.now });

/** A project whose video provider is vast, with a queue of clip items in the given statuses. */
async function vastProject(root: string, statuses: string[] = []) {
  const dir = join(root, 'projects', 'vast-video');
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'project.yaml'), 'slug: vast-video\nproviders:\n  image: comfyui\n  video: vast\n');
  const items = statuses.map((itemStatus, order) => ({
    id: `c${order}`,
    kind: 'clip',
    item: { id: `c${order}`, role: 'video.i2v', prompt: 'a dancer turns' },
    out: `assets/clips/c${order}.mp4`,
    status: itemStatus,
    attempt: 1,
    order,
  }));
  await writeFile(join(dir, 'assets', 'queue.json'), JSON.stringify({ version: 1, items }));
}

describe('gpu status – the four states', () => {
  it('off: nothing is listed under the label', async () => {
    const vast = fakeVast({ instances: [{ id: 88, label: 'coreslopper:other-workspace', actual_status: 'running' }] });
    const root = await workspace();
    const value = await status(vast, root);
    expect(value).toMatchObject({ shown: true, state: 'off' });
    expect(gpuChipText(value)).toBe('vast GPU: off');
  });

  it('starting: the rental is listed and its record is not ready yet', async () => {
    const vast = fakeVast({ instances: [{ id: 4242, label: 'coreslopper:demo-workspace', actual_status: 'loading', dph_total: 1.23 }] });
    const root = await workspace();
    await recordGpuRented(root, { instance_id: '4242', label: 'coreslopper:demo-workspace', gpu: 'RTX PRO 6000 S', hourly_price: 1.23, rented_at: vast.now().toISOString() });
    expect(gpuChipText(await status(vast, root))).toBe('vast GPU: starting…');
  });

  it('ready: price, running time and cost so far, idle time left from the ready time', async () => {
    const vast = fakeVast({ offers: [offer(1.23)] });
    const root = await workspace();
    const rental = await rent(vast, root);
    vast.advance(42 * 60_000 - (vast.now().getTime() - Date.parse(rental.rentedAt)));
    const value = await status(vast, root);
    expect(value).toMatchObject({ state: 'ready', gpu: 'RTX PRO 6000 S', hourlyPrice: 1.23, runningSeconds: 42 * 60, instanceId: '4242' });
    expect(gpuChipText(value)).toBe('vast GPU: ready · $1.23/h · 0:42 · $0.86');
    // Ready 10 min after the rent, 32 min ago: 30 − 32 → nothing left of the idle limit.
    expect(value.idleLeftSeconds).toBe(0);
  });

  it('stopping: the record is closed while vast.ai still lists the rental', async () => {
    const vast = fakeVast({ instances: [{ id: 4242, label: 'coreslopper:demo-workspace', actual_status: 'running', dph_total: 1.2 }] });
    const root = await workspace();
    const record = { instance_id: '4242', label: 'coreslopper:demo-workspace', hourly_price: 1.2, rented_at: vast.now().toISOString() };
    await recordGpuRented(root, record);
    await recordGpuShutDown(root, record, 'user', vast.now());
    expect(gpuChipText(await status(vast, root))).toBe('vast GPU: stopping…');
  });

  it('a rental left behind without a record is shown from what vast.ai knows', async () => {
    const startedAt = Date.parse('2026-11-28T09:00:00Z');
    const vast = fakeVast({ instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running', gpu_name: 'RTX PRO 6000 S', dph_total: 1.2, start_date: startedAt / 1000 }] });
    const root = await workspace();
    expect(gpuChipText(await status(vast, root))).toBe('vast GPU: ready · $1.20/h · 1:00 · $1.20');
  });
});

describe('gpu status – key and projects', () => {
  it('without a key and without a vast project the chip is not shown', async () => {
    const vast = fakeVast();
    const root = await workspace();
    expect(await status(vast, root, {})).toMatchObject({ shown: false, state: 'off' });
    expect(vast.requests).toEqual([]);
  });

  it('without a key but with a vast project the panel names the missing key', async () => {
    const vast = fakeVast();
    const root = await workspace();
    await vastProject(root);
    expect(await status(vast, root, {})).toMatchObject({ shown: true, missingKey: 'VAST_API_KEY is missing in .env.' });
  });

  it('counts the vast items generating or pending', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    await vastProject(root, ['pending', 'generating', 'passed']);
    const value = await status(vast, root);
    expect(value.waiting).toBe(2);
    expect(value.idleLeftSeconds).toBeUndefined();
  });
});

describe('gpu status – busy markers and a rental left mid-boot', () => {
  it('counts a vast generation running outside a queue as waiting', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    const unmark = await markVastRunning(root);
    try {
      expect((await status(vast, root)).waiting).toBe(1);
    } finally {
      await unmark();
    }
    expect((await status(vast, root)).waiting).toBe(0);
  });

  it('a rental starting for longer than the boot limit without a gpu up is boot-overdue', async () => {
    const vast = fakeVast({ instances: [{ id: 4242, label: 'coreslopper:demo-workspace', actual_status: 'running', dph_total: 1.2 }] });
    const root = await workspace();
    await recordGpuRented(root, { instance_id: '4242', label: 'coreslopper:demo-workspace', hourly_price: 1.2, rented_at: vast.now().toISOString() });
    vast.advance(19 * 60_000);
    expect((await status(vast, root)).bootOverdue).toBeUndefined();
    vast.advance(2 * 60_000);
    // A live gpu up still waits for it: not left behind.
    await mkdir(join(root, '.cache'), { recursive: true });
    await writeFile(gpuUpLockPath(root), String(process.pid));
    expect((await status(vast, root)).bootOverdue).toBeUndefined();
    await writeFile(gpuUpLockPath(root), '999999999');
    const value = await status(vast, root);
    expect(value).toMatchObject({ state: 'starting', bootOverdue: true });
    expect(formatGpuStatus(value)).toContain('shut it down with gpu down');
  });

  it('a progress callback that throws changes nothing about the rent', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    const rental = await gpuUp({
      root,
      env,
      fetchImpl: vast.fetchImpl,
      portalFetchImpl: vast.fetchImpl,
      now: vast.now,
      sleep: vast.sleep,
      log: () => undefined,
      signals: new EventEmitter() as never,
      progress: () => {
        throw new Error('the browser went away');
      },
    });
    expect(rental.instanceId).toBe('4242');
    expect(vast.destroyed).toEqual([]);
    expect((await readGpuRentals(root))[0]).toMatchObject({ instance_id: '4242' });
    expect((await readGpuRentals(root))[0]!.ready_at).toBeDefined();
  });
});

describe('gpu status – the CLI output', () => {
  it('gpu status prints the same state, price, running time, cost so far and idle time left', async () => {
    const vast = fakeVast({ offers: [offer(1.23)] });
    const root = await workspace();
    const rental = await rent(vast, root);
    // Ready at 10 min; 20 min after the rent the idle limit has 20 min left.
    vast.advance(20 * 60_000 - (vast.now().getTime() - Date.parse(rental.rentedAt)));
    expect(formatGpuStatus(await status(vast, root))).toBe(
      ['vast GPU: ready', 'GPU: RTX PRO 6000 S (rental 4242)', 'Price: $1.23/h', 'Running: 0:20', 'Cost so far: $0.41', 'Idle time left: 20 min'].join('\n'),
    );
  });

  it('gpu status --json runs as a command and reads vast.ai by the label', async () => {
    const root = await workspace();
    await writeFile(join(root, 'coreslopper.workspace.json'), JSON.stringify({ version: 1, runtimeVersion: '0.0.0', created: '2026-11-28T00:00:00Z' }));
    const repo = process.cwd();
    const cli = spawnSync(
      join(repo, 'node_modules', '.bin', 'tsx'),
      ['--import', join(repo, 'tests', 'helpers', 'fake-vast-fetch.mjs'), join(repo, 'packages', 'cli', 'src', 'index.ts'), 'gpu', 'status', '--json'],
      { cwd: root, encoding: 'utf8', env: { ...process.env, VAST_API_KEY: 'key-123', FAKE_VAST_LABEL: 'coreslopper:demo-workspace' } },
    );
    expect(cli.stderr).toBe('');
    expect(cli.status).toBe(0);
    const output = JSON.parse(cli.stdout.trim()) as { state: string; instanceId: string; hourlyPrice: number; runningSeconds: number };
    expect(output).toMatchObject({ state: 'ready', instanceId: '77', hourlyPrice: 1.2 });
    expect(output.runningSeconds).toBeGreaterThanOrEqual(3600);
  });
});

/** A request to the board handler; the body is collected as text. */
async function call(handler: ReturnType<typeof boardHandler>, method: string, path: string) {
  const { Readable } = await import('node:stream');
  const req = Object.assign(Readable.from(method === 'GET' ? [] : [Buffer.from('{}')]), {
    method,
    url: path,
    headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', 'content-type': 'application/json' },
  });
  let statusCode = 0;
  let type = '';
  let text = '';
  await new Promise<void>((done) => {
    const res = {
      setHeader: () => undefined,
      writeHead: (code: number, headers: Record<string, string>) => {
        statusCode = code;
        type = headers['content-type'] ?? '';
      },
      write: (chunk: string) => {
        text += chunk;
        return true;
      },
      end: (chunk?: string) => {
        if (chunk) text += chunk;
        done();
      },
    };
    void handler(req as never, res as never);
  });
  return { status: statusCode, type, text };
}

describe('the board – vast GPU routes', () => {
  const board = (vast: Fake, root: string) =>
    boardHandler({ root, gpu: { env, fetchImpl: vast.fetchImpl, portalFetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, signals: new EventEmitter() as never } });

  it('GET /api/gpu answers the status with the chip text', async () => {
    const vast = fakeVast();
    const root = await workspace();
    const answer = await call(board(vast, root), 'GET', '/api/gpu');
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text)).toMatchObject({ shown: true, state: 'off', chip: 'vast GPU: off', waiting: 0 });
  });

  it('Rent GPU streams rented → booting → ready', async () => {
    const vast = fakeVast({ offers: [offer(1.23)] });
    const root = await workspace();
    const answer = await call(board(vast, root), 'POST', '/api/gpu/up');
    expect(answer.type).toMatch(/^application\/x-ndjson/);
    const lines = answer.text.trim().split('\n').map((line) => JSON.parse(line) as { step?: string; text?: string; error?: string });
    expect(lines.map((line) => line.step)).toEqual(['rented', 'booting', 'ready']);
    expect(lines[0]!.text).toBe('GPU rented: RTX PRO 6000 S at $1.23/h (rental 4242, coreslopper:demo-workspace).');
    expect(lines[1]!.text).not.toMatch(/Ctrl-C/);
  });

  it('Rent GPU streams a refusal with its G11 text', async () => {
    const vast = fakeVast({ offers: [offer(2.4)] });
    const root = await workspace();
    const answer = await call(board(vast, root), 'POST', '/api/gpu/up');
    expect(answer.text.trim().split('\n').map((line) => JSON.parse(line))).toEqual([
      { error: 'No RTX PRO 6000 S under $1.50/h. Cheapest now: $2.40/h. Raise VAST_MAX_PRICE_PER_HOUR or try later.' },
    ]);
    expect(vast.created).toEqual([]);
  });

  it('Shut down destroys the rental', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    const answer = await call(board(vast, root), 'POST', '/api/gpu/down');
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.text).shutDown).toHaveLength(1);
    expect(vast.destroyed).toEqual(['4242']);
  });

  it('without a key every route answers a 400 refusal naming the key', async () => {
    const vast = fakeVast();
    const root = await workspace();
    await vastProject(root);
    const handler = boardHandler({ root, gpu: { env: {}, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep } });
    for (const path of ['/api/gpu/up', '/api/gpu/down']) {
      const answer = await call(handler, 'POST', path);
      expect([path, answer.status, JSON.parse(answer.text)]).toEqual([path, 400, { error: 'VAST_API_KEY is missing in .env.' }]);
    }
    // The status itself is no refusal: the chip shows, and its panel names the key.
    const status = await call(handler, 'GET', '/api/gpu');
    expect(status.status).toBe(200);
    expect(JSON.parse(status.text)).toMatchObject({ shown: true, missingKey: 'VAST_API_KEY is missing in .env.' });
    expect(vast.requests).toEqual([]);
  });

  it('a rent already in progress is refused without the lock path', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await mkdir(join(root, '.cache'), { recursive: true });
    await writeFile(gpuUpLockPath(root), String(process.pid));
    const answer = await call(board(vast, root), 'POST', '/api/gpu/up');
    expect(answer.text.trim().split('\n').map((line) => JSON.parse(line))).toEqual([{ error: 'A GPU is already being rented in this workspace.' }]);
    expect(answer.text).not.toContain(root);
  });

  it('Shut down lists the rentals it shut down when another one fails', async () => {
    const vast = fakeVast({
      instances: [
        { id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running', dph_total: 1.2 },
        { id: 78, label: 'coreslopper:demo-workspace', actual_status: 'running', dph_total: 1.2 },
      ],
      onApi: (method, path) => {
        if (method === 'DELETE' && path === '/instances/78/') failNext = true;
      },
    });
    let failNext = false;
    const failing: typeof vast.fetchImpl = async (input, init) => {
      const answer = await vast.fetchImpl(input, init);
      if (failNext) {
        failNext = false;
        return new Response(JSON.stringify({ msg: 'destroy refused' }), { status: 400 });
      }
      return answer;
    };
    const root = await workspace();
    const handler = boardHandler({ root, gpu: { env, fetchImpl: failing, now: vast.now, sleep: vast.sleep } });
    const answer = await call(handler, 'POST', '/api/gpu/down');
    const body = JSON.parse(answer.text) as { shutDown: { instanceId: string }[]; error: string };
    expect(answer.status).toBe(200);
    expect(body.shutDown.map((entry) => entry.instanceId)).toEqual(['77']);
    expect(body.error).toMatch(/^rental 78: Shutting the rental down failed/);
  });

  it('a write from another page is refused', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    const { Readable } = await import('node:stream');
    const req = Object.assign(Readable.from([Buffer.from('{}')]), { method: 'POST', url: '/api/gpu/up', headers: { host: '127.0.0.1:4848', origin: 'https://evil.example', 'content-type': 'application/json' } });
    let code = 0;
    await new Promise<void>((done) => {
      void board(vast, root)(req as never, { writeHead: (status: number) => { code = status; }, end: () => done(), setHeader: () => undefined } as never);
    });
    expect(code).toBe(403);
    expect(vast.created).toEqual([]);
  });
});
