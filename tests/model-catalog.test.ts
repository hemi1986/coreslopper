// ST-091, reworked by ADR 0062: the model catalog – several models per provider, each with the operations it does,
// the provider's default per operation, the Pika FL2VA job that comes with the catalog model, the tier roles as names
// of image-to-video, and keyframe edits that follow the image model.
import { readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { groupModels, loadModelsConfig, loadProject, modelCatalog, type LoadedProject, type ModelChoice } from '@coreslopper/core';
import { BatchSchema, projectTarget, runBatch } from '../packages/cli/src/generate.js';
import { buildShotItems } from '../packages/cli/src/queue.js';
import { validateProject } from '../packages/cli/src/validate.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

// generate finds the Pika workflow by name in COMFYUI_WORKFLOWS_DIR; the test uses its own copy.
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
  it('lists the local video and image models, each group with its default first', async () => {
    const catalog = modelCatalog(await loadModelsConfig());
    expect(groupModels(catalog, 'video', 'comfyui').map((model) => model.id)).toEqual([
      'minimax-h3-pika',
      'minimax-h3-max',
      'minimax-h3-max-fast',
      'minimax-h3-max-quality',
      'minimax-h3-max-draft',
      'minimax-h3',
      'ltx-2.5',
      'ltx-2.5-quality',
      'wan-2.2',
      'seedvr2',
    ]);
    // Pika is the local default for the clips from a picture; the Max graph keeps text to video and Ripple, which Pika cannot do.
    const [pika, max] = groupModels(catalog, 'video', 'comfyui');
    expect(pika).toMatchObject({
      label: 'MiniMax H3 + Pika Flex',
      operations: {
        image_to_video: { model: 'pika-h3-flf2va', default: true },
        first_last_frame: { model: 'pika-h3-flf2va', default: true },
        reference_to_video: { default: true },
      },
    });
    expect(max).toMatchObject({
      label: 'MiniMax H3 Max (local)',
      operations: {
        text_to_video: { model: 'h3-max', h3: 'base', h3Max: true, maxDuration: 10, default: true },
        image_to_video: { model: 'h3-max', h3: 'base', h3Max: true },
        video_ripple: { default: true },
      },
    });
    expect(max!.operations.image_to_video).not.toHaveProperty('default');
    expect(groupModels(catalog, 'image', 'comfyui').map((model) => [model.id, model.operations.text_to_image?.model, model.operations.image_edit?.model])).toEqual([
      ['ideogram-4.6', 'ideogram-t2i', 'ideogram-edit'],
      ['qwen-image', 'qwen-t2i', 'qwen-edit'],
      ['qwen-image-quality', 'qwen-t2i-quality', 'qwen-edit-quality'],
      ['ideogram-4.6-quality', 'ideogram-t2i-quality', 'ideogram-edit-quality'],
      ['minimax-h3-image', 'h3-image-t2i', 'h3-image-edit'],
    ]);
    expect(groupModels(catalog, 'lipsync', 'comfyui').map((model) => model.id)).toEqual(['minimax-h3-pika-lipsync', 'minimax-h3-pika-lipsync-full', 'ltx-2.5-lipsync', 'ltx-2.5-lipsync-quality']);
  });
});

