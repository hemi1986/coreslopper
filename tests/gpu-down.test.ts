import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GpuShutDownElsewhere, gpuDown, gpuDownUnrecorded, gpuUp, type GpuDownOptions } from '../packages/cli/src/gpu.ts';
import { gpuRentalsPath, readGpuRentals, recordGpuRented, recordGpuShutDown } from '../packages/cli/src/gpu-rentals.ts';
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
      { instance_id: '4242', label: 'coreslopper:demo-workspace', gpu: 'RTX PRO 6000 S', hourly_price: 1.2, rented_at: rental.rentedAt, boot_limit_minutes: 30, ready_at: new Date(Date.parse(rental.rentedAt) + rental.bootSeconds * 1000).toISOString() },
    ]);
    const token = (vast.created[0]!.body.env as Record<string, string>).WEB_PASSWORD!;
    expect(await readFile(gpuRentalsPath(root), 'utf8')).not.toContain(token);
  });

  it('a boot timeout completes the record with the reason "boot timeout"', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const root = await workspace();
    await expect(rent(vast, root)).rejects.toThrow('The GPU did not become ready within 30 min');

    const records = await readGpuRentals(root);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ shutdown_reason: 'boot timeout', running_seconds: 1800 });
    expect(records[0]!.cost_usd).toBeCloseTo(0.6, 10);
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

describe('gpu down – review round 1', () => {
  it('one rental shut down twice keeps one record with one cost', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], keepListedAfterDestroy: true });
    const root = await workspace();
    await rent(vast, root);
    vast.advance(30 * 60_000);
    await down(vast, root);
    const first = await readGpuRentals(root);

    vast.advance(60 * 60_000);
    await down(vast, root);

    expect(await readGpuRentals(root)).toEqual(first);
    expect(first).toHaveLength(1);
  });

  it('a rent record for a rental already shut down leaves the closed record untouched', async () => {
    const root = await workspace();
    const open = { instance_id: '4242', label: 'coreslopper:demo-workspace', hourly_price: 1.2, rented_at: '2026-11-28T10:00:00.000Z' };
    const closed = await recordGpuShutDown(root, open, 'user', new Date('2026-11-28T11:00:00Z'));

    await recordGpuRented(root, open);

    expect(await readGpuRentals(root)).toEqual([closed]);
    expect(closed.shut_down_at).toBe('2026-11-28T11:00:00.000Z');
  });

  it('a booting gpu up whose rental gpu down shut down stops, destroys nothing again and exits as shut down', async () => {
    const vast = fakeVast({ offers: [offer(1.2)], readyAfterMs: Number.POSITIVE_INFINITY });
    const root = await workspace();
    const lines: string[] = [];
    let downRan = false;
    const sleep = async (ms: number) => {
      await vast.sleep(ms);
      if (!downRan && vast.created.length) {
        downRan = true;
        await down(vast, root);
      }
    };

    const booting = gpuUp({
      root,
      env,
      fetchImpl: vast.fetchImpl,
      portalFetchImpl: vast.fetchImpl,
      now: vast.now,
      sleep,
      log: (line) => lines.push(line),
      signals: new EventEmitter() as never,
    });

    await expect(booting).rejects.toBeInstanceOf(GpuShutDownElsewhere);
    await expect(booting).rejects.toThrow('The GPU rental was shut down by gpu down.');
    expect(lines.at(-1)).toBe('The GPU rental was shut down by gpu down.');
    expect(vast.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
    const records = await readGpuRentals(root);
    expect(records).toHaveLength(1);
    expect(records[0]!.shutdown_reason).toBe('user');
  });

  it.each([[[] as number[]], [[404]]])(
    'a 404 for the booting instance with an open record is a failed boot, shut down and recorded once (destroy answers %j)',
    async (statuses) => {
      const vast = fakeVast({ offers: [offer(1.2)], instanceVanishes: true, destroyStatuses: statuses });
      const root = await workspace();

      const booting = rent(vast, root);

      await expect(booting).rejects.toThrow(/^The GPU rental vanished on vast\.ai while booting \(404\) and was shut down; cost so far \$0\.00\.$/);
      await expect(booting).rejects.not.toBeInstanceOf(GpuShutDownElsewhere);
      expect(vast.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
      const records = await readGpuRentals(root);
      expect(records).toHaveLength(1);
      expect(records[0]!.shutdown_reason).toBe('boot timeout');
    },
  );

  it.each([[[404]], [[502, 404]]])('a destroy answered %j counts as destroyed and closes the record', async (statuses) => {
    const vast = fakeVast({ offers: [offer(1.2)], destroyStatuses: statuses });
    const root = await workspace();
    await rent(vast, root);

    const result = await down(vast, root);

    expect(result.shutDown).toHaveLength(1);
    expect((await readGpuRentals(root))[0]!.shutdown_reason).toBe('user');
  });

  it("records the rental's own hourly price from vast.ai, not the offer's", async () => {
    const vast = fakeVast({ offers: [offer(1.2)], rentalPrice: 1.25 });
    const root = await workspace();
    const rental = await rent(vast, root);
    vast.advance(90 * 60_000 - (vast.now().getTime() - Date.parse(rental.rentedAt)));

    await down(vast, root);

    const records = await readGpuRentals(root);
    expect(records[0]!.hourly_price).toBe(1.25);
    expect(records[0]!.cost_usd).toBeCloseTo(1.875, 10);
  });

  it('gpu up refuses a corrupt record file before vast.ai is asked to rent', async () => {
    const vast = fakeVast({ offers: [offer(1.2)] });
    const root = await workspace();
    await mkdir(join(root, 'gpu'));
    await writeFile(gpuRentalsPath(root), '{ not json');

    await expect(rent(vast, root)).rejects.toThrow(gpuRentalsPath(root));
    expect(vast.requests.filter((request) => request.method === 'PUT')).toEqual([]);
  });

  it('a destroy that went through with a record that could not be written is reported once, as not recorded', async () => {
    const vast = fakeVast({ instances: [{ id: 77, label: 'coreslopper:demo-workspace', actual_status: 'running' }] });
    const root = await workspace();
    await mkdir(join(root, 'gpu'));
    await writeFile(gpuRentalsPath(root), '{ not json');
    const lines: string[] = [];

    const result = await down(vast, root, { log: (line) => lines.push(line) });

    expect(vast.destroyed).toEqual(['77']);
    expect(result.shutDown).toEqual([expect.objectContaining({ instanceId: '77', destroyed: true, recorded: false })]);
    expect(result.shutDown[0]!.error).toContain('Its cost could not be recorded');
    expect(gpuDownUnrecorded(result)).toBe(true);
    expect(lines.filter((line) => line.includes('could not be recorded'))).toHaveLength(1);
  });

  it('the record lives in gpu/rentals.json of the workspace, outside .cache/', async () => {
    const root = await workspace();
    expect(gpuRentalsPath(root)).toBe(join(root, 'gpu', 'rentals.json'));
  });
});

