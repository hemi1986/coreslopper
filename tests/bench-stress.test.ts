// The `stress` bench set: hard scenes with generated fixtures, and the prompt form a MiniMax H3 Max target picks by
// its speed.
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stringify } from 'yaml';
import {
  benchPaths,
  fixturePath,
  generatedFixtureOrder,
  h3FormOf,
  loadBenchCases,
  loadBenchTargets,
  parseBenchCase,
  selectBenchCases,
  type BenchCase,
  type BenchTarget,
} from '@coreslopper/core';
import { benchItem, benchPromptForm, importBenchFixtures, isPikaSpeed, vastRentEstimate } from '../packages/cli/src/bench.ts';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function stressCases(): Promise<BenchCase[]> {
  return selectBenchCases(await loadBenchCases(benchPaths()), { set: 'stress' });
}

const generatedCase = {
  id: 'flf',
  title: 'First and last frame from generated fixtures',
  sets: ['stress'],
  focus: 'Generated fixtures.',
  operation: 'firstLastFrameToVideo',
  role: 'video.first_last_frame',
  seed: 1,
  durationSeconds: 5,
  prompt: 'Day to night.',
  fixtures: {
    end: { generate: { operation: 'editImage', role: 'image.edit', seed: 2, prompt: 'At night.', references: ['start'] } },
    start: { generate: { operation: 'generateImage', role: 'image.text_to_image', seed: 1, prompt: 'A café by day.' } },
  },
  inputs: { references: ['start', 'end'] },
  rubric: [{ id: 'frames', check: 'Starts and ends on the frames.' }],
};

describe('the stress set', () => {
  it('ships fifteen cases whose fixtures are all generated, across every video operation', async () => {
    const cases = await stressCases();
    expect(cases).toHaveLength(15);
    for (const benchCase of cases) {
      for (const [name, fixture] of Object.entries(benchCase.fixtures)) expect('generate' in fixture, `${benchCase.id}.${name}`).toBe(true);
    }
    expect(new Set(cases.map((value) => value.operation))).toEqual(
      new Set(['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo', 'lipSync']),
    );
    expect(cases.filter((value) => value.operation === 'lipSync')).toHaveLength(3);
  });

  it('gives every case the prompt forms of every speed it can run on', async () => {
    for (const benchCase of await stressCases()) {
      expect(benchCase.h3, benchCase.id).toBeDefined();
      if (benchCase.operation === 'imageToVideo' || benchCase.operation === 'firstLastFrameToVideo') {
        expect(benchCase.fl2va, benchCase.id).toBeDefined();
      }
      if (benchCase.operation === 'referenceToVideo' || benchCase.operation === 'lipSync') {
        expect(benchCase.flex, benchCase.id).toBeDefined();
      }
    }
  });

  it('writes each h3 prompt in the form the Max graph takes for its operation (base for text, image and first/last frame)', async () => {
    const form: Record<string, 'base' | 'ref'> = {
      textToVideo: 'base',
      imageToVideo: 'base',
      firstLastFrameToVideo: 'base',
      referenceToVideo: 'ref',
      lipSync: 'ref',
    };
    for (const benchCase of await stressCases()) expect(h3FormOf(benchCase.h3!), benchCase.id).toBe(form[benchCase.operation]);
  });

  it('ships a local target per preset and a vast matrix of speed, size and weights, all on the Max graph', async () => {
    const targets = await loadBenchTargets(benchPaths());
    for (const name of ['local-max-pika', 'local-max-fast', 'local-max-plain']) expect(targets[name]?.provider, name).toBe('comfyui');
    const vast = Object.keys(targets).filter((name) => name.startsWith('vast-max-') && name !== 'vast-max-quality');
    expect(vast).toEqual(
      expect.arrayContaining([
        'vast-max-pika-fhd',
        'vast-max-pika-turbo-fhd',
        'vast-max-pih3-fhd',
        'vast-max-pih3-upscale',
        'vast-max-plain-fhd',
        'vast-max-pika-fhd-pruned-bf16',
        'vast-max-pika-fhd-bf16',
        'vast-max-turbo-fhd-bf16',
        'vast-max-plain-fhd-bf16',
      ]),
    );
    for (const name of vast) expect(targets[name]!.provider, name).toBe('vast');
    expect(targets['vast-max-pika-fhd-bf16']!.operations.lipSync!.params).toMatchObject({ weights: 'bf16', megapixels: 2 });
    expect(targets['vast-max-pih3-upscale']!.operations.imageToVideo!.params).toMatchObject({ upscale: 'Steppe 2x' });
  });
});

