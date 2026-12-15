// ST-205: the bench runs tela targets. The seam is `runBench` on a temporary bench directory with the fake Tela server
// behind the provider, the memory samples and the handover.
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { stringify } from 'yaml';
import { benchPaths, loadBenchTargets, parseBenchCase } from '@coreslopper/core';
import { benchItem, benchSkipReason, runBench, sampleTelaVram } from '../packages/cli/src/bench.ts';
import { summarizeTargets } from '../packages/cli/src/bench-report.ts';
import type { GpuHandover } from '../packages/cli/src/gpu-handover.ts';
import { TELA_URL, fakeTela, modelFolder, telaOptions } from './helpers/fake-tela.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const stillCase = {
  id: 'still',
  title: 'A still',
  sets: ['smoke'],
  focus: 'A lighthouse.',
  operation: 'generateImage',
  role: 'image.keyframe',
  seed: 11,
  prompt: 'A lighthouse at dusk.',
  rubric: [{ id: 'scene', check: 'A lighthouse.' }],
};

async function benchDir(targets: Record<string, unknown>) {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-bench-tela-'));
  temporary.push(root);
  const paths = benchPaths(root);
  await mkdir(paths.cases, { recursive: true });
  await writeFile(paths.config, stringify({ version: 1, budget_usd: 5 }));
  await writeFile(paths.targets, stringify({ version: 1, targets }));
  await writeFile(join(paths.cases, 'still.yaml'), stringify({ ...stillCase, prompt: `${stillCase.prompt} ${randomUUID()}` }));
  return paths;
}

const ideogram = { provider: 'tela', operations: { generateImage: { model: 'ideogram-4.6' } } };

function run(paths: ReturnType<typeof benchPaths>, targets: string[], fake: ReturnType<typeof fakeTela>, extra: Partial<Parameters<typeof runBench>[0]> = {}) {
  const tela = telaOptions(fake, modelFolder(['ideogram-4.6'])).tela!;
  return runBench({ targets, paths, env: { TELA_URL }, deps: { fetchImpl: fake.fetchImpl, tela }, ...extra });
}