describe('gpu down – the CLI command', () => {
  it('gpu down --json prints the shut-down rental and exits 0', async () => {
    const root = await workspace();
    await writeFile(join(root, 'coreslopper.workspace.json'), JSON.stringify({ version: 1, runtimeVersion: '0.0.0', created: '2026-11-28T00:00:00Z' }));
    const repo = process.cwd();
    const cli = spawnSync(
      join(repo, 'node_modules', '.bin', 'tsx'),
      ['--import', join(repo, 'tests', 'helpers', 'fake-vast-fetch.mjs'), join(repo, 'packages', 'cli', 'src', 'index.ts'), 'gpu', 'down', '--json'],
      { cwd: root, encoding: 'utf8', env: { ...process.env, VAST_API_KEY: 'key-123', FAKE_VAST_LABEL: 'coreslopper:demo-workspace' } },
    );

    expect(cli.stderr).toBe('');
    expect(cli.status).toBe(0);
    const output = JSON.parse(cli.stdout.trim()) as { shutDown: { instanceId: string; destroyed: boolean; recorded: boolean; cost: number }[] };
    expect(output.shutDown).toHaveLength(1);
    expect(output.shutDown[0]).toMatchObject({ instanceId: '77', destroyed: true, recorded: true, reason: 'user' });
    expect(output.shutDown[0]!.cost).toBeCloseTo(1.2, 2);
    expect((await readGpuRentals(root))[0]!.shutdown_reason).toBe('user');
  });
});