describe('generated fixtures', () => {
  it('orders a fixture after the fixtures it edits and refuses a cycle', () => {
    const benchCase = parseBenchCase(generatedCase, 'flf');
    expect(generatedFixtureOrder(benchCase.fixtures)).toEqual(['start', 'end']);
    expect(fixturePath(benchCase, 'end')).toBe(join('fixtures', 'flf', 'end.png'));
    const cycle = structuredClone(generatedCase);
    (cycle.fixtures.start.generate as Record<string, unknown>) = {
      operation: 'editImage', role: 'image.edit', seed: 1, prompt: 'x', references: ['end'],
    };
    expect(() => parseBenchCase(cycle, 'cycle')).toThrow(/references itself/);
  });

  it('refuses an edit without a reference, a reference that is no fixture, and fl2va without a length', () => {
    const noRef = structuredClone(generatedCase);
    noRef.fixtures.end.generate.references = [];
    expect(() => parseBenchCase(noRef, 'no-ref')).toThrow(/editImage needs at least one reference/);
    const unknown = structuredClone(generatedCase);
    unknown.fixtures.end.generate.references = ['sheet'];
    expect(() => parseBenchCase(unknown, 'unknown')).toThrow(/"sheet" is not a fixture/);
    const fl2va = { ...structuredClone(generatedCase), durationSeconds: undefined, fl2va: { shots: ['x'], soundscape: 'y' } };
    expect(() => parseBenchCase(fl2va, 'fl2va')).toThrow(/needs durationSeconds/);
  });

  it('bench import generates them in order on the given provider and skips them the second time', async () => {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-bench-gen-'));
    temporary.push(root);
    const paths = benchPaths(root);
    await mkdir(paths.cases, { recursive: true });
    await writeFile(paths.config, stringify({ version: 1, budget_usd: 5 }));
    await writeFile(paths.targets, stringify({ version: 1, targets: { mock: { provider: 'mock', operations: { textToVideo: {} } } } }));
    await writeFile(join(paths.cases, 'flf.yaml'), stringify(generatedCase));

    const dry = await importBenchFixtures({ paths, provider: 'mock', dryRun: true });
    expect(dry.generated).toBe(0);
    expect(existsSync(join(root, 'fixtures', 'flf', 'start.png'))).toBe(false);

    const summary = await importBenchFixtures({ paths, provider: 'mock' });
    expect(summary.generated).toBe(2);
    expect(existsSync(join(root, 'fixtures', 'flf', 'start.png'))).toBe(true);
    expect(existsSync(join(root, 'fixtures', 'flf', 'end.png'))).toBe(true);
    const again = await importBenchFixtures({ paths, provider: 'mock' });
    expect(again).toMatchObject({ generated: 0, skipped: 2 });
    expect(JSON.parse(await readFile(paths.state, 'utf8')).budget.spentUsd).toBe(0);
  });
});

describe('a fixture that cannot be generated', () => {
  it('is reported as missing and does not stop the others', async () => {
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-bench-gen-'));
    temporary.push(root);
    const paths = benchPaths(root);
    await mkdir(paths.cases, { recursive: true });
    await writeFile(paths.config, stringify({ version: 1, budget_usd: 5 }));
    await writeFile(paths.targets, stringify({ version: 1, targets: { mock: { provider: 'mock', operations: { textToVideo: {} } } } }));
    const broken = {
      ...structuredClone(generatedCase),
      fixtures: {
        photo: { from: 'demo/missing.png' },
        end: { generate: { operation: 'editImage', role: 'image.edit', seed: 2, prompt: 'At night.', references: ['photo'] } },
        start: generatedCase.fixtures.start,
      },
      inputs: { references: ['start', 'end'] },
    };
    await writeFile(join(paths.cases, 'flf.yaml'), stringify(broken));

    const summary = await importBenchFixtures({ paths, provider: 'mock', from: root });
    expect(summary.generated).toBe(1);
    expect(existsSync(join(root, 'fixtures', 'flf', 'start.png'))).toBe(true);
    expect(summary.missing).toEqual([expect.stringContaining('flf.photo'), 'flf.end: needs photo']);
  });
});