describe('the clip job hangs on the catalog model', () => {
  it('a comfyui clip item without a choice is the same job as one whose project picks minimax-h3-pika', async () => {
    const { project } = await demo(comfyui);
    const [plain] = (await buildShotItems(project, { kind: 'clip', shots: ['004'] })).items;
    expect(plain).toMatchObject({
      fl2va: { shots: ['The shot begins exactly on Picture 1. Slow push in on the rain.'], soundscape: 'rain on glass, no music.' },
    });
    expect(plain).not.toHaveProperty('prompt');
    expect(plain).not.toHaveProperty('params');
    const chosen = await demo((config) => {
      comfyui(config);
      config.model_choice = { video: { provider: 'comfyui', model: 'minimax-h3-pika' } } satisfies ModelChoice;
    });
    const [picked] = (await buildShotItems(chosen.project, { kind: 'clip', shots: ['004'] })).items;
    expect(picked).toEqual(plain);

    const [a] = await runBatch(projectTarget(project), BatchSchema.parse([{ ...plain, shot: 'shot-004' }]), { dryRun: true, log: false });
    const [b] = await runBatch(projectTarget(chosen.project), BatchSchema.parse([{ ...picked, shot: 'shot-004' }]), { dryRun: true, log: false });
    const job = (entry: typeof a) => {
      const { model, params, prompt, notes, durationSeconds } = entry!.resolved as unknown as Record<string, unknown>;
      return { model, params, prompt, notes, durationSeconds };
    };
    expect(job(a)).toEqual(job(b));
    expect(job(a)).toMatchObject({ model: 'pika-h3-flf2va', durationSeconds: 4 });
    // The canvas follows the start frame, 24 fps, 17n+5 frames, clip sound kept.
    expect(String((job(a).notes as string[]).join())).toMatch(/pika-h3 fl2va · first frame only · about \d+x\d+ · 24 fps, \d+ frames .* clip sound, no score/);
    expect(String(job(a).prompt)).toContain('aligns with the 0.00-second mark');
  });

  it('a project that picks minimax-h3-max gets the Max job with the plain prompt (ST-232)', async () => {
    const chosen = await demo((config) => {
      comfyui(config);
      config.model_choice = { video: { provider: 'comfyui', model: 'minimax-h3-max' } } satisfies ModelChoice;
    });
    const [picked] = (await buildShotItems(chosen.project, { kind: 'clip', shots: ['004'] })).items;
    // The Max graph takes the plain prompt; no Pika schema is built for it.
    expect(picked).toMatchObject({ prompt: 'Slow push in on the rain. Sound: rain on glass, no music.' });
    expect(picked).not.toHaveProperty('fl2va');
    const [b] = await runBatch(projectTarget(chosen.project), BatchSchema.parse([{ ...picked, shot: 'shot-004' }]), { dryRun: true, log: false });
    expect(b!.resolved).toMatchObject({
      model: 'h3-max',
      durationSeconds: 4,
      params: { speed: 'MiniMax turbo', upscale: 'Steppe 2x', megapixels: 2, better_sound: true },
    });
  });

  it('a project that picks minimax-h3-pika gets the FL2VA job', async () => {
    const chosen = await demo((config) => {
      comfyui(config);
      config.model_choice = { video: { provider: 'comfyui', model: 'minimax-h3-pika' } } satisfies ModelChoice;
    });
    const [picked] = (await buildShotItems(chosen.project, { kind: 'clip', shots: ['004'] })).items;
    expect(picked).toMatchObject({
      fl2va: { shots: ['The shot begins exactly on Picture 1. Slow push in on the rain.'], soundscape: 'rain on glass, no music.' },
    });
    expect(picked).not.toHaveProperty('prompt');
    expect(picked).not.toHaveProperty('params');
    const [b] = await runBatch(projectTarget(chosen.project), BatchSchema.parse([{ ...picked, shot: 'shot-004' }]), { dryRun: true, log: false });
    const job = b!.resolved as unknown as { model: string; prompt: string; notes: string[]; durationSeconds: number };
    expect(job).toMatchObject({ model: 'pika-h3-flf2va', durationSeconds: 4 });
    // The canvas follows the start frame, 24 fps, 17n+5 frames, clip sound kept.
    expect(job.notes.join()).toMatch(/pika-h3 fl2va · first frame only · about \d+x\d+ · 24 fps, \d+ frames .* clip sound, no score/);
    expect(job.prompt).toContain('aligns with the 0.00-second mark');
  });

  it('a clip whose video model is LTX keeps the plain prompt', async () => {
    const { project } = await demo((config) => {
      comfyui(config);
      config.model_choice = { video: { provider: 'comfyui', model: 'ltx-2.5-quality' } } satisfies ModelChoice;
    });
    const [item] = (await buildShotItems(project, { kind: 'clip', shots: ['004'] })).items;
    expect(item).toMatchObject({ prompt: 'Slow push in on the rain. Sound: rain on glass, no music.' });
    const [done] = await runBatch(projectTarget(project), BatchSchema.parse([{ ...item, shot: 'shot-004' }]), { dryRun: true, log: false });
    expect(done!.resolved.model).toBe('ltx-i2v-quality');
  });
});

