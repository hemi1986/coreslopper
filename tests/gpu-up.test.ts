import { afterEach, describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GPU_RENT_IN_PROGRESS, gpuUp, gpuUpLockPath, type GpuUpOptions } from '../packages/cli/src/gpu.ts';
import { isQuickTunnelUrl, portalHttpsFetch } from '../packages/providers/src/vast.ts';

const temporary: string[] = [];

/** A temp workspace folder named demo-workspace. */
async function workspace(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'coreslopper-gpu-'));
  temporary.push(parent);
  const root = join(parent, 'demo-workspace');
  await mkdir(root);
  return root;
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const API = 'https://console.vast.ai/api/v0';
const PORTAL = 'https://203.0.113.7:40111';
const TUNNEL = 'https://quiet-words.trycloudflare.com';
const SECOND_TUNNEL = 'https://other-words.trycloudflare.com';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

interface FakeOptions {
  offers?: Record<string, unknown>[];
  instances?: Record<string, unknown>[];
  /** Milliseconds after the rent until ComfyUI answers with the token; Infinity = never. */
  readyAfterMs?: number;
  /** ComfyUI answers a request without the token, too. */
  unprotected?: boolean;
  /** Answers 429 to the first n requests of the offer search. */
  tooFrequent?: number;
  createError?: { status: number; body: unknown };
  /** The create reaches vast.ai and creates the rental, but the answer is lost or unclear. */
  createUncertain?: 'network' | '502' | 'no-contract';
  /** Every destroy fails with this status. */
  destroyFails?: number;
  /** The tunnel URL the portal names for ComfyUI. */
  tunnelUrl?: string;
  /** vast.ai's actual_status once the container would run. */
  runningStatus?: string;
  /** Called on every vast.ai API request, before it is answered. */
  onApi?: (method: string, path: string) => void;
  /** After the create, this many instance lists still leave the new rental out. */
  listHidesNewFor?: number;
  /** The first tunnel dies (network error); the portal then names a new one. */
  rotateTunnel?: boolean;
  /** Called on every sleep, with the fake clock's elapsed time since the rent. */
  onSleep?: (sinceRentMs: number) => void;
}

interface Request {
  method: string;
  url: string;
  body?: unknown;
  authorization?: string;
}

