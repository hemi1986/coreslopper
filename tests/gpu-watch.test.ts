import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gpuUp } from '../packages/cli/src/gpu.ts';
import { gpuRentalsPath, readGpuRentals, recordGpuRented, recordGpuShutDown } from '../packages/cli/src/gpu-rentals.ts';
import { gpuWatch, type GpuWatchOptions } from '../packages/cli/src/gpu-watch.ts';
import { loadEvents, watchRound } from '../packages/cli/src/production-watch.ts';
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

describe('gpu watchdog – idle time', () => {
  it('counts idle time from when the rental became ready, not from the rent', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    expect((await readGpuRentals(root))[0]!.ready_at).toBe(vast.now().toISOString());
    vast.advance(25 * 60_000);

    const result = await watch(vast, root);

    expect(result.kept).toEqual(['4242']);
    expect(vast.destroyed).toEqual([]);
  });

  it('counts idle time from the end of the last vast generation', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    const dir = await vastProject(root, [{ id: 'shot-01', status: 'passed' }]);
    vast.advance(20 * 60_000);
    const line = { id: 'gen_1', provider: 'vast', role: 'video.i2v', status: 'ok', createdAt: vast.now().toISOString() };
    await writeFile(join(dir, 'assets', 'manifest.jsonl'), `${JSON.stringify(line)}\n`);
    vast.advance(29 * 60_000);
    expect((await watch(vast, root)).kept).toEqual(['4242']);

    vast.advance(2 * 60_000);
    expect((await watch(vast, root)).shutDown.map((entry) => entry.reason)).toEqual(['idle']);
  });

  it('keeps a rental while a queue cannot be read, but not past its max runtime', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    const dir = await vastProject(root, []);
    await writeFile(join(dir, 'assets', 'queue.json'), '{ torn');
    vast.advance(60 * 60_000);
    expect((await watch(vast, root)).kept).toEqual(['4242']);

    vast.advance(7 * 3_600_000);
    expect((await watch(vast, root)).shutDown.map((entry) => entry.reason)).toEqual(['max runtime']);
  });

  it('shuts down a stopped rental that still carries the label, counted from vast.ai\'s start time', async () => {
    const vast = fakeVast({
      instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'exited', dph_total: 1.2, start_date: Date.parse('2026-11-28T09:00:00Z') / 1000 }],
    });
    const root = await workspace();

    const result = await watch(vast, root);

    expect(vast.destroyed).toEqual(['77']);
    expect(result.shutDown.map((entry) => [entry.instanceId, entry.reason])).toEqual([['77', 'idle']]);
    expect((await readGpuRentals(root))[0]).toMatchObject({ instance_id: '77', shutdown_reason: 'idle', running_seconds: 3600 });
  });

  it('asks nothing more of vast.ai when no rental is active', async () => {
    const vast = fakeVast();
    const root = await workspace();
    expect(await watch(vast, root)).toEqual({ shutDown: [], kept: [], problems: [] });
    expect(vast.requests.map((request) => request.method)).toEqual(['GET']);
  });
});

describe('gpu watchdog – the watchdog round', () => {
  it('records the shutdown as a production event of the workspace', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await rent(vast, root);
    vast.advance(31 * 60_000);

    const round = await watchRound({ root, autopilot: false, log: () => undefined, gpuCheck: (log) => watch(vast, root, { log }) });

    expect(round.errors).toEqual([]);
    expect(vast.destroyed).toEqual(['4242']);
    expect(await loadEvents(root)).toEqual([
      expect.objectContaining({ project: '', kind: 'gpu-shut-down', detail: 'rental 4242, idle, ran 0:41:00, cost $0.82' }),
    ]);
  });

  it('skips the GPU check without VAST_API_KEY', async () => {
    const root = await workspace();
    const saved = process.env.VAST_API_KEY;
    delete process.env.VAST_API_KEY;
    try {
      const round = await watchRound({ root, autopilot: false, log: () => undefined });
      expect(round.errors).toEqual([]);
      expect(round.events).toEqual([]);
    } finally {
      if (saved !== undefined) process.env.VAST_API_KEY = saved;
    }
  });
});

/** A rental vast.ai lists under the workspace's label, started `minutesAgo` before the fake's clock. */
function listed(vast: Fake, minutesAgo: number | undefined, id = 4242) {
  return {
    id,
    label: 'coreslopper:demo-workspace',
    actual_status: 'running',
    dph_total: 1.2,
    ...(minutesAgo !== undefined ? { start_date: (vast.now().getTime() - minutesAgo * 60_000) / 1000 } : {}),
  };
}

/** An open record of rental 4242, rented `minutesAgo` before the fake's clock, without ready_at. */
async function bootingRecord(vast: Fake, root: string, minutesAgo: number) {
  await recordGpuRented(root, {
    instance_id: '4242',
    label: 'coreslopper:demo-workspace',
    gpu: 'RTX PRO 6000 S',
    hourly_price: 1.2,
    rented_at: new Date(vast.now().getTime() - minutesAgo * 60_000).toISOString(),
  });
}

describe('gpu watchdog – a rental that is still booting', () => {
  it('keeps a booting rental although VAST_IDLE_MINUTES is shorter than the boot', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 6)] });
    const root = await workspace();
    await bootingRecord(vast, root, 6);

    const result = await watch(vast, root, { env: { ...env, VAST_IDLE_MINUTES: '5' } });

    expect(result.kept).toEqual(['4242']);
    expect(vast.destroyed).toEqual([]);
  });

  it('applies the max runtime to a booting rental', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 7)] });
    const root = await workspace();
    await bootingRecord(vast, root, 7);

    const result = await watch(vast, root, { env: { ...env, VAST_IDLE_MINUTES: '5', VAST_MAX_HOURS: '0.1' } });

    expect(result.shutDown.map((entry) => entry.reason)).toEqual(['max runtime']);
    expect(vast.destroyed).toEqual(['4242']);
  });

  it('counts idle time from the rent once the boot limit has passed without ready_at (a gpu up that crashed)', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 21)] });
    const root = await workspace();
    await bootingRecord(vast, root, 21);

    const result = await watch(vast, root, { env: { ...env, VAST_IDLE_MINUTES: '5' } });

    expect(result.shutDown.map((entry) => entry.reason)).toEqual(['idle']);
  });
});

