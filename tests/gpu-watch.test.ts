import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gpuUp } from '../packages/cli/src/gpu.ts';
import { readGpuRentals } from '../packages/cli/src/gpu-rentals.ts';
import { gpuWatch, type GpuWatchOptions } from '../packages/cli/src/gpu-watch.ts';
import { env, fakeVast, offer, workspace, type Fake } from './helpers/fake-vast.ts';

/** gpu up against the fake until the rental is ready (the fake's ComfyUI answers 10 min after the rent). */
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

async function watch(vast: Fake, root: string, overrides: Partial<GpuWatchOptions> = {}) {
  return gpuWatch({ root, env, fetchImpl: vast.fetchImpl, now: vast.now, sleep: vast.sleep, log: () => undefined, ...overrides });
}

/** A project whose video provider is vast, with a queue of the given clip items. */
async function vastProject(root: string, items: { id: string; status: string; role?: string }[], slug = 'vast-video') {
  const dir = join(root, 'projects', slug);
  await mkdir(join(dir, 'assets'), { recursive: true });
  await writeFile(join(dir, 'project.yaml'), 'slug: vast-video\nproviders:\n  image: comfyui\n  video: vast\n');
  const queue = {
    version: 1,
    items: items.map((entry, order) => ({
      id: entry.id,
      kind: 'clip',
      item: { id: entry.id, role: entry.role ?? 'video.i2v', prompt: 'a dancer turns' },
      out: `assets/clips/${entry.id}.mp4`,
      status: entry.status,
      attempt: 1,
      order,
    })),
  };
  await writeFile(join(dir, 'assets', 'queue.json'), JSON.stringify(queue));
  return dir;
}

describe('gpu watchdog', () => {
  it('ST-073: A rental idle for 30 minutes is shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    vast.advance(31 * 60_000);

    const result = await watch(vast, root);

    expect(vast.destroyed).toEqual(['4242']);
    expect(result.shutDown.map((entry) => [entry.instanceId, entry.reason])).toEqual([['4242', 'idle']]);
    expect((await readGpuRentals(root))[0]).toMatchObject({ instance_id: '4242', shutdown_reason: 'idle' });
  });

  it('ST-073: A rental with pending vast items is kept', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    await vastProject(root, [{ id: 'shot-01', status: 'pending' }]);
    vast.advance(31 * 60_000);

    const result = await watch(vast, root);

    expect(vast.destroyed).toEqual([]);
    expect(result.shutDown).toEqual([]);
    expect((await readGpuRentals(root))[0]!.shut_down_at).toBeUndefined();
  });

  it('ST-073: A rental that has run 8 hours is shut down while it works', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    const rental = await rent(vast, root);
    await vastProject(root, [{ id: 'shot-01', status: 'generating' }]);
    vast.advance(8 * 3_600_000 + 60_000 - (vast.now().getTime() - Date.parse(rental.rentedAt)));

    const result = await watch(vast, root);

    expect(vast.destroyed).toEqual(['4242']);
    expect(result.shutDown.map((entry) => [entry.instanceId, entry.reason])).toEqual([['4242', 'max runtime']]);
    const record = (await readGpuRentals(root))[0]!;
    expect(record).toMatchObject({ shutdown_reason: 'max runtime', running_seconds: 8 * 3600 + 60 });
  });
});
