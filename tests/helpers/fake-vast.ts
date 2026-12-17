import { afterEach } from 'vitest';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A fake vast.ai REST API, instance portal and ComfyUI for the GPU rental tests (ST-071, ST-072). */

const temporary: string[] = [];

/** A temp workspace folder named demo-workspace, removed after each test. */
export async function workspace(): Promise<string> {
  const parent = await mkdtemp(join(tmpdir(), 'coreslopper-gpu-'));
  temporary.push(parent);
  const root = join(parent, 'demo-workspace');
  await mkdir(root);
  return root;
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

export const API = 'https://console.vast.ai/api/v0';
export const API_V1 = 'https://console.vast.ai/api/v1';
export const PORTAL = 'https://203.0.113.7:40111';
export const TUNNEL = 'https://quiet-words.trycloudflare.com';
export const SECOND_TUNNEL = 'https://other-words.trycloudflare.com';

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export interface FakeOptions {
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
  /** The statuses the first destroys answer, in order (e.g. [502, 404]); later ones succeed. */
  destroyStatuses?: number[];
  /** A destroyed instance stays in the instance list (vast.ai lists it late as gone). */
  keepListedAfterDestroy?: boolean;
  /** vast.ai answers 404 for the new instance, although nobody destroyed it. */
  instanceVanishes?: boolean;
  /** The rental's own hourly price (`dph_total` of the instance), when it differs from the offer's. */
  rentalPrice?: number;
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
  /** The on-start script vast.ai's template reports. */
  templateOnstart?: string;
  /** vast.ai lists no template with the on-start script. */
  templateMissing?: boolean;
}

export interface Request {
  method: string;
  url: string;
  body?: unknown;
  authorization?: string;
}

/** A fake vast.ai REST API, instance portal (HTTPS) and ComfyUI behind the portal's token check. */
export function fakeVast(options: FakeOptions = {}) {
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
  const destroyStatuses = [...(options.destroyStatuses ?? [])];

  const fetchImpl = async (input: string, init: RequestInit = {}): Promise<Response> => {
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const authorization = headers.get('authorization') ?? undefined;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ method, url: input, body, authorization });
    const url = new URL(input);

    if (input.startsWith(API) || input.startsWith(API_V1)) {
      if (authorization !== 'Bearer key-123') return json({ error: 'unauthorized' }, 401);
      const v1 = url.pathname.startsWith('/api/v1/');
      const path = url.pathname.replace(/^\/api\/v[01]/, '');
      // As live: the list moved to v1, everything else of the client is still on v0.
      if (v1 !== (method === 'GET' && path === '/instances/')) {
        return json({ success: false, error: 'deprecated_endpoint', msg: `${url.pathname} is deprecated.` }, 410);
      }
      options.onApi?.(method, path);
      if (method === 'GET' && path === '/template/') {
        if (options.templateMissing) return json({ templates: [] });
        const filter = JSON.parse(url.searchParams.get('select_filters') ?? '{}') as { hash_id?: { eq?: string } };
        const hash = filter.hash_id?.eq ?? '6c54167e40e8ceed220393d585126a1c';
        return json({
          templates: [
            {
              id: 801666,
              hash_id: hash,
              onstart:
                options.templateOnstart ??
                "export PROVISIONING_COMFYUI_WORKFLOWS='video_minimax_h3_i2v.json video_minimax_h3_r2v.json video_minimax_h3_t2v.json'; /opt/instance-tools/bin/entrypoint.sh\n",
            },
          ],
        });
      }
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
        instances.push({ id: 4242, label: body.label, actual_status: 'loading', ...(options.rentalPrice ? { dph_total: options.rentalPrice } : {}) });
        hideNew = options.listHidesNewFor ?? 0;
        if (options.createUncertain === 'network') throw new TypeError('fetch failed');
        if (options.createUncertain === '502') return json({ error: 'bad gateway' }, 502);
        if (options.createUncertain === 'no-contract') return json({ success: true });
        return json({ success: true, new_contract: 4242 });
      }
      const instance = /^\/instances\/(\w+)\/$/.exec(path);
      if (method === 'GET' && instance) {
        if (destroyed.includes(instance[1]!) || options.instanceVanishes) return json({ error: 'no_such_instance' }, 404);
        const running = rentedAt !== undefined && clock - rentedAt > 120_000;
        return json({
          instances: {
            id: 4242,
            label: created[0]?.body.label,
            actual_status: running ? (options.runningStatus ?? 'running') : 'loading',
            ...(options.rentalPrice ? { dph_total: options.rentalPrice } : {}),
            public_ipaddr: running ? '203.0.113.7' : undefined,
            ports: running
              ? { '1111/tcp': [{ HostIp: '0.0.0.0', HostPort: '40111' }], '8188/tcp': [{ HostIp: '0.0.0.0', HostPort: '40188' }] }
              : null,
          },
        });
      }
      if (method === 'DELETE' && instance) {
        if (options.destroyFails) return json({ msg: 'destroy refused' }, options.destroyFails);
        const answer = destroyStatuses.shift();
        if (answer !== undefined) return json({ msg: answer === 404 ? 'no_such_instance' : 'destroy failed' }, answer);
        destroyed.push(instance[1]!);
        const index = instances.findIndex((entry) => String(entry.id) === instance[1]);
        if (index >= 0 && !options.keepListedAfterDestroy) instances.splice(index, 1);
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
      // As live: while ComfyUI boots, the portal's proxy answers 200 with a "Loading..." HTML page (F18).
      if (url.pathname === '/system_stats') return ready ? json({ system: {} }) : new Response('<!DOCTYPE html><title>Loading...</title>', { status: 200, headers: { 'content-type': 'text/html' } });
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
    /** Move the fake clock on, as time passing outside a command. */
    advance: (ms: number) => {
      clock += ms;
    },
    sleep: async (ms: number) => {
      sleeps.push(ms);
      clock += ms;
      options.onSleep?.(rentedAt === undefined ? 0 : clock - rentedAt);
    },
  };
}

export type Fake = ReturnType<typeof fakeVast>;

export function offer(price: number, gpu = 'RTX PRO 6000 S', id = 1001): Record<string, unknown> {
  // The shape vast.ai's offer search answers with (observed 2026-11-29): no `verified` or `type` field.
  return { id, gpu_name: gpu, num_gpus: 1, dph_total: price, verification: 'verified', is_bid: false, rentable: true };
}

export const env = { VAST_API_KEY: 'key-123' };

export function tokenOf(vast: Fake): string {
  return (vast.created[0]!.body.env as Record<string, string>).WEB_PASSWORD!;
}
