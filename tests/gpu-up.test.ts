import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gpuUp } from '../packages/cli/src/gpu.ts';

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
const PORTAL = 'http://203.0.113.7:40111';
const TUNNEL = 'https://quiet-words.trycloudflare.com';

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
}

interface Request {
  method: string;
  url: string;
  body?: unknown;
  authorization?: string;
}

/** A fake vast.ai REST API, instance portal and ComfyUI behind the portal's token check. */
function fakeVast(options: FakeOptions = {}) {
  let clock = Date.parse('2026-11-28T10:00:00Z');
  const requests: Request[] = [];
  const created: { offerId: string; body: Record<string, unknown> }[] = [];
  const destroyed: string[] = [];
  let rentedAt: number | undefined;
  let token: string | undefined;
  let tooFrequent = options.tooFrequent ?? 0;
  const instances = [...(options.instances ?? [])];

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
      if (method === 'POST' && path === '/bundles/') {
        if (tooFrequent > 0) {
          tooFrequent -= 1;
          return json({ msg: 'API requests too frequent' }, 429);
        }
        return json({ offers: options.offers ?? [] });
      }
      if (method === 'GET' && path === '/instances/') return json({ instances });
      const ask = /^\/asks\/(\w+)\/$/.exec(path);
      if (method === 'PUT' && ask) {
        if (options.createError) return json(options.createError.body, options.createError.status);
        created.push({ offerId: ask[1]!, body });
        rentedAt = clock;
        token = (body.env as Record<string, string>).WEB_PASSWORD;
        instances.push({ id: 4242, label: body.label, actual_status: 'loading' });
        return json({ success: true, new_contract: 4242 });
      }
      const instance = /^\/instances\/(\w+)\/$/.exec(path);
      if (method === 'GET' && instance) {
        const running = rentedAt !== undefined && clock - rentedAt > 120_000;
        return json({
          instances: {
            id: 4242,
            label: created[0]?.body.label,
            actual_status: running ? 'running' : 'loading',
            public_ipaddr: running ? '203.0.113.7' : undefined,
            ports: running
              ? { '1111/tcp': [{ HostIp: '0.0.0.0', HostPort: '40111' }], '8188/tcp': [{ HostIp: '0.0.0.0', HostPort: '40188' }] }
              : null,
          },
        });
      }
      if (method === 'DELETE' && instance) {
        destroyed.push(instance[1]!);
        return json({ success: true });
      }
      return json({ error: 'not found' }, 404);
    }

    if (input.startsWith(PORTAL)) {
      if (authorization !== `Bearer ${token}`) return new Response('unauthorized', { status: 401 });
      if (url.pathname === '/get-all-quick-tunnels') {
        return json([
          { targetUrl: 'http://localhost:1111', tunnelUrl: 'https://portal-words.trycloudflare.com' },
          { targetUrl: 'http://localhost:8188', tunnelUrl: TUNNEL },
        ]);
      }
      return new Response('not found', { status: 404 });
    }

    if (input.startsWith(TUNNEL)) {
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
    now: () => new Date(clock),
    sleep: async (ms: number) => {
      clock += ms;
    },
  };
}

function offer(price: number, gpu = 'RTX PRO 6000 S', id = 1001): Record<string, unknown> {
  return { id, gpu_name: gpu, num_gpus: 1, dph_total: price, verified: true, rentable: true, type: 'ondemand' };
}

const env = { VAST_API_KEY: 'key-123' };

