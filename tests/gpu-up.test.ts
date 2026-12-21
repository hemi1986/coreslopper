import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  GPU_RENT_IN_PROGRESS,
  VAST_COMFY_IMAGE,
  VAST_ONSTART_LIMIT,
  gpuUp,
  gpuUpLockPath,
  provisionedOnstart,
  rentalDiskGb,
  rentalWeights,
  bootLimitMinutes,
  bootMinutes,
  type GpuUpOptions,
} from '../packages/cli/src/gpu.ts';
import { H3_MAX_NODE_PACKS, H3_WEIGHT_FILES, h3MaxDownloads } from '../packages/providers/src/h3-max-files.ts';
import { isQuickTunnelUrl, portalHttpsFetch } from '../packages/providers/src/vast.ts';
import { SECOND_TUNNEL, TUNNEL, env, fakeVast, offer, tokenOf, workspace, type Fake } from './helpers/fake-vast.ts';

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

  it('searches only hosts with enough download bandwidth: 2000 Mbit/s, or VAST_MIN_DOWNLOAD_MBPS', async () => {
    const searched = (vast: Fake) =>
      (vast.requests.find((request) => request.url.endsWith('/bundles/'))!.body as Record<string, unknown>).inet_down;
    const vast = fakeVast({ offers: [offer(1.2)] });
    await up(vast);
    expect(searched(vast)).toEqual({ gte: 2000 });
    const faster = fakeVast({ offers: [offer(1.2)] });
    await up(faster, { env: { ...env, VAST_MIN_DOWNLOAD_MBPS: '5000' } });
    expect(searched(faster)).toEqual({ gte: 5000 });
  });

  it('tries the next offer under the cap when vast.ai says the chosen one is gone', async () => {
    const vast = fakeVast({ offers: [offer(1.1, 'RTX PRO 6000 S', 1001), offer(1.2, 'RTX PRO 6000 S', 1002)], goneOffers: ['1001'] });
    const rental = await up(vast);
    expect(vast.created.map((entry) => entry.offerId)).toEqual(['1002']);
    expect(rental.hourlyPrice).toBe(1.2);
  });

  it('ST-071: No offer under the price cap rents nothing', async () => {
    const vast = fakeVast({ offers: [offer(1.89), offer(2.4, 'RTX PRO 6000 S', 1002)] });

    await expect(up(vast, { env: { ...env, VAST_MAX_PRICE_PER_HOUR: '1.50' } })).rejects.toThrow(
      'No RTX PRO 6000 S under $1.50/h. Cheapest now: $1.89/h.',
    );
    expect(vast.created).toEqual([]);
  });

  it('names the price exactly when rounding would hide that it is over the cap', async () => {
    const vast = fakeVast({ offers: [offer(1.503)] });

    await expect(up(vast, { env: { ...env, VAST_MAX_PRICE_PER_HOUR: '1.50' } })).rejects.toThrow(
      'No RTX PRO 6000 S under $1.50/h. Cheapest now: $1.503/h.',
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

  it('ST-071: A rental not ready within its boot limit is shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const lines: string[] = [];

    await expect(up(vast, { log: (line) => lines.push(line) })).rejects.toThrow(
      'The GPU did not become ready within 30 min and was shut down; cost so far $0.60.',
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
    await expect(up(vast)).rejects.toThrow('The GPU did not become ready within 30 min');
    expect(vast.destroyed).toEqual(['4242']);
  });

  it('rents only a verified on-demand offer of a wanted GPU, cheapest first, from a comma list', async () => {
    const vast = fakeVast({
      offers: [
        offer(0.5, 'RTX 4090', 1),
        { ...offer(0.9, 'RTX PRO 6000 WS', 2), verification: 'unverified' },
        { ...offer(1.0, 'RTX PRO 6000 WS', 5), is_bid: true },
        { ...offer(1.05, 'RTX PRO 6000 WS', 6), is_bid: undefined },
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
    await expect(up(vast)).rejects.toThrow('The GPU did not become ready within 30 min');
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
      /^The GPU did not become ready within 30 min and was shut down; cost so far \$0\.60\. Shutting the rental down failed: .*destroy refused\. It may still be billing – check vast\.ai\.$/,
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

  it('never waits past the boot limit', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    await expect(up(vast, { pollMs: 7 * 60_000 })).rejects.toThrow('The GPU did not become ready within 30 min');
    expect(vast.sleeps.reduce((sum, ms) => sum + ms, 0)).toBe(30 * 60_000);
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


describe('gpu up – the MiniMax H3 Max graph on the rental (ADR 0077)', () => {
  const MINIMAX = 'https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main';

  /** The download lines of an on-start script, with the MiniMax repository written out. */
  const downloads = (onstart: string) => {
    const body = onstart.slice(onstart.indexOf('<<E\n') + 4, onstart.indexOf('\nE\n'));
    return body.split('\n').map((line) => line.replace('$M', MINIMAX.replace('https://huggingface.co/', '')));
  };

  it('runs the ComfyUI image the Max graph needs and downloads its node packs and int8 files before the entrypoint', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await up(vast);
    const body = vast.created[0]!.body;
    expect(body.image).toBe(VAST_COMFY_IMAGE);
    const onstart = String(body.onstart);
    expect(onstart.startsWith('#!/bin/bash\n')).toBe(true);
    expect(onstart.endsWith('\nentrypoint.sh')).toBe(true);
    expect(onstart).toContain('export PROVISIONING_GIT_REPOS="$G" PROVISIONING_DOWNLOADS="$D"');
    for (const pack of H3_MAX_NODE_PACKS) expect(onstart).toContain(pack);
    expect(downloads(onstart)).toEqual(h3MaxDownloads(['int8']).map((entry) => `${entry.folder} ${entry.path}`));
    // A folder made under ComfyUI/ before the provisioner ran kept ComfyUI out of the workspace.
    expect(onstart).not.toMatch(/mkdir/);
  });

  it.each([[['int8']], [['int8', 'pruned-bf16']], [['int8', 'bf16']], [['int8', 'pruned-bf16', 'bf16']]] as const)(
    'keeps the on-start script of %j under vast.ai\'s limit, each file once',
    (weights) => {
      const onstart = provisionedOnstart(weights);
      expect(onstart.length).toBeLessThan(VAST_ONSTART_LIMIT);
      const lines = downloads(onstart);
      expect(new Set(lines).size).toBe(lines.length);
      expect(lines).toHaveLength(h3MaxDownloads(weights).length);
    },
  );

  it('downloads the weights of --weights, else of VAST_H3_WEIGHTS, and int8 always', () => {
    expect(rentalWeights(undefined, {})).toEqual(['int8']);
    expect(rentalWeights(undefined, { VAST_H3_WEIGHTS: 'bf16, pruned-bf16' })).toEqual(['int8', 'bf16', 'pruned-bf16']);
    expect(rentalWeights(['pruned-bf16'], { VAST_H3_WEIGHTS: 'bf16' })).toEqual(['int8', 'pruned-bf16']);
    expect(() => rentalWeights(['fp8'], {})).toThrow('--weights must be one of int8, pruned-bf16, bf16, got "fp8".');
    expect(() => rentalWeights(undefined, { VAST_H3_WEIGHTS: 'fp8' })).toThrow(/VAST_H3_WEIGHTS must be one of/);
  });

  it('expects the boot to take as long as the downloads at the rate of the first rental, at least 15 minutes', () => {
    expect(bootMinutes(['int8'])).toBe(16);
    expect(bootMinutes(['int8', 'pruned-bf16', 'bf16'])).toBeGreaterThan(60);
  });

  it('waits a minute per 3 GB of downloads for the boot', () => {
    expect(bootLimitMinutes(['int8'])).toBe(30);
    expect(bootLimitMinutes(['int8', 'pruned-bf16'])).toBe(70);
    expect(bootLimitMinutes(['int8', 'pruned-bf16', 'bf16'])).toBe(132);
  });

  it('refuses to rent when VAST_DISK_GB cannot hold the files of the weights', async () => {
    const need = rentalDiskGb(['int8', 'bf16']);
    expect(need).toBeGreaterThan(rentalDiskGb(['int8']));
    const vast = fakeVast({ offers: [offer(1.2)] });
    await expect(up(vast, { weights: ['bf16'], env: { ...env, VAST_DISK_GB: String(need - 1) } })).rejects.toThrow(
      `The weights int8, bf16 need about ${need} GB of disk; VAST_DISK_GB is ${need - 1}. Set VAST_DISK_GB=${need} or more in .env.`,
    );
    expect(vast.created).toEqual([]);

    const roomy = fakeVast({ offers: [offer(1.2)] });
    await up(roomy, { weights: ['bf16'], env: { ...env, VAST_DISK_GB: String(need) } });
    expect(String(roomy.created[0]!.body.onstart)).toContain(H3_WEIGHT_FILES.bf16.fl2va.path.split('/').at(-1));
  });
});

describe('gpu up – Fun ControlNet provisioning (ST-225)', () => {
  it('adds the patch, SDPose and RT-DETR downloads to the on-start script before its entrypoint', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    await up(vast);
    const onstart = String(vast.created[0]!.body.onstart);
    for (const file of [
      'model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors',
      'Comfy-Org/SDPose/resolve/main/checkpoints/sdpose_wholebody_fp16.safetensors',
      'Comfy-Org/SDPose/resolve/main/diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors',
    ]) {
      expect(onstart).toContain(file);
    }
    expect(onstart.indexOf('sdpose_wholebody')).toBeLessThan(onstart.indexOf('entrypoint.sh'));
  });
});