/** A fake vast.ai REST API, instance portal (HTTPS) and ComfyUI behind the portal's token check. */
function fakeVast(options: FakeOptions = {}) {
  let clock = Date.parse('2026-11-28T10:00:00Z');
  const requests: Request[] = [];
  const created: { offerId: string; body: Record<string, unknown> }[] = [];
  const destroyed: string[] = [];
  const sleeps: number[] = [];
  let rentedAt: number | undefined;
  let token: string | undefined;
  let tooFrequent = options.tooFrequent ?? 0;
  const instances = [...(options.instances ?? [])];
  const tunnel = options.tunnelUrl ?? TUNNEL;
  let portalAnswers = 0;
  let hideNew = 0;

  const fetchImpl = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const authorization = headers.get('authorization') ?? undefined;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ method, url: input, body, authorization });
    const url = new URL(input);

    if (input.startsWith(API)) {
      if (authorization !== 'Bearer key-123') return json({ error: 'unauthorized' }, 401);
      const path = url.pathname.replace('/api/v0', '');
      options.onApi?.(method, path);
      if (method === 'POST' && path === '/bundles/') {
        if (tooFrequent > 0) {
          tooFrequent -= 1;
          return json({ msg: 'API requests too frequent' }, 429);
        }
        return json({ offers: options.offers ?? [] });
      }
      if (method === 'GET' && path === '/instances/') {
        if (hideNew > 0) {
          hideNew -= 1;
          return json({ instances: instances.filter((entry) => entry.id !== 4242) });
        }
        return json({ instances });
      }
      const ask = /^\/asks\/(\w+)\/$/.exec(path);
      if (method === 'PUT' && ask) {
        if (options.createError) return json(options.createError.body, options.createError.status);
        created.push({ offerId: ask[1]!, body });
        rentedAt = clock;
        token = (body.env as Record<string, string>).WEB_PASSWORD;
        instances.push({ id: 4242, label: body.label, actual_status: 'loading' });
        hideNew = options.listHidesNewFor ?? 0;
        if (options.createUncertain === 'network') throw new TypeError('fetch failed');
        if (options.createUncertain === '502') return json({ error: 'bad gateway' }, 502);
        if (options.createUncertain === 'no-contract') return json({ success: true });
        return json({ success: true, new_contract: 4242 });
      }
      const instance = /^\/instances\/(\w+)\/$/.exec(path);
      if (method === 'GET' && instance) {
        const running = rentedAt !== undefined && clock - rentedAt > 120_000;
        return json({
          instances: {
            id: 4242,
            label: created[0]?.body.label,
            actual_status: running ? (options.runningStatus ?? 'running') : 'loading',
            public_ipaddr: running ? '203.0.113.7' : undefined,
            ports: running
              ? { '1111/tcp': [{ HostIp: '0.0.0.0', HostPort: '40111' }], '8188/tcp': [{ HostIp: '0.0.0.0', HostPort: '40188' }] }
              : null,
          },
        });
      }
      if (method === 'DELETE' && instance) {
        if (options.destroyFails) return json({ msg: 'destroy refused' }, options.destroyFails);
        destroyed.push(instance[1]!);
        return json({ success: true });
      }
      return json({ error: 'not found' }, 404);
    }

    if (input.startsWith(PORTAL)) {
      if (authorization !== `Bearer ${token}`) return new Response('unauthorized', { status: 401 });
      if (url.pathname === '/get-all-quick-tunnels') {
        portalAnswers += 1;
        const current = options.rotateTunnel && portalAnswers > 1 ? SECOND_TUNNEL : tunnel;
        return json([
          { targetUrl: 'http://localhost:1111', tunnelUrl: 'https://portal-words.trycloudflare.com' },
          { targetUrl: 'http://localhost:8188', tunnelUrl: current },
        ]);
      }
      return new Response('not found', { status: 404 });
    }

    if (options.rotateTunnel && input.startsWith(tunnel)) throw new TypeError('fetch failed');
    if (input.startsWith(tunnel) || (options.rotateTunnel && input.startsWith(SECOND_TUNNEL))) {
      if (authorization !== `Bearer ${token}` && !options.unprotected) return new Response('unauthorized', { status: 401 });
      const ready = rentedAt !== undefined && clock - rentedAt >= (options.readyAfterMs ?? 600_000);
      if (url.pathname === '/system_stats') return ready ? json({ system: {} }) : new Response('bad gateway', { status: 502 });
      return new Response('not found', { status: 404 });
    }
    throw new Error(`unexpected request ${method} ${input}`);
  };

  return {
    fetchImpl,
    requests,
    created,
    destroyed,
    sleeps,
    now: () => new Date(clock),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      clock += ms;
      options.onSleep?.(rentedAt === undefined ? 0 : clock - rentedAt);
    },
  };
}

type Fake = ReturnType<typeof fakeVast>;

/** gpu up against the fake, with the portal's HTTPS client faked as well. */
async function up(vast: Fake, overrides: Partial<GpuUpOptions> = {}) {
  return gpuUp({
    root: overrides.root ?? (await workspace()),
    env,
    fetchImpl: vast.fetchImpl,
    portalFetchImpl: vast.fetchImpl,
    now: vast.now,
    sleep: vast.sleep,
    log: () => undefined,
    signals: new EventEmitter() as never,
    ...overrides,
  });
}

function offer(price: number, gpu = 'RTX PRO 6000 S', id = 1001): Record<string, unknown> {
  return { id, gpu_name: gpu, num_gpus: 1, dph_total: price, verified: true, rentable: true, type: 'ondemand' };
}

const env = { VAST_API_KEY: 'key-123' };

function tokenOf(vast: Fake): string {
  return (vast.created[0]!.body.env as Record<string, string>).WEB_PASSWORD!;
}

