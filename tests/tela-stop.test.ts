// ST-183: `tela stop` stops the Tela server this workspace started and no other (AGG-TelaServer). The seam is the
// command's function on a temp workspace; the server, its process and the HTTP answers are fakes.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TELA_MINIMUM_VERSION, telaServerPaths } from '../packages/core/src/index.ts';
import { loadEvents } from '../packages/cli/src/production-watch.ts';
import { stopTela, type TelaStopOptions } from '../packages/cli/src/tela-server.ts';

const URL_ = 'http://127.0.0.1:8765';

function fakes(options: { answers?: boolean; running?: number; waiting?: number; alive?: number[]; tela?: boolean } = {}) {
  let answers = options.answers ?? false;
  const alive = new Set(options.alive ?? []);
  const stopped: number[] = [];
  const deps: TelaStopOptions['deps'] = {
    fetchImpl: (async () => {
      if (!answers) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      return new Response(
        JSON.stringify({ ok: true, ready: true, version: TELA_MINIMUM_VERSION, jobs_in_progress: options.running ?? 0, jobs_queued: options.waiting ?? 0 }),
        { status: 200 },
      );
    }) as typeof fetch,
    stopServer: async (pid) => {
      stopped.push(pid);
      alive.delete(pid);
      answers = false;
    },
    isAlive: (pid) => alive.has(pid),
    isTelaProcess: async () => options.tela ?? true,
  };
  return { deps, stopped, answering: () => answers };
}

describe('tela stop', () => {
  let root: string;
  const record = (pid: number) => {
    const paths = telaServerPaths(root);
    mkdirSync(paths.dir, { recursive: true });
    writeFileSync(
      paths.record,
      JSON.stringify({ version: 1, pid, url: URL_, telaVersion: TELA_MINIMUM_VERSION, start: { checkpoint: 'c.safetensors', vramBudget: '12gb' }, startedFor: 'user', startedAt: '2026-12-14T20:00:00.000Z' }),
    );
    return paths.record;
  };
  const stop = (deps: TelaStopOptions['deps'], lines: string[]) => stopTela({ root, env: { HOME: root }, deps, log: (line) => lines.push(line) });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'tela-stop-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('ST-183: The managed server is stopped and its record removed', async () => {
    const path = record(4242);
    const fake = fakes({ answers: true, alive: [4242] });
    const lines: string[] = [];
    const result = await stop(fake.deps, lines);
    expect(fake.stopped).toEqual([4242]);
    expect(fake.answering()).toBe(false);
    expect(existsSync(path)).toBe(false);
    expect(lines).toEqual(['Tela stopped.']);
    expect(result).toMatchObject({ state: 'stopped', jobs: { running: 0, waiting: 0 } });
    expect(await loadEvents(root)).toEqual([expect.objectContaining({ project: '', kind: 'tela-stopped' })]);
  });

  it('ST-183: A server the user started is left running', async () => {
    const fake = fakes({ answers: true });
    const lines: string[] = [];
    const result = await stop(fake.deps, lines);
    expect(fake.stopped).toEqual([]);
    expect(fake.answering()).toBe(true);
    expect(lines).toEqual(['The Tela server at http://127.0.0.1:8765 was not started by this workspace; it keeps running.']);
    expect(result.state).toBe('not-ours');
  });

  it('ST-183: A stale record stops nothing', async () => {
    const path = record(999_999);
    const fake = fakes();
    const lines: string[] = [];
    await stop(fake.deps, lines);
    expect(existsSync(path)).toBe(false);
    expect(fake.stopped).toEqual([]);
    expect(lines).toEqual(['No Tela server is running.']);
    expect(await loadEvents(root)).toEqual([]);
  });

  it('ST-183: Stopping names the generations it interrupts', async () => {
    record(4242);
    const fake = fakes({ answers: true, alive: [4242], running: 1, waiting: 2 });
    const lines: string[] = [];
    await stop(fake.deps, lines);
    expect(fake.stopped).toEqual([4242]);
    expect(lines).toContain('Stopped with 1 generation running and 2 waiting; their queue items go back to pending.');
  });

  it('a record whose process number now runs another program stops nothing and is removed', async () => {
    const path = record(4242);
    const fake = fakes({ alive: [4242], tela: false });
    const lines: string[] = [];
    await stop(fake.deps, lines);
    expect(fake.stopped).toEqual([]);
    expect(existsSync(path)).toBe(false);
    expect(lines).toEqual(['No Tela server is running.']);
  });
});
