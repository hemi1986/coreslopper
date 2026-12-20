// The shipped `camera-shots` bench set (ST-219): five camera shots from one character sheet, each as an H3 reference
// prompt and as the same Flex prompt, so plain MiniMax H3 and the Max graph's Pika Flex preset can be compared
// (ADR 0072 decision 4).
import { readFileSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  benchPaths,
  cameraShot,
  checkH3Prompt,
  fixturePath,
  flexSections,
  h3Frames,
  loadBenchCases,
  renderFlexPrompt,
  renderH3Prompt,
  repoRoot,
  selectBenchCases,
  type BenchCase,
} from '@coreslopper/core';
import { nodesWithTitle, type ComfyWorkflow } from '../packages/providers/src/index.ts';
import { runBench } from '../packages/cli/src/bench.ts';

/** The story's five shots, in the order their case files sort. */
const SHOTS = ['aerial-pullback', 'crash-zoom-in', 'dutch-angle', 'orbit-360', 'whip-pan'];

async function cameraCases(): Promise<BenchCase[]> {
  return selectBenchCases(await loadBenchCases(benchPaths()), { set: 'camera-shots' });
}

/** The camera clause of a shot's recipe as a pattern: every `{SLOT}` of its shot line matches the case's words. */
function shotLine(slug: string): RegExp {
  const recipe = readFileSync(join(repoRoot(), 'workspace/.claude/skills/h3-camera-shots/shots', `${slug}.md`), 'utf8');
  const block = /## Machine-readable\s+```json\s+([\s\S]*?)```/.exec(recipe)![1]!;
  const line = (JSON.parse(block) as { shot_line: string }).shot_line;
  const literals = line.split(/\{[A-Z0-9_]+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(literals.join('.+?'));
}

/** A prompt's sections with their white space collapsed, without the lines only one of the two forms writes. */
function sections(prompt: string): Record<string, string> {
  return Object.fromEntries(
    flexSections(prompt)
      .filter((section) => section.name !== 'non_diegetic_music')
      .map((section) => [
        section.name,
        section.body.replace('No audio reference is used in this generation.', '').replace(/\s+/g, ' ').trim(),
      ]),
  );
}

const temporary: string[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

/** Stands in for the ComfyUI server and records every submitted workflow. */
function fakeComfy(): ComfyWorkflow[] {
  const prompts: ComfyWorkflow[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return json({ name: file.name, subfolder: 'coreslopper', type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompts.push((JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt);
      return json({ prompt_id: 'p0000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      const clip = { filename: 'clip.mp4', subfolder: '', type: 'output' };
      const output = nodesWithTitle(prompts.at(-1)!, 'cs_output')[0]!;
      return json({
        p0000000001: { status: { status_str: 'success', completed: true }, outputs: { [output]: { images: [clip] } } },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('mp4'), { status: 200 });
    return json({});
  });
  return prompts;
}

/** A bench directory with the shipped targets and camera cases, and a stand-in character sheet for each case. */
async function cameraBench() {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-bench-camera-'));
  temporary.push(root);
  const paths = benchPaths(root);
  await mkdir(paths.cases, { recursive: true });
  await copyFile(benchPaths().config, paths.config);
  await copyFile(benchPaths().targets, paths.targets);
  for (const benchCase of await cameraCases()) {
    await copyFile(join(benchPaths().cases, `${benchCase.id}.yaml`), join(paths.cases, `${benchCase.id}.yaml`));
    await mkdir(join(paths.fixtures, benchCase.id), { recursive: true });
    await writeFile(join(paths.root, fixturePath(benchCase, 'sheet')), 'png');
  }
  return paths;
}

/** The value of one input of the node tagged `tag`. */
function tagged(workflow: ComfyWorkflow, tag: string, input = 'value'): unknown {
  return workflow[nodesWithTitle(workflow, tag)[0]!]!.inputs[input];
}

describe('camera-shots bench set', () => {
  it('plans all five shots on both targets without a skip or a refused prompt', async () => {
    const paths = await cameraBench();
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((message: unknown) => void lines.push(String(message)));
    const run = await runBench({ targets: ['camera-h3', 'camera-pika'], set: 'camera-shots', dryRun: true, paths });

    expect(run.results).toEqual([]);
    expect(lines.filter((line) => line.endsWith('(seed 2190)'))).toHaveLength(10);
  });

  // One case stands for the five: the settings belong to the targets, and each render waits for the VRAM sampler.
  it('renders one seed on both targets: plain H3 with the camera-shot settings, the Max graph on its Pika Flex preset', async () => {
    const paths = await cameraBench();
    const workflows = fakeComfy();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const run = await runBench({ targets: ['camera-h3', 'camera-pika'], cases: ['camera-orbit-360'], fresh: true, paths });

    expect(run.results.map((result) => [result.target, result.status, result.seed])).toEqual([
      ['camera-h3', 'ok', 2190],
      ['camera-pika', 'ok', 2190],
    ]);
    const [plain, pika] = workflows as [ComfyWorkflow, ComfyWorkflow];
    // The second target runs the Max graph, which sets the LoRA and its steps through its speed choice.
    expect(nodesWithTitle(plain, 'cs_speed')).toEqual([]);
    expect(String(tagged(pika, 'cs_speed', 'choice'))).toMatch(/^Pika Flex \(/);
    expect(tagged(plain, 'cs_turbo')).toBe(false);
    expect(tagged(plain, 'cs_steps')).toBe(20);
    expect(tagged(plain, 'cs_ref_image_size', 'ref_image_size')).toBe('max');
    expect([plain, pika].map((workflow) => Number(tagged(workflow, 'cs_duration')))).toEqual([5.17, 5.17]);
    const orbit = (await cameraCases()).find((benchCase) => benchCase.id === 'camera-orbit-360')!;
    expect(JSON.stringify(plain)).toContain(JSON.stringify(renderH3Prompt(orbit.h3!)));
    expect(JSON.stringify(pika)).toContain(JSON.stringify(renderFlexPrompt(orbit.flex!)));
  });

  it('holds the five camera shots, each from the same one character sheet', async () => {
    const cases = await cameraCases();
    expect(cases.map((benchCase) => benchCase.id)).toEqual(SHOTS.map((slug) => `camera-${slug}`));
    for (const benchCase of cases) {
      expect(benchCase, benchCase.id).toMatchObject({
        sets: ['camera-shots'],
        operation: 'referenceToVideo',
        role: 'video.reference_to_video',
        fixtures: { sheet: { from: 'camera-shots/character-sheet.png' } },
        inputs: { references: ['sheet'] },
      });
    }
  });

  it('gives each shot an H3 reference prompt with the camera clause of its recipe, at the library length', async () => {
    const cases = await cameraCases();
    expect(cases).toHaveLength(SHOTS.length);
    for (const benchCase of cases) {
      const slug = benchCase.id.replace(/^camera-/, '');
      expect(() =>
        checkH3Prompt(benchCase.h3!, {
          form: 'ref',
          model: 'comfyui/minimax-h3',
          seconds: benchCase.durationSeconds!,
          references: { images: 1, videos: 0, audios: 0 },
        }),
      ).not.toThrow();
      expect(renderH3Prompt(benchCase.h3!), slug).toMatch(shotLine(slug));
      expect(renderH3Prompt(benchCase.h3!)).toContain('[reference generation]');
      expect(h3Frames(benchCase.durationSeconds!), slug).toBe(cameraShot(slug)!.frames);
    }
  });

  it('writes the Flex prompt of each shot with the same words as its H3 prompt', async () => {
    const cases = await cameraCases();
    expect(cases).toHaveLength(SHOTS.length);
    for (const benchCase of cases) {
      expect(sections(renderFlexPrompt(benchCase.flex!)), benchCase.id).toEqual(sections(renderH3Prompt(benchCase.h3!)));
    }
  });
});