describe('gpu up', () => {
  it('ST-071: A GPU under the price cap is rented and becomes ready', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });

    const rental = await up(vast);

    expect(vast.created).toHaveLength(1);
    expect(vast.created[0]!.offerId).toBe('1001');
    expect(vast.created[0]!.body.label).toBe('coreslopper:demo-workspace');
    expect(vast.created[0]!.body.template_hash_id).toBe('6c54167e40e8ceed220393d585126a1c');
    expect(rental.label).toBe('coreslopper:demo-workspace');
    expect(rental.hourlyPrice).toBe(1.2);
    expect(rental.gpu).toBe('RTX PRO 6000 S');
    expect(rental.serverUrl).toBe(TUNNEL);

    const token = tokenOf(vast);
    expect(token).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    const probes = vast.requests.filter((request) => request.url === `${TUNNEL}/system_stats`);
    expect(probes.some((request) => request.authorization === `Bearer ${token}`)).toBe(true);
    expect(probes.at(-1)!.authorization).toBeUndefined();
    expect(vast.destroyed).toEqual([]);

    const second = fakeVast({ offers: [offer(1.2)] });
    await up(second);
    expect(tokenOf(second)).not.toBe(token);
  });

  it('ST-071: No offer under the price cap rents nothing', async () => {
    const vast = fakeVast({ offers: [offer(1.89), offer(2.4, 'RTX PRO 6000 S', 1002)] });

    await expect(up(vast, { env: { ...env, VAST_MAX_PRICE_PER_HOUR: '1.50' } })).rejects.toThrow(
      'No RTX PRO 6000 S under $1.50/h. Cheapest now: $1.89/h.',
    );
    expect(vast.created).toEqual([]);
  });

  it('ST-071: An active rental is not rented twice', async () => {
    const vast = fakeVast({
      offers: [offer(1.2)],
      instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running' }],
    });

    await expect(up(vast)).rejects.toThrow('a vast GPU is already active');
    expect(vast.created).toEqual([]);
  });

  it('ST-071: A rental not ready within 20 minutes is shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const lines: string[] = [];

    await expect(up(vast, { log: (line) => lines.push(line) })).rejects.toThrow(
      'The GPU did not become ready within 20 min and was shut down; cost so far $0.40.',
    );
    expect(vast.destroyed).toEqual(['4242']);
    expect(lines.at(-1)).toContain('boot timeout');
  });
});

describe('gpu up – configuration and vast.ai answers', () => {
  it('refuses without VAST_API_KEY before vast.ai is asked', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await expect(up(vast, { env: {} })).rejects.toThrow('VAST_API_KEY is missing in .env.');
    expect(vast.requests).toEqual([]);
  });

  it.each(['abc', '0', '-1'])('refuses VAST_DISK_GB=%s before vast.ai is asked', async (value) => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await expect(up(vast, { env: { ...env, VAST_DISK_GB: value } })).rejects.toThrow(
      `VAST_DISK_GB must be a positive number in .env (got "${value}").`,
    );
    expect(vast.requests).toEqual([]);
  });

  it('waits out a 429 instead of failing the rental', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], tooFrequent: 3 });
    const rental = await up(vast);
    expect(rental.hourlyPrice).toBe(1.2);
    expect(vast.requests.filter((request) => request.url.endsWith('/bundles/'))).toHaveLength(4);
  });

  it('does not call a server ready that answers without the token, and shuts it down at the limit', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], unprotected: true });
    await expect(up(vast)).rejects.toThrow('The GPU did not become ready within 20 min');
    expect(vast.destroyed).toEqual(['4242']);
  });

  it('rents only a verified on-demand offer of a wanted GPU, cheapest first, from a comma list', async () => {
    const vast = fakeVast({
      offers: [
        { ...offer(0.5, 'RTX 4090', 1), verified: true },
        { ...offer(0.9, 'RTX PRO 6000 WS', 2), verified: false },
        { ...offer(1.0, 'RTX PRO 6000 WS', 5), type: undefined },
        offer(1.4, 'RTX PRO 6000 S', 3),
        offer(1.3, 'RTX PRO 6000 WS', 4),
      ],
    });
    const rental = await up(vast, { env: { ...env, VAST_GPU: 'RTX PRO 6000 S, RTX PRO 6000 WS' } });
    expect(vast.created[0]!.offerId).toBe('4');
    expect(rental.gpu).toBe('RTX PRO 6000 WS');
    expect(rental.hourlyPrice).toBe(1.3);
    expect(vast.created[0]!.body.disk).toBe(150);
  });

  it("passes vast.ai's message for too little credit through with the way out", async () => {
    const vast = fakeVast({ offers: [offer(1.2)], createError: { status: 400, body: { msg: 'Insufficient credit balance' } } });
    await expect(up(vast)).rejects.toThrow('Insufficient credit balance. Top up your vast.ai credit.');
  });
});

