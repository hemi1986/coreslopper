// ST-091: the flat model catalog per purpose (ADR 0061) – several models per provider, the purpose's default for the
// project's provider, the Pika FL2VA job that comes with the catalog model, the tier roles as aliases of the clip
// purpose, and keyframe edits that follow the keyframe choice.
import { readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { loadModelsConfig, loadProject, modelCatalog, type LoadedProject, type ModelChoice } from '@coreslopper/core';
import { BatchSchema, projectTarget, runBatch } from '../packages/cli/src/generate.js';
import { buildShotItems } from '../packages/cli/src/queue.js';
import { validateProject } from '../packages/cli/src/validate.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

// generate finds the Pika workflow by name in COMFYUI_WORKFLOWS_DIR; the repository ships none.
const previous = process.env.COMFYUI_WORKFLOWS_DIR;
let workflows = '';
beforeAll(async () => {
  workflows = await mkdtemp(join(tmpdir(), 'cs-catalog-workflows-'));
  await writeFile(join(workflows, 'pika-h3-flf2va.json'), readFileSync(join(__dirname, 'fixtures', 'pika-h3-flf2va.json')));
  process.env.COMFYUI_WORKFLOWS_DIR = workflows;
});
afterAll(async () => {
  if (previous === undefined) delete process.env.COMFYUI_WORKFLOWS_DIR;
  else process.env.COMFYUI_WORKFLOWS_DIR = previous;
  await rm(workflows, { recursive: true, force: true });
});

function png(width: number, height: number): Buffer {
  const data = Buffer.alloc(33);
  data.writeUInt32BE(0x89504e47, 0);
  data.writeUInt32BE(0x0d0a1a0a, 4);
  data.writeUInt32BE(13, 8);
  data.write('IHDR', 12);
  data.writeUInt32BE(width, 16);
  data.writeUInt32BE(height, 20);
  return data;
}

/** A copy of projects/demo – tracked files only – whose shot-004 is an AI clip with its keyframe on disk. */
async function demo(edit: (config: Record<string, unknown>) => void = () => {}): Promise<{ dir: string; project: LoadedProject }> {
  const parent = await mkdtemp(join(tmpdir(), 'cs-catalog-'));
  temporary.push(parent);
  const dir = join(parent, 'demo');
  await mkdir(join(dir, 'assets', 'keyframes'), { recursive: true });
  const source = join(process.cwd(), 'projects', 'demo');
  for (const file of ['project.yaml', 'state.json', 'storyboard.yaml', 'style.yaml', 'characters.yaml', 'timing.json', 'timing.overrides.json', 'song.json']) {
    await cp(join(source, file), join(dir, file));
  }
  const configPath = join(dir, 'project.yaml');
  const config = parse(await readFile(configPath, 'utf8')) as Record<string, unknown>;
  edit(config);
  await writeFile(configPath, stringify(config));
  const storyboardPath = join(dir, 'storyboard.yaml');
  const storyboard = parse(await readFile(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
  const shot = storyboard.shots.find((candidate) => candidate.id === 'shot-004')!;
  Object.assign(shot, {
    source: 'ai-clip',
    prompts: { keyframe: 'Rain streaks in neon light.', video: 'Slow push in on the rain. Sound: rain on glass, no music.' },
    motion: { props: { clipSeconds: 4 } },
  });
  await writeFile(storyboardPath, stringify(storyboard));
  await writeFile(join(dir, 'assets', 'keyframes', 'shot-004.png'), png(1920, 1088));
  return { dir, project: await loadProject(dir) };
}

const comfyui = (config: Record<string, unknown>) => {
  config.providers = { image: 'comfyui', video: 'comfyui', song: 'import' };
};

describe('the catalog offers several models per provider', () => {
  it('lists pika-h3-flf2va, qwen-t2i-quality, and qwen-edit-quality, each purpose with its default first', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    expect(catalog.purposes.clip.comfyui!.map((entry) => [entry.model, entry.default])).toEqual([
      ['pika-h3-flf2va', true],
      ['ltx-i2v', false],
      ['ltx-i2v-quality', false],
    ]);
    expect(catalog.purposes.clip.comfyui![0]).toMatchObject({ label: 'Pika H3 Flex FL2VA', pika: 'fl2va', maxDuration: 10 });
    expect(catalog.purposes.keyframe.comfyui!.map((entry) => [entry.model, entry.references])).toEqual([
      ['qwen-t2i', false],
      ['qwen-t2i-quality', false],
      ['qwen-edit', true],
      ['qwen-edit-quality', true],
    ]);
    // Every purpose has exactly one default per provider.
    for (const byProvider of Object.values(catalog.purposes)) {
      for (const entries of Object.values(byProvider)) expect(entries.filter((entry) => entry.default)).toHaveLength(1);
    }
  });
});

describe('the Pika FL2VA job hangs on the catalog model', () => {
  it('a comfyui clip item without --workflow is the same job as with --workflow pika-h3-flf2va', async () => {
    const { project } = await demo(comfyui);
    const [plain] = (await buildShotItems(project, { kind: 'clip', shots: ['004'] })).items;
    const [flagged] = (await buildShotItems(project, { kind: 'clip', shots: ['004'], workflow: 'pika-h3-flf2va' })).items;
    expect(plain).toMatchObject({
      fl2va: { shots: ['The shot begins exactly on Picture 1. Slow push in on the rain.'], soundscape: 'rain on glass, no music.' },
    });
    expect(plain).not.toHaveProperty('prompt');
    expect(plain).not.toHaveProperty('params');
    const { params: _workflow, ...rest } = flagged!;
    expect(plain).toEqual(rest);

    const target = projectTarget(project);
    const [a] = await runBatch(target, BatchSchema.parse([{ ...plain, shot: 'shot-004' }]), { dryRun: true, log: false });
    const [b] = await runBatch(target, BatchSchema.parse([{ ...flagged, shot: 'shot-004' }]), { dryRun: true, log: false });
    const job = (entry: typeof a) => {
      const { model, params, prompt, notes, durationSeconds, references } = entry!.resolved as unknown as Record<string, unknown>;
      return { model, params, prompt, notes, durationSeconds, references };
    };
    expect(job(a)).toEqual(job(b));
    expect(job(a)).toMatchObject({ model: 'pika-h3-flf2va', durationSeconds: 4 });
    // The canvas follows the start frame, 24 fps, 17n+5 frames, clip sound kept.
    expect(String((job(a).notes as string[]).join())).toMatch(/pika-h3 fl2va · first frame only · about \d+x\d+ · 24 fps, \d+ frames .* clip sound, no score/);
    expect(String(job(a).prompt)).toContain('aligns with the 0.00-second mark');
  });

  it('a clip whose choice is another comfyui model keeps the plain prompt', async () => {
    const { project } = await demo((config) => {
      comfyui(config);
      config.model_choice = { clip: { provider: 'comfyui', model: 'ltx-i2v-quality' } } satisfies ModelChoice;
    });
    const [item] = (await buildShotItems(project, { kind: 'clip', shots: ['004'] })).items;
    expect(item).toMatchObject({ prompt: 'Slow push in on the rain. Sound: rain on glass, no music.' });
    const [done] = await runBatch(projectTarget(project), BatchSchema.parse([{ ...item, shot: 'shot-004' }]), { dryRun: true, log: false });
    expect(done!.resolved.model).toBe('ltx-i2v-quality');
  });
});

describe('the tier roles are aliases of the clip purpose', () => {
  const clip = (role: string) => ({
    operation: 'imageToVideo',
    role,
    shot: 'shot-004',
    prompt: 'Slow push in on the rain.',
    references: ['assets/keyframes/shot-004.png'],
    durationSeconds: 5,
  });

  it('a storyboard and a batch with an old tier role still validate and resolve to the purpose model', async () => {
    const { dir, project } = await demo((config) => {
      config.providers = { image: 'fal', video: 'fal', song: 'import' };
    });
    await expect(validateProject(dir, { write: false })).resolves.toBeDefined();
    const target = projectTarget(project);
    const tiers = ['video.image_to_video.fast', 'video.image_to_video.premium', 'video.image_to_video.budget', 'video.image_to_video.quality'];
    const resolved = await runBatch(target, BatchSchema.parse(tiers.map(clip)), { dryRun: true, log: false });
    // No choice: every tier runs on the clip default at fal, at its price.
    for (const entry of resolved) expect(entry.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video', pricing: { unit: 'second', usd: 0.17 } });

    // A shot's choice decides every tier of that shot.
    const storyboardPath = join(dir, 'storyboard.yaml');
    const storyboard = parse(await readFile(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots.find((shot) => shot.id === 'shot-004')!.model_choice = { clip: { provider: 'fal', model: 'kling/v4/flash/image-to-video' } };
    await writeFile(storyboardPath, stringify(storyboard));
    await expect(validateProject(dir, { write: false })).resolves.toBeDefined();
    const shotTarget = projectTarget(await loadProject(dir));
    for (const entry of await runBatch(shotTarget, BatchSchema.parse(tiers.map(clip)), { dryRun: true, log: false })) {
      expect(entry.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/flash/image-to-video', pricing: { unit: 'second', usd: 0.08 } });
    }
  });

  it('a queue item with an old tier role resolves to the purpose model', async () => {
    const { project } = await demo((config) => {
      config.providers = { image: 'fal', video: 'higgsfield', song: 'import' };
    });
    const [item] = (await buildShotItems(project, { kind: 'clip', shots: ['004'], role: 'video.image_to_video.fast' })).items;
    expect(item).toMatchObject({ role: 'video.image_to_video.fast' });
    const [done] = await runBatch(projectTarget(project), BatchSchema.parse([{ ...item, shot: 'shot-004' }]), { dryRun: true, log: false });
    expect(done!.resolved).toMatchObject({ provider: 'higgsfield', model: 'kling-video/v3.0/std/image-to-video' });
  });
});

describe('validate refuses a model outside the catalog', () => {
  it('refuses a clip model the roles name but the catalog does not list, and accepts the new catalog models', async () => {
    const { dir } = await demo(comfyui);
    const storyboardPath = join(dir, 'storyboard.yaml');
    const storyboard = parse(await readFile(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    const shot = storyboard.shots.find((candidate) => candidate.id === 'shot-004')!;
    shot.model_choice = { clip: { provider: 'comfyui', model: 'ltx-flf2v' } };
    await writeFile(storyboardPath, stringify(storyboard));
    await expect(validateProject(dir, { write: false })).rejects.toThrow(
      'shot-004: model_choice.clip: comfyui has no clip model "ltx-flf2v" in config/models.yaml; allowed: pika-h3-flf2va, ltx-i2v, ltx-i2v-quality',
    );
    shot.model_choice = { clip: { provider: 'comfyui', model: 'pika-h3-flf2va' }, keyframe: { provider: 'comfyui', model: 'qwen-edit-quality' } };
    await writeFile(storyboardPath, stringify(storyboard));
    await expect(validateProject(dir, { write: false })).resolves.toBeDefined();
  });
});

describe('a keyframe with references follows the keyframe choice', () => {
  const keyframe = (operation: 'editImage' | 'generateImage', shot?: string) => ({
    operation,
    role: operation === 'editImage' ? 'image.edit' : 'image.keyframe',
    ...(shot ? { shot } : {}),
    prompt: 'Rain streaks in neon light.',
    references: operation === 'editImage' ? ['assets/keyframes/shot-004.png'] : [],
  });

  it('runs on the chosen model when it takes references, else on the provider default edit model', async () => {
    const edits = await demo((config) => {
      comfyui(config);
      config.model_choice = { keyframe: { provider: 'comfyui', model: 'qwen-edit-quality' } } satisfies ModelChoice;
    });
    const [chosen, other] = await runBatch(projectTarget(edits.project), BatchSchema.parse([keyframe('editImage', 'shot-004'), keyframe('editImage')]), {
      dryRun: true,
      log: false,
    });
    expect(chosen!.resolved.model).toBe('qwen-edit-quality');
    // An edit that is no shot's keyframe follows providers.image as before.
    expect(other!.resolved.model).toBe('qwen-edit');
    // An edit model cannot make a keyframe without references.
    await expect(runBatch(projectTarget(edits.project), BatchSchema.parse([keyframe('generateImage', 'shot-004')]), { dryRun: true, log: false })).rejects.toThrow(
      /qwen-edit-quality is an edit model and needs reference images/,
    );

    const text = await demo((config) => {
      comfyui(config);
      config.model_choice = { keyframe: { provider: 'comfyui', model: 'qwen-t2i-quality' } } satisfies ModelChoice;
    });
    const [edit, still] = await runBatch(projectTarget(text.project), BatchSchema.parse([keyframe('editImage', 'shot-004'), keyframe('generateImage', 'shot-004')]), {
      dryRun: true,
      log: false,
    });
    expect(edit!.resolved.model).toBe('qwen-edit');
    expect(still!.resolved.model).toBe('qwen-t2i-quality');
  });
});
