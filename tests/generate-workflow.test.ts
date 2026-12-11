import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';

function target(): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-workflow-'));
  writeFileSync(join(root, 'frame.png'), '');
  return {
    label: 'project',
    config: {
      providers: { image: 'comfyui', video: 'comfyui' },
      models: {},
      formats: { master: { id: '16x9', width: 1920, height: 1080 } },
      batch_cap_usd: undefined,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const batch = BatchSchema.parse([
  {
    operation: 'editImage',
    role: 'image.edit',
    prompt: 'make it night',
    references: ['frame.png'],
  },
]);

describe('params.workflow (ADR 0062)', () => {
  it('runs an edit on the project model: the local default edit model', async () => {
    const [entry] = await runBatch(target(), batch, { dryRun: true, log: false });
    expect(entry?.resolved.model).toBe('ideogram-edit');
  });

  it('runs on the model choice: the quality edit model for every operation of the image model', async () => {
    const chosen = target();
    chosen.config = { ...chosen.config, model_choice: { image: { provider: 'comfyui', model: 'qwen-image-quality' } } };
    const [entry] = await runBatch(chosen, batch, { dryRun: true, log: false });
    expect(entry?.resolved.model).toBe('qwen-edit-quality');
  });

  it('a cloud provider runs its own edit model', async () => {
    const [entry] = await runBatch(target(), batch, { dryRun: true, log: false, provider: 'higgsfield' });
    expect(entry?.resolved.model).toBe('alibaba/qwen-image-3/edit');
  });

  it('refuses params.workflow and params.video_model: the model comes from model_choice', async () => {
    for (const params of [{ workflow: 'qwen-edit-quality' }, { workflow: '' }, { video_model: 'wan' }]) {
      const bad = BatchSchema.parse([{ ...batch[0], params }]);
      await expect(runBatch(target(), bad, { dryRun: true, log: false })).rejects.toThrow(/is gone \(ADR 0062\).*model_choice/);
    }
  });
});

describe('negativePrompt', () => {
  it('is rejected for local clips, where the distilled LTX models run at CFG 1', async () => {
    const clip = BatchSchema.parse([
      {
        operation: 'imageToVideo',
        role: 'video.image_to_video.fast',
        prompt: 'she turns her head',
        negativePrompt: 'blurry',
        references: ['frame.png'],
      },
    ]);
    await expect(runBatch(target(), clip, { dryRun: true, log: false })).rejects.toThrow(/no effect/);
  });

  it('is kept for local stills', async () => {
    const still = BatchSchema.parse([{ ...batch[0], negativePrompt: 'blurry' }]);
    const [entry] = await runBatch(target(), still, { dryRun: true, log: false });
    expect(entry?.resolved.item.negativePrompt).toBe('blurry');
  });
});