describe('gpu watchdog – a rental record that cannot be read', () => {
  it('still shuts down a rental past its max runtime, counted from vast.ai\'s start time', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 8 * 60 + 1)] });
    const root = await workspace();
    await mkdir(join(root, 'gpu'), { recursive: true });
    await writeFile(gpuRentalsPath(root), '{ torn');
    const lines: string[] = [];

    const result = await watch(vast, root, { log: (line) => lines.push(line) });

    expect(vast.destroyed).toEqual(['4242']);
    expect(result.shutDown.map((entry) => [entry.reason, entry.recorded])).toEqual([['max runtime', false]]);
    expect(lines.some((line) => line.startsWith('The GPU rental record could not be read'))).toBe(true);
  });

  it('does not apply the idle limit while the record cannot be read', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 60)] });
    const root = await workspace();
    await mkdir(join(root, 'gpu'), { recursive: true });
    await writeFile(gpuRentalsPath(root), '{ torn');

    const result = await watch(vast, root);

    expect(result.kept).toEqual(['4242']);
    expect(vast.destroyed).toEqual([]);
  });
});

describe('gpu watchdog – edges', () => {
  it('keeps the rental when a vast item starts waiting while the watchdog checks it', async () => {
    const root = await workspace();
    const probe = fakeVast();
    // The project exists before the round with an empty queue; its pending item appears while vast.ai is asked.
    const dir = await vastProject(root, []);
    await vastProject(root, [{ id: 'shot-01', status: 'pending' }], 'later');
    const pending = readFileSync(join(root, 'projects', 'later', 'assets', 'queue.json'), 'utf8');
    rmSync(join(root, 'projects', 'later'), { recursive: true });
    let written = false;
    const vast = fakeVast({
      instances: [listed(probe, 60)],
      onApi: (method, path) => {
        if (method === 'GET' && path === '/instances/' && !written) {
          written = true;
          writeFileSync(join(dir, 'assets', 'queue.json'), pending);
        }
      },
    });

    const result = await watch(vast, root);

    expect(written).toBe(true);
    expect(result.kept).toEqual(['4242']);
    expect(vast.destroyed).toEqual([]);
  });

  it('reports the shutdown as recorded when the rental was shut down before', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], keepListedAfterDestroy: true });
    const root = await workspace();
    const rental = await rent(vast, root);
    vast.advance(31 * 60_000);
    const userAt = vast.now();
    await recordGpuShutDown(root, { instance_id: '4242', label: 'coreslopper:demo-workspace', hourly_price: 1.2, rented_at: rental.rentedAt }, 'user', userAt);
    vast.advance(60_000);

    const result = await watch(vast, root);

    expect(result.shutDown.map((entry) => [entry.reason, entry.shutDownAt])).toEqual([['user', userAt.toISOString()]]);
  });

  it('warns about a rental with neither a record nor a start time, and leaves it', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, undefined)] });
    const root = await workspace();
    const lines: string[] = [];

    const result = await watch(vast, root, { log: (line) => lines.push(line) });

    expect(result.kept).toEqual(['4242']);
    expect(lines).toContain('GPU rental 4242 has no start time, so the watchdog cannot count its running time. Shut it down with gpu down if it is not in use.');
  });
});

describe('gpu watchdog – invalid limits', () => {
  it('applies the max runtime of 8 h when VAST_MAX_HOURS is invalid', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 8 * 60 + 1)] });
    const root = await workspace();
    await vastProject(root, [{ id: 'shot-01', status: 'generating' }]);

    const result = await watch(vast, root, { env: { ...env, VAST_MAX_HOURS: 'eight' } });

    expect(result.shutDown.map((entry) => entry.reason)).toEqual(['max runtime']);
    expect(result.problems).toEqual(['VAST_MAX_HOURS must be a positive number in .env (got "eight"). The max runtime is 8 h.']);
  });

  it('leaves the idle limit out when VAST_IDLE_MINUTES is invalid', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 60)] });
    const root = await workspace();

    const result = await watch(vast, root, { env: { ...env, VAST_IDLE_MINUTES: '-5' } });

    expect(result.kept).toEqual(['4242']);
    expect(result.problems).toEqual(['VAST_IDLE_MINUTES must be a positive number in .env (got "-5"). The idle limit is not applied.']);
  });

  it('records an invalid limit as a production event once, not every round', async () => {
    const probe = fakeVast();
    const vast = fakeVast({ instances: [listed(probe, 60)] });
    const root = await workspace();
    const gpuCheck = (log: (line: string) => void) => watch(vast, root, { log, env: { ...env, VAST_IDLE_MINUTES: '-5' } });

    await watchRound({ root, autopilot: false, log: () => undefined, gpuCheck });
    await watchRound({ root, autopilot: false, log: () => undefined, gpuCheck });

    expect(await loadEvents(root)).toEqual([
      expect.objectContaining({ project: '', kind: 'gpu-config-invalid', detail: 'VAST_IDLE_MINUTES must be a positive number in .env (got "-5"). The idle limit is not applied.' }),
    ]);
  });
});