describe('the prompt form on the Max graph', () => {
  const target = (operations: BenchTarget['operations']): BenchTarget => ({ provider: 'vast', operations });

  it('follows the speed: Flex and FL2VA on a Pika speed, the H3 Prompt on any other, H3 for text-to-video', async () => {
    const cases = Object.fromEntries((await stressCases()).map((value) => [value.id, value]));
    const i2v = cases['stress-hands-piano']!;
    const t2v = cases['stress-fpv-warehouse']!;
    const lip = cases['stress-lipsync-closeup']!;
    const r2v = cases['stress-orbit-dancer']!;
    const all = target({ imageToVideo: { params: {} }, textToVideo: { params: {} }, lipSync: { params: {} }, referenceToVideo: { params: {} } });
    expect(isPikaSpeed('Pika Flex Turbo')).toBe(true);
    expect(isPikaSpeed('pi-H3 4 steps')).toBe(false);

    expect(benchPromptForm(i2v, all, 'Pika Flex')).toBe('fl2va');
    expect(benchPromptForm(i2v, all, 'pi-H3 4 steps')).toBe('h3');
    expect(benchPromptForm(i2v, all, 'None')).toBe('h3');
    expect(benchPromptForm(t2v, all, 'Pika Flex')).toBe('h3');
    expect(benchPromptForm(lip, all, 'Pika Flex')).toBe('flex');
    expect(benchPromptForm(lip, all, 'MiniMax turbo')).toBe('h3');
    expect(benchPromptForm(r2v, all, 'None')).toBe('flex');
    // Another model (no Max speed) and a target that pins the case's prompt send the case's own prompt.
    expect(benchPromptForm(i2v, all)).toBe('case');
    expect(benchPromptForm(t2v, target({ textToVideo: { prompt: 'case', params: {} } }), 'None')).toBe('case');
  });

  it('renders every stress case in the form of a Pika speed and of a plain one without a refused prompt', async () => {
    for (const benchCase of await stressCases()) {
      const spec = target({ [benchCase.operation]: { params: {} } });
      for (const speed of ['Pika Flex', 'None']) expect(() => benchItem(benchCase, spec, 0, speed), `${benchCase.id} ${speed}`).not.toThrow();
    }
  });

  it('builds the item in that form', async () => {
    const cases = Object.fromEntries((await stressCases()).map((value) => [value.id, value]));
    const all = target({ imageToVideo: { params: { speed: 'Pika Flex' } }, lipSync: { params: {} } });
    const fl2va = benchItem(cases['stress-hands-piano']!, all, 0, 'Pika Flex');
    expect(fl2va.fl2va).toBeDefined();
    expect(fl2va.prompt).toMatch(/^How the reference pictures align/);
    expect(fl2va.params).toMatchObject({ speed: 'Pika Flex' });
    const h3 = benchItem(cases['stress-hands-piano']!, all, 0, 'None');
    expect(h3.h3).toBeDefined();
    const flex = benchItem(cases['stress-lipsync-fast']!, all, 0, 'Pika Flex');
    expect(flex.flex).toBeDefined();
    expect(flex.audio).toBe(join('fixtures', 'stress-lipsync-fast', 'voice.wav'));
  });
});

describe('the vast rent estimate', () => {
  it('counts the boot of every weight set the clips name, int8 always', () => {
    const clip = { model: 'h3-max', durationSeconds: 5, params: { speed: 'Pika Flex', megapixels: 0.9 } };
    expect(vastRentEstimate([clip], 1.5).bootSeconds).toBe(16 * 60);
    const bf16 = vastRentEstimate([clip, { ...clip, params: { ...clip.params, weights: 'pruned-bf16' } }, { ...clip, params: { ...clip.params, weights: 'bf16' } }], 1.5);
    expect(bf16.bootSeconds).toBeGreaterThan(60 * 60);
  });
});
