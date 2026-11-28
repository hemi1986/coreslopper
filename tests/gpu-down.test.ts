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