describe('gpu up', () => {
  it('ST-071: A GPU under the price cap is rented and becomes ready', async () => {
    const root = await workspace();
    const vast = fakeVast({ offers: [offer(1.2)] });

    const rental = await gpuUp({ root, env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined });

    expect(vast.created).toHaveLength(1);
    expect(vast.created[0]!.offerId).toBe('1001');
    expect(vast.created[0]!.body.label).toBe('coreslopper:demo-workspace');
    expect(vast.created[0]!.body.template_hash_id).toBe('6c54167e40e8ceed220393d585126a1c');
    expect(rental.label).toBe('coreslopper:demo-workspace');
    expect(rental.hourlyPrice).toBe(1.2);
    expect(rental.gpu).toBe('RTX PRO 6000 S');
    expect(rental.serverUrl).toBe(TUNNEL);

    const token = (vast.created[0]!.body.env as Record<string, string>).WEB_PASSWORD;
    expect(token).toMatch(/^[A-Za-z0-9_-]{32,}$/);
    const probes = vast.requests.filter((request) => request.url === `${TUNNEL}/system_stats`);
    expect(probes.some((request) => request.authorization === `Bearer ${token}`)).toBe(true);
    expect(probes.at(-1)!.authorization).toBeUndefined();
    expect(vast.destroyed).toEqual([]);

    const second = fakeVast({ offers: [offer(1.2)] });
    await gpuUp({ root: await workspace(), env, fetchImpl: second.fetchImpl, now: second.now, sleep: second.sleep, log: () => undefined });
    expect((second.created[0]!.body.env as Record<string, string>).WEB_PASSWORD).not.toBe(token);
  });

  it('ST-071: No offer under the price cap rents nothing', async () => {
    const vast = fakeVast({ offers: [offer(1.89), offer(2.4, 'RTX PRO 6000 S', 1002)] });

    await expect(
      gpuUp({
        root: await workspace(),
        env: { ...env, VAST_MAX_PRICE_PER_HOUR: '1.50' },
        fetchImpl: vast.fetchImpl,
        now: vast.now,
        sleep: vast.sleep,
        log: () => undefined,
      }),
    ).rejects.toThrow('No RTX PRO 6000 S under $1.50/h. Cheapest now: $1.89/h.');
    expect(vast.created).toEqual([]);
  });

  it('ST-071: An active rental is not rented twice', async () => {
    const vast = fakeVast({
      offers: [offer(1.2)],
      instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running' }],
    });

    await expect(
      gpuUp({ root: await workspace(), env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined }),
    ).rejects.toThrow('a vast GPU is already active');
    expect(vast.created).toEqual([]);
  });

  it('ST-071: A rental not ready within 20 minutes is shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const lines: string[] = [];

    await expect(
      gpuUp({ root: await workspace(), env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: (line) => lines.push(line) }),
    ).rejects.toThrow('The GPU did not become ready within 20 min and was shut down; cost so far $0.40.');
    expect(vast.destroyed).toEqual(['4242']);
    expect(lines.at(-1)).toContain('boot timeout');
  });
});

describe('gpu up – configuration and vast.ai answers', () => {
  it('refuses without VAST_API_KEY before vast.ai is asked', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await expect(gpuUp({ root: await workspace(), env: {}, fetchImpl: vast.fetchImpl, log: () => undefined })).rejects.toThrow(
      'VAST_API_KEY is missing in .env.',
    );
    expect(vast.requests).toEqual([]);
  });

  it.each(['abc', '0', '-1'])('refuses VAST_DISK_GB=%s before vast.ai is asked', async (value) => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await expect(
      gpuUp({ root: await workspace(), env: { ...env, VAST_DISK_GB: value }, fetchImpl: vast.fetchImpl, log: () => undefined }),
    ).rejects.toThrow(`VAST_DISK_GB must be a positive number in .env (got "${value}").`);
    expect(vast.requests).toEqual([]);
  });

  it('waits out a 429 instead of failing the rental', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], tooFrequent: 3 });
    const rental = await gpuUp({ root: await workspace(), env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined });
    expect(rental.hourlyPrice).toBe(1.2);
    expect(vast.requests.filter((request) => request.url.endsWith('/bundles/'))).toHaveLength(4);
  });

  it('does not call a server ready that answers without the token, and shuts it down at the limit', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], unprotected: true });
    await expect(
      gpuUp({ root: await workspace(), env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined }),
    ).rejects.toThrow('The GPU did not become ready within 20 min');
    expect(vast.destroyed).toEqual(['4242']);
  });

  it('rents only a verified on-demand offer of a wanted GPU, cheapest first, from a comma list', async () => {
    const vast = fakeVast({
      offers: [
        { ...offer(0.5, 'RTX 4090', 1), verified: true },
        { ...offer(0.9, 'RTX PRO 6000 WS', 2), verified: false },
        offer(1.4, 'RTX PRO 6000 S', 3),
        offer(1.3, 'RTX PRO 6000 WS', 4),
      ],
    });
    const rental = await gpuUp({
      root: await workspace(),
      env: { ...env, VAST_GPU: 'RTX PRO 6000 S, RTX PRO 6000 WS' },
      fetchImpl: vast.fetchImpl,
      now: vast.now,
      sleep: vast.sleep,
      log: () => undefined,
    });
    expect(vast.created[0]!.offerId).toBe('4');
    expect(rental.gpu).toBe('RTX PRO 6000 WS');
    expect(rental.hourlyPrice).toBe(1.3);
    expect(vast.created[0]!.body.disk).toBe(150);
  });

  it('passes vast.ai\'s message for too little credit through with the way out', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], createError: { status: 400, body: { msg: 'Insufficient credit balance' } } });
    await expect(
      gpuUp({ root: await workspace(), env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined }),
    ).rejects.toThrow('Insufficient credit balance. Top up your vast.ai credit.');
  });
});