describe('gpu up – the access token', () => {
  it('never sends a request with the token to a plain-HTTP URL, and launches the portal with HTTPS', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await up(vast);
    const token = tokenOf(vast);
    const carrying = vast.requests.filter((request) => request.authorization === `Bearer ${token}`);
    expect(carrying.length).toBeGreaterThan(0);
    expect(carrying.filter((request) => !request.url.startsWith('https://'))).toEqual([]);
    expect((vast.created[0]!.body.env as Record<string, string>).ENABLE_HTTPS).toBe('true');
  });

  it('asks the portal only until the tunnel is known', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await up(vast);
    expect(vast.requests.filter((request) => request.url.endsWith('/get-all-quick-tunnels'))).toHaveLength(1);
  });

  it('rejects a forged tunnel host and sends it no token', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], tunnelUrl: 'https://quiet-words.trycloudflare.com.evil.example' });
    await expect(up(vast)).rejects.toThrow('The GPU did not become ready within 20 min');
    expect(vast.requests.filter((request) => request.url.includes('evil.example'))).toEqual([]);
    expect(vast.destroyed).toEqual(['4242']);
  });

  it.each([
    ['https://quiet-words.trycloudflare.com', true],
    ['http://quiet-words.trycloudflare.com', false],
    ['https://trycloudflare.com.evil.example', false],
    ['https://user:pw@quiet-words.trycloudflare.com', false],
    ['not a url', false],
  ])('accepts %s as a tunnel URL: %s', (url, accepted) => {
    expect(isQuickTunnelUrl(url)).toBe(accepted);
  });

  it('the portal client refuses a plain-HTTP URL before anything is sent', async () => {
    await expect(portalHttpsFetch('http://203.0.113.7:40111/get-all-quick-tunnels', { headers: { authorization: 'Bearer secret' } })).rejects.toThrow(
      'The instance portal is called over HTTPS only',
    );
  });
});

describe('gpu up – uncertain rent and failed shutdown', () => {
  it.each(['network', '502', 'no-contract'] as const)(
    'after an uncertain create (%s) it destroys what the label finds, sending the create once',
    async (kind) => {
      const vast = fakeVast({ offers: [offer(1.2)], createUncertain: kind });
      await expect(up(vast)).rejects.toThrow(/a rental may have been created and was shut down\.$/);
      expect(vast.requests.filter((request) => request.method === 'PUT')).toHaveLength(1);
      expect(vast.destroyed).toEqual(['4242']);
    },
  );

  it('after an uncertain create whose destroy fails, it says the rental may still be billing', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], createUncertain: '502', destroyFails: 400 });
    await expect(up(vast)).rejects.toThrow(
      /a rental may have been created\. Shutting the rental down failed: .*destroy refused\. It may still be billing – check vast\.ai\.$/,
    );
  });

  it('keeps the boot-timeout message and appends a failed shutdown', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY, destroyFails: 400 });
    await expect(up(vast)).rejects.toThrow(
      /^The GPU did not become ready within 20 min and was shut down; cost so far \$0\.40\. Shutting the rental down failed: .*destroy refused\. It may still be billing – check vast\.ai\.$/,
    );
  });
});