describe('the tier roles are names of image-to-video', () => {
  const clip = (role: string) => ({
    operation: 'imageToVideo',
    role,
    shot: 'shot-004',
    prompt: 'Slow push in on the rain.',
    references: ['assets/keyframes/shot-004.png'],
    durationSeconds: 5,
  });

  it('a storyboard and a batch with an old tier role still validate and resolve to the video model', async () => {
    const { dir, project } = await demo((config) => {
      config.providers = { image: 'fal', video: 'fal', song: 'import' };
    });
    await expect(validateProject(dir, { write: false })).resolves.toBeDefined();
    const target = projectTarget(project);
    const tiers = ['video.image_to_video.fast', 'video.image_to_video.premium', 'video.image_to_video.budget', 'video.image_to_video.quality'];
    const resolved = await runBatch(target, BatchSchema.parse(tiers.map(clip)), { dryRun: true, log: false });
    // No choice: every tier runs on fal's image-to-video default, at its price.
    for (const entry of resolved) expect(entry.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video', pricing: { unit: 'second', usd: 0.17 } });

    // A shot's choice decides every tier of that shot; a choice written as `clip` with a slug still reads.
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

  it('a queue item with an old tier role resolves to the video model', async () => {
    const { project } = await demo((config) => {
      config.providers = { image: 'fal', video: 'higgsfield', song: 'import' };
    });
    const [item] = (await buildShotItems(project, { kind: 'clip', shots: ['004'], role: 'video.image_to_video.fast' })).items;
    expect(item).toMatchObject({ role: 'video.image_to_video.fast' });
    const [done] = await runBatch(projectTarget(project), BatchSchema.parse([{ ...item, shot: 'shot-004' }]), { dryRun: true, log: false });
    expect(done!.resolved).toMatchObject({ provider: 'higgsfield', model: 'alibaba/happy-wan/image-to-video' });
  });
});

describe('validate refuses a model outside the catalog', () => {
  it('refuses a video model the catalog does not list, and accepts catalog models by id or by slug', async () => {
    const { dir } = await demo(comfyui);
    const storyboardPath = join(dir, 'storyboard.yaml');
    const storyboard = parse(await readFile(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    const shot = storyboard.shots.find((candidate) => candidate.id === 'shot-004')!;
    shot.model_choice = { video: { provider: 'comfyui', model: 'ltx-3' } };
    await writeFile(storyboardPath, stringify(storyboard));
    await expect(validateProject(dir, { write: false })).rejects.toThrow(
      'shot-004: model_choice.video: comfyui has no video model "ltx-3" in config/models.yaml; allowed: minimax-h3-max, minimax-h3-max-fast, minimax-h3-max-quality, minimax-h3-max-draft, minimax-h3, minimax-h3-pika, ltx-2.5, ltx-2.5-quality, wan-2.2, seedvr2',
    );
    shot.model_choice = { video: { provider: 'comfyui', model: 'ltx-2.5' }, first_last_frame: { provider: 'comfyui', model: 'minimax-h3-pika' }, image: { provider: 'comfyui', model: 'qwen-edit-quality' } };
    await writeFile(storyboardPath, stringify(storyboard));
    await expect(validateProject(dir, { write: false })).resolves.toBeDefined();
  });
});

describe('keyframes and edits follow the image model', () => {
  const keyframe = (operation: 'editImage' | 'generateImage', shot?: string) => ({
    operation,
    role: operation === 'editImage' ? 'image.edit' : 'image.keyframe',
    ...(shot ? { shot } : {}),
    prompt: 'Rain streaks in neon light.',
    references: operation === 'editImage' ? ['assets/keyframes/shot-004.png'] : [],
  });

  it('every text-to-image and edit runs on the image model when it does them', async () => {
    const quality = await demo((config) => {
      comfyui(config);
      config.model_choice = { image: { provider: 'comfyui', model: 'qwen-image-quality' } } satisfies ModelChoice;
    });
    const [shotEdit, edit, still] = await runBatch(
      projectTarget(quality.project),
      BatchSchema.parse([keyframe('editImage', 'shot-004'), keyframe('editImage'), keyframe('generateImage', 'shot-004')]),
      { dryRun: true, log: false },
    );
    expect([shotEdit!.resolved.model, edit!.resolved.model, still!.resolved.model]).toEqual(['qwen-edit-quality', 'qwen-edit-quality', 'qwen-t2i-quality']);

    // A single operation may run on another model.
    const mixed = await demo((config) => {
      comfyui(config);
      config.model_choice = { image: { provider: 'comfyui', model: 'qwen-image-quality' }, image_edit: { provider: 'comfyui', model: 'qwen-image' } } satisfies ModelChoice;
    });
    const [fast, text] = await runBatch(projectTarget(mixed.project), BatchSchema.parse([keyframe('editImage', 'shot-004'), keyframe('generateImage', 'shot-004')]), {
      dryRun: true,
      log: false,
    });
    expect([fast!.resolved.model, text!.resolved.model]).toEqual(['qwen-edit', 'qwen-t2i-quality']);
  });
});