describe('bench targets for the tela provider (ST-205)', () => {
  it('ST-205: the shipped tela targets parse, with an h3 prompt only where a case has one', async () => {
    const targets = await loadBenchTargets();
    for (const name of ['tela-h3-ref2va', 'tela-h3-fl2va', 'tela-h3-anyflow', 'tela-h3-lipsync', 'tela-ideogram-46', 'tela-h3-image']) {
      expect(targets[name]?.provider, name).toBe('tela');
    }
    const withH3 = parseBenchCase({ ...stillCase, id: 'scene', operation: 'textToVideo', role: 'video.text_to_video', h3: { shots: [{ text: 'A boat leaves.' }], soundscape: 'Gulls.' } }, 'scene');
    expect(benchSkipReason(withH3, targets['tela-h3-anyflow']!)).toBeUndefined();
    expect(benchItem(withH3, targets['tela-h3-anyflow']!, 0)).toMatchObject({ h3: withH3.h3, prompt: expect.stringContaining('A boat leaves.') });
    // The target that keeps the case's own prompt does not take the h3 form.
    expect(benchItem(withH3, targets['vast-h3-shot-prompt']!, 0)).not.toHaveProperty('h3');
    expect(benchSkipReason({ ...withH3, h3: undefined }, targets['tela-h3-anyflow']!)).toBe('case has no h3 prompt');
  });

  it('ST-205: a tela target plans and runs, and keeps the memory samples of a fresh result', async () => {
    const paths = await benchDir({ 'tela-still': ideogram });
    const fake = fakeTela({ vramFreeMb: [15_000, 9_000, 4_000, 6_000] });
    const result = (await run(paths, ['tela-still'], fake)).results[0]!;
    expect(result).toMatchObject({ status: 'ok', target: 'tela-still' });
    expect(fake.images).toHaveLength(1);
    // used = total - free; the peak is the lowest free memory seen
    expect(result.vram).toMatchObject({ totalGb: 15.92 });
    expect(result.vram!.peakGb).toBeGreaterThan(result.vram!.beforeGb);

    // A cache hit keeps no sample: the memory belongs to the run that generated it.
    const cached = (await run(paths, ['tela-still'], fakeTela(), { id: 'again' })).results[0]!;
    expect(cached.cached).toBe(true);
    expect(cached.vram).toBeUndefined();
  });

  it('ST-205: the memory sampler reads free and total memory from the health answer', async () => {
    const fake = fakeTela({ vramFreeMb: [12_000, 4_000] });
    const sampler = sampleTelaVram(TELA_URL, undefined, fake.fetchImpl, 5);
    await new Promise((done) => setTimeout(done, 30));
    expect(await sampler.stop()).toEqual({ totalGb: 15.92, beforeGb: 4.2, peakGb: 12.01 });
  });

  it('ST-205: the first result after a model change is cold and stays out of the mean time', async () => {
    const paths = await benchDir({ 'tela-a': ideogram, 'tela-b': { provider: 'tela', operations: { generateImage: { model: 'ideogram-4.6', params: { steps: 7 } } } }, 'tela-c': { provider: 'tela', operations: { generateImage: { model: 'minimax-h3-image' } } } });
    const fake = fakeTela();
    const tela = telaOptions(fake, modelFolder(['ideogram-4.6', 'minimax-h3-image'])).tela!;
    const finished = await runBench({ targets: ['tela-a', 'tela-b', 'tela-c'], paths, env: { TELA_URL }, deps: { fetchImpl: fake.fetchImpl, tela } });
    const results = finished.results;
    expect(results.map((entry) => [entry.target, entry.status, entry.cold ?? false])).toEqual([
      ['tela-a', 'ok', true],
      ['tela-b', 'ok', false],
      ['tela-c', 'ok', true],
    ]);
    // The mean of a target is the mean of its warm results: tela-a and tela-c have none.
    const summary = summarizeTargets({ run: finished, cases: [], scores: {}, ratings: {} });
    expect(summary.map((row) => [row.target, row.meanSeconds === undefined])).toEqual([['tela-a', true], ['tela-b', false], ['tela-c', true]]);
  });

  it('ST-205: a provider change hands over before the result starts, and its time is not in the result', async () => {
    const paths = await benchDir({ 'tela-still': ideogram, comfy: { provider: 'comfyui', operations: { generateImage: {} } } });
    const fake = fakeTela();
    const before: string[] = [];
    // Like the real one: only a change of provider hands over.
    const handover = {
      before: async (kind: string) => {
        if (before.at(-1) === kind) return;
        before.push(kind);
        await new Promise((done) => setTimeout(done, 400));
      },
    } as unknown as GpuHandover;
    const run1 = await run(paths, ['tela-still'], fake, { deps: { fetchImpl: fake.fetchImpl, handover, tela: telaOptions(fake, modelFolder(['ideogram-4.6'])).tela! } });
    expect(before).toEqual(['tela']);
    expect(run1.results[0]!.elapsedSeconds).toBeLessThan(0.4);
  });

  it('ST-205: the real handover frees Tela before a ComfyUI target and not before another server', async () => {
    const paths = await benchDir({
      'tela-still': ideogram,
      comfy: { provider: 'comfyui', operations: { generateImage: {} } },
      'other-tela': { provider: 'tela', tela_url: 'http://127.0.0.1:9', operations: { generateImage: { model: 'ideogram-4.6' } } },
    });
    const fake = fakeTela();
    await run(paths, ['tela-still', 'comfy'], fake, { id: 'handover' });
    expect(fake.calls).toContain('POST /free');
    const other = fakeTela();
    await run(paths, ['other-tela'], other, { id: 'remote' }).catch(() => undefined);
    expect(other.calls).not.toContain('POST /free');
  });
});
