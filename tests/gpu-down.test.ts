import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { gpuDown, gpuUp, type GpuDownOptions } from '../packages/cli/src/gpu.ts';
import { gpuRentalsPath, readGpuRentals } from '../packages/cli/src/gpu-rentals.ts';
import { env, fakeVast, offer, workspace, type Fake } from './helpers/fake-vast.ts';

/** gpu up against the fake until the rental is ready. */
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

async function down(vast: Fake, root: string, overrides: Partial<GpuDownOptions> = {}) {
  return gpuDown({ root, env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined, ...overrides });
}

describe('gpu down', () => {
  it('ST-072: Shutting down destroys the rental and records its cost', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    const rental = await rent(vast, root);
    vast.advance(90 * 60_000 - (vast.now().getTime() - Date.parse(rental.rentedAt)));

    const result = await down(vast, root);

    expect(vast.destroyed).toEqual(['4242']);
    expect(result.shutDown).toHaveLength(1);
    expect(result.shutDown[0]!.reason).toBe('user');
    const records = await readGpuRentals(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ instance_id: '4242', label: 'coreslopper:demo-workspace', hourly_price: 1.2, shutdown_reason: 'user', running_seconds: 5400 });
    expect(records[0]!.cost_usd).toBeCloseTo(1.8, 10);
  });
});

describe('gpu down – rentals vast.ai knows of', () => {
  it('ST-072: A rental left behind by a crash is shut down', async () => {
    const startedAt = Date.parse('2026-11-28T09:00:00Z');
    const vast = fakeVast({
      instances: [
        { id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running', gpu_name: 'RTX PRO 6000 S', dph_total: 1.2, start_date: startedAt / 1000 },
      ],
    });
    const root = await workspace();

    const result = await down(vast, root);

    expect(vast.destroyed).toEqual(['77']);
    expect(result.shutDown.map((entry) => [entry.instanceId, entry.reason])).toEqual([['77', 'user']]);
    const records = await readGpuRentals(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ instance_id: '77', hourly_price: 1.2, shutdown_reason: 'user', running_seconds: 3600 });
    expect(records[0]!.cost_usd).toBeCloseTo(1.2, 10);
  });

  it('ST-072: Without an active rental nothing is shut down', async () => {
    const vast = fakeVast({ instances: [{ id: 88, label: 'coreslopper:other-workspace', actual_status: 'running' }] });
    const root = await workspace();
    const lines: string[] = [];

    const result = await down(vast, root, { log: (line) => lines.push(line) });

    expect(lines).toEqual(['no vast GPU is active']);
    expect(result.shutDown).toEqual([]);
    expect(vast.requests.filter((request) => request.method === 'DELETE')).toEqual([]);
    expect(await readGpuRentals(root)).toEqual([]);
  });
});

describe('gpu down – records and failures', () => {
  it('gpu up records the rental when it is rented, without its access token', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    const rental = await rent(vast, root);

    const records = await readGpuRentals(root);
    expect(records).toEqual([
      { instance_id: '4242', label: 'coreslopper:demo-workspace', gpu: 'RTX PRO 6000 S', hourly_price: 1.2, rented_at: rental.rentedAt },
    ]);
    const token = (vast.created[0]!.body.env as Record<string, string>).WEB_PASSWORD!;
    expect(await readFile(gpuRentalsPath(root), 'utf8')).not.toContain(token);
  });

  it('a boot timeout completes the record with the reason "boot timeout"', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const root = await workspace();
    await expect(rent(vast, root)).rejects.toThrow('The GPU did not become ready within 20 min');

    const records = await readGpuRentals(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ shutdown_reason: 'boot timeout', running_seconds: 1200 });
    expect(records[0]!.cost_usd).toBeCloseTo(0.4, 10);
  });

  it('a failed destroy records no shutdown and says the rental may still be billing', async () => {
    const vast = fakeVast({ instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running' }], destroyFails: 400 });
    const root = await workspace();

    await expect(down(vast, root)).rejects.toThrow(/rental 77: Shutting the rental down failed: .*It may still be billing – check vast\.ai\./);
    expect(await readGpuRentals(root)).toEqual([]);
  });

  it('a rental vast.ai names no price or start for is shut down with its cost unknown', async () => {
    const vast = fakeVast({ instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running' }] });
    const root = await workspace();
    const lines: string[] = [];

    await down(vast, root, { log: (line) => lines.push(line) });

    expect(vast.destroyed).toEqual(['77']);
    const records = await readGpuRentals(root);
    expect(records[0]).toMatchObject({ instance_id: '77', shutdown_reason: 'user' });
    expect(records[0]!.cost_usd).toBeUndefined();
    expect(lines.at(-1)).toContain('cost unknown');
  });

  it('a second gpu down after the shutdown finds nothing to shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    await down(vast, root);

    const again = await down(vast, root);

    expect(again.shutDown).toEqual([]);
    expect(vast.destroyed).toEqual(['4242']);
    expect(await readGpuRentals(root)).toHaveLength(1);
  });
});
