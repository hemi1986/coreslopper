// ST-080: generation runs on the project's model choice, and a shot's model_choice overrides it (ADR 0060, now ADR 0062:
// one model per group and operation).
import { randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse, stringify } from 'yaml';
import { ProvidersSchema, loadModelsConfig, loadProject, type ModelChoice } from '@coreslopper/core';
import { MockProvider, type Provider, type ProviderKind } from '@coreslopper/providers';
import { BatchSchema, projectTarget, quoteRole, runBatch, type BatchConfig, type BatchTarget } from '../packages/cli/src/generate.js';
import { queueBatchItem } from '../packages/cli/src/queue.js';
import { validateProject } from '../packages/cli/src/validate.js';

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

function target(
  providers: Record<string, string>,
  options: { modelChoice?: ModelChoice; shots?: Record<string, ModelChoice> } = {},
): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-model-choice-'));
  temporary.push(root);
  writeFileSync(join(root, 'frame.png'), '');
  const config: BatchConfig = {
    providers: ProvidersSchema.parse(providers),
    models: {},
    formats: { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 }, derivatives: [] },
    batch_cap_usd: undefined,
    ...(options.modelChoice ? { model_choice: options.modelChoice } : {}),
  };
  return {
    label: 'project',
    config,
    state: { budget: { totalUsd: 100, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    ...(options.shots ? { shots: options.shots } : {}),
    saveState: async () => undefined,
  };
}

function clip(role: string, shot?: string) {
  return BatchSchema.parse([
    {
      operation: 'imageToVideo',
      role,
      id: `clip:${shot ?? 'shot-001'}`,
      ...(shot ? { shot } : {}),
      prompt: 'she turns her head',
      references: ['frame.png'],
      durationSeconds: 5,
    },
  ]);
}

/** A provider factory that records which providers were created and serves the mock adapter under their name. */
function recording() {
  const kinds: ProviderKind[] = [];
  const factory = (kind: ProviderKind): Provider => {
    kinds.push(kind);
    return Object.defineProperty(new MockProvider(), 'name', { value: kind });
  };
  return { kinds, factory };
}

async function manifestLines(project: BatchTarget): Promise<Array<Record<string, unknown>>> {
  return (await readFile(project.paths.manifest, 'utf8')).trim().split('\n').map((line) => JSON.parse(line));
}

describe('generation runs on the model choice', () => {
  it("ST-080: A clip runs on the project's clip choice whatever tier it names", async () => {
    const project = target(
      { image: 'mock', video: 'comfyui' },
      { modelChoice: { video: { provider: 'fal', model: 'seedance-2.5' } } },
    );
    const { kinds, factory } = recording();
    const [done] = await runBatch(project, clip('video.image_to_video.fast'), {
      log: false,
      providerFactory: factory,
      cacheKey: { test: randomUUID() },
    });
    expect(kinds).toEqual(['fal']);
    expect(done!.resolved).toMatchObject({ provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video' });
    // The premium entry's params, not the fast tier's (720p).
    expect(done!.resolved.params).toMatchObject({ resolution: '1080p', generate_audio: false });
    // Seedance 2.5 costs $0.30/s at fal; five seconds.
    expect(done!.resolved.pricing).toEqual({ unit: 'second', usd: 0.3 });
    expect(done!.resolved.cost).toBeCloseTo(1.5);
    const [line] = await manifestLines(project);
    expect(line).toMatchObject({ provider: 'fal', model: 'bytedance/seedance-2.5/us/image-to-video' });

    // The estimate and the dry run price with the same resolution.
    const models = await loadModelsConfig();
    const quote = quoteRole('video.image_to_video.fast', { models, config: project.config });
    expect([quote.provider, quote.resolved.model, quote.cost(5)]).toEqual(['fal', 'bytedance/seedance-2.5/us/image-to-video', 1.5]);
    const [dry] = await runBatch(project, clip('video.image_to_video.fast'), { dryRun: true, log: false });
    expect(dry!.resolved.cost).toBeCloseTo(1.5);

    // The batch's --provider still wins: that provider's default image-to-video model.
    const [forced] = await runBatch(project, clip('video.image_to_video.fast'), { dryRun: true, log: false, provider: 'higgsfield' });
    expect(forced!.resolved).toMatchObject({ provider: 'higgsfield', model: 'kling-video/v3.0/std/image-to-video' });
  });

  it("ST-080: A shot's model choice overrides the project's", async () => {
    const project = target(
      { image: 'mock', video: 'comfyui' },
      {
        modelChoice: { video: { provider: 'comfyui', model: 'ltx-2.5' } },
        shots: { 'shot-004': { video: { provider: 'fal', model: 'kling-4' } }, 'shot-005': {} },
      },
    );
    const { kinds, factory } = recording();
    const [done] = await runBatch(project, clip('video.image_to_video.fast', 'shot-004'), {
      log: false,
      providerFactory: factory,
      cacheKey: { test: randomUUID() },
    });
    expect(kinds).toEqual(['fal']);
    expect(done!.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video' });
    expect(done!.resolved.cost).toBeCloseTo(0.85);
    const [line] = await manifestLines(project);
    expect(line).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video' });

    // Another shot keeps the project's choice.
    const [other] = await runBatch(project, clip('video.image_to_video.quality', 'shot-005'), { dryRun: true, log: false });
    expect(other!.resolved).toMatchObject({ provider: 'comfyui', model: 'ltx-i2v', cost: 0 });
  });

  it('ST-080: A project without a model choice resolves as before', async () => {
    const project = target({ image: 'mock', video: 'higgsfield' });
    const { kinds, factory } = recording();
    const [done] = await runBatch(project, clip('video.image_to_video.quality', 'shot-004'), {
      log: false,
      providerFactory: factory,
      cacheKey: { test: randomUUID() },
    });
    expect(kinds).toEqual(['higgsfield']);
    expect(done!.resolved).toMatchObject({ provider: 'higgsfield', model: 'kling-video/v3.0/std/image-to-video' });
    expect(done!.resolved.pricing).toEqual({ unit: 'second', usd: 0.063 });
  });

  it('ST-080: A shot override with a model outside the catalog is refused', async () => {
    const parent = await mkdtemp(join(tmpdir(), 'cs-model-choice-demo-'));
    temporary.push(parent);
    const dir = join(parent, 'demo');
    await mkdir(dir);
    const demo = join(process.cwd(), 'projects', 'demo');
    // Only tracked files: a local demo may hold git-ignored renders.
    for (const file of ['project.yaml', 'state.json', 'storyboard.yaml', 'style.yaml', 'characters.yaml', 'timing.json', 'timing.overrides.json', 'song.json']) {
      await cp(join(demo, file), join(dir, file));
    }
    const path = join(dir, 'storyboard.yaml');
    const storyboard = parse(await readFile(path, 'utf8'));
    const shot = storyboard.shots.find((entry: { id: string }) => entry.id === 'shot-004');
    shot.model_choice = { clip: { provider: 'fal', model: 'unknown/model' } };
    await writeFile(path, stringify(storyboard));

    await expect(validateProject(dir, { write: false })).rejects.toThrow('shot-004: model_choice.video: fal has no video model "unknown/model"');

    const noCalls = (): Provider => {
      throw new Error('no provider may be created');
    };
    const project = projectTarget(await loadProject(dir));
    await expect(runBatch(project, clip('video.image_to_video.fast', 'shot-004'), { log: false, providerFactory: noCalls })).rejects.toThrow(
      'shot-004: model_choice.video: fal has no video model "unknown/model"',
    );
  });
});

describe('an item whose shot is not in the storyboard', () => {
  it('is refused, naming the shot, before any provider is created', async () => {
    const project = target(
      { image: 'mock', video: 'comfyui' },
      { modelChoice: { video: { provider: 'comfyui', model: 'ltx-2.5' } }, shots: { 'shot-004': {} } },
    );
    const noCalls = (): Provider => {
      throw new Error('no provider may be created');
    };
    await expect(runBatch(project, clip('video.image_to_video.fast', 'shot-009'), { log: false, providerFactory: noCalls })).rejects.toThrow(
      'clip:shot-009: shot "shot-009" is not in the storyboard.',
    );
  });

  it('runs on the project choice when the target has no storyboard', async () => {
    const project = target({ image: 'mock', video: 'comfyui' }, { modelChoice: { video: { provider: 'comfyui', model: 'ltx-2.5' } } });
    const [done] = await runBatch(project, clip('video.image_to_video.fast', 'shot-009'), { dryRun: true, log: false });
    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'ltx-i2v' });
  });
});

describe('the queue item names its shot', () => {
  it("a queue entry's batch item carries the shot of its review target unless it names one itself", () => {
    const entry = { id: 'clip:shot-004', item: { operation: 'imageToVideo', role: 'video.image_to_video.fast', prompt: 'x', references: ['a.png'] }, review: { shot: 'shot-004' } };
    expect(queueBatchItem(entry).shot).toBe('shot-004');
    expect(queueBatchItem({ ...entry, item: { ...entry.item, shot: 'shot-002' } }).shot).toBe('shot-002');
    expect(queueBatchItem({ ...entry, review: { ref: 'characters/mara.png' } }).shot).toBeUndefined();
  });

  it('a queue entry whose review shot is not a shot id still generates, without the shot override', async () => {
    const entry = {
      id: 'clip:hero',
      item: { operation: 'imageToVideo', role: 'video.image_to_video.fast', prompt: 'she turns her head', references: ['frame.png'], durationSeconds: 5 },
      review: { shot: 'hero-close-up' },
    };
    const item = queueBatchItem(entry);
    expect(item.shot).toBeUndefined();
    const project = target(
      { image: 'mock', video: 'comfyui' },
      {
        modelChoice: { video: { provider: 'fal', model: 'kling-4' } },
        shots: { 'shot-004': { video: { provider: 'fal', model: 'seedance-2.5' } } },
      },
    );
    const { kinds, factory } = recording();
    const [done] = await runBatch(project, [item], { log: false, providerFactory: factory, cacheKey: { test: randomUUID() } });
    expect(kinds).toEqual(['fal']);
    expect(done!.resolved).toMatchObject({ provider: 'fal', model: 'kling/v4/image-to-video' });
  });
});

describe('the other operations', () => {
  it("a keyframe runs on the image model; an edit it cannot do runs on its provider's default edit model", async () => {
    const project = target(
      { image: 'comfyui', video: 'comfyui' },
      {
        modelChoice: {
          image: { provider: 'fal', model: 'flux-2-dev' },
          video: { provider: 'fal', model: 'kling-4' },
        },
      },
    );
    const items = BatchSchema.parse([
      { operation: 'generateImage', role: 'image.keyframe', prompt: 'neon rain' },
      { operation: 'editImage', role: 'image.edit', prompt: 'make it night', references: ['frame.png'] },
    ]);
    const [keyframe, edit] = await runBatch(project, items, { dryRun: true, log: false });
    expect(keyframe!.resolved).toMatchObject({ provider: 'fal', model: 'fal-ai/flux-2', cost: 0.03 });
    expect(edit!.resolved).toMatchObject({ provider: 'fal', model: 'fal-ai/flux-2-pro/edit' });
  });
});
