import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { gpuDown, gpuUp, type GpuDownOptions } from '../packages/cli/src/gpu.ts';
import { readGpuRentals } from '../packages/cli/src/gpu-rentals.ts';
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