describe('gpu up – boot', () => {
  it.each(['exited', 'unknown', 'offline'])('shuts a rental down at once when vast.ai reports %s', async (status) => {
    const vast = fakeVast({ offers: [offer(1.2)], runningStatus: status });
    await expect(up(vast)).rejects.toThrow(`The GPU rental failed while booting (vast.ai status "${status}") and was shut down`);
    expect(vast.destroyed).toEqual(['4242']);
    expect(vast.sleeps.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(5 * 60_000);
  });

  it('never waits past the 20-minute boot limit', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    await expect(up(vast, { pollMs: 7 * 60_000 })).rejects.toThrow('The GPU did not become ready within 20 min');
    expect(vast.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(20 * 60_000);
  });

  it('shuts the rental down on SIGINT while booting', async () => {
    const signals = new EventEmitter();
    const vast = fakeVast({
      offers: [offer(1.2)],
      readyAfterMs: Number.POSITIVE_INFINITY,
      onSleep: (sinceRent) => {
        if (sinceRent >= 60_000) signals.emit('SIGINT');
      },
    });
    await expect(up(vast, { signals: signals as never })).rejects.toThrow('Interrupted while booting; the GPU rental was shut down');
    expect(vast.destroyed).toEqual(['4242']);
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });
});

describe('gpu up – one rent at a time', () => {
  it('refuses a second gpu up of the same workspace while the first runs', async () => {
    const root = await workspace();
    const first = fakeVast({ offers: [offer(1.2)] });
    const second = fakeVast({ offers: [offer(1.2)] });
    const results = await Promise.allSettled([up(first, { root }), up(second, { root })]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    const refused = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason.message).toBe(`${GPU_RENT_IN_PROGRESS} If no gpu up is running, delete ${gpuUpLockPath(root)}.`);
    expect(first.created.length + second.created.length).toBe(1);
    expect(existsSync(gpuUpLockPath(root))).toBe(false);
  });

  it('refuses while a live process holds the lock, and takes over a stale one', async () => {
    const root = await workspace();
    await mkdir(join(root, '.cache'), { recursive: true });
    await writeFile(gpuUpLockPath(root), String(process.ppid));
    await expect(up(fakeVast({ offers: [offer(1.2)] }), { root })).rejects.toThrow(GPU_RENT_IN_PROGRESS);

    await writeFile(gpuUpLockPath(root), '999999999');
    const rental = await up(fakeVast({ offers: [offer(1.2)] }), { root });
    expect(rental.hourlyPrice).toBe(1.2);
    expect(existsSync(gpuUpLockPath(root))).toBe(false);
  });
});

describe('gpu up – round 2', () => {
  it('waits for the create on Ctrl-C, shuts down what it made, and ignores a second Ctrl-C during the shutdown', async () => {
    const signals = new EventEmitter();
    const lines: string[] = [];
    const vast = fakeVast({
      offers: [offer(1.2)],
      onApi: (method) => {
        if (method === 'PUT') signals.emit('SIGINT');
        if (method === 'DELETE') signals.emit('SIGINT');
      },
    });
    await expect(up(vast, { signals: signals as never, log: (line) => lines.push(line) })).rejects.toThrow(
      'Interrupted while booting; the GPU rental was shut down',
    );
    expect(vast.created).toHaveLength(1);
    expect(vast.destroyed).toEqual(['4242']);
    expect(lines.some((line) => line.includes('is being shut down – wait for it to finish'))).toBe(true);
    expect(signals.listenerCount('SIGINT')).toBe(0);
  });

  it('two runs that find the same stale lock rent only once', async () => {
    const root = await workspace();
    await mkdir(join(root, '.cache'), { recursive: true });
    await writeFile(gpuUpLockPath(root), '999999999');
    const first = fakeVast({ offers: [offer(1.2)] });
    const second = fakeVast({ offers: [offer(1.2)] });
    const results = await Promise.allSettled([up(first, { root }), up(second, { root })]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(first.created.length + second.created.length).toBe(1);
    expect(existsSync(gpuUpLockPath(root))).toBe(false);
  });

  it('asks the label again after an uncertain rent before it says none was found', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], createUncertain: '502', listHidesNewFor: 2 });
    await expect(up(vast)).rejects.toThrow(/a rental may have been created and was shut down\.$/);
    expect(vast.destroyed).toEqual(['4242']);
    expect(vast.sleeps.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(30_000);
  });

  it('says none was found only after about 30 s of lookups', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], createUncertain: '502', listHidesNewFor: 10 });
    await expect(up(vast)).rejects.toThrow('but none labelled coreslopper:demo-workspace was found. Check vast.ai.');
    expect(vast.requests.filter((request) => request.method === 'GET' && request.url.includes('/instances/?'))).toHaveLength(5);
    expect(vast.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(30_000);
  });

  it('asks the portal for a new tunnel when the known one stops answering', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], rotateTunnel: true });
    const rental = await up(vast);
    expect(rental.serverUrl).toBe(SECOND_TUNNEL);
    expect(vast.requests.filter((request) => request.url.endsWith('/get-all-quick-tunnels'))).toHaveLength(2);
  });
});

