// An MP4 among a reference-to-video item's references is a motion reference: Happy Wan takes it and bills its seconds.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.ts';
import * as media from '../packages/cli/src/media.ts';

vi.mock('../packages/cli/src/media.ts', async (original) => ({ ...(await original<typeof media>()), probeDuration: vi.fn() }));

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const FLEX = [
  'subject_definitions:\n<Subject 1> is the woman in <Picture 1>.',
  'summary:\n<Subject 1> walks.',
  'retention_analysis:\n<Subject 1> (from <Picture 1>): fully_preserved.',
  'detailed_description:\n[Shot 1] At about 1 second <Subject 1> walks to the door.',
  'overall_soundscape:\nSteps on concrete.',
  'non_diegetic_music:\nnone - No music, no score, no melody of any kind.',
].join('\n\n');

function project(model = 'happy-wan-720p', provider = 'higgsfield'): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-motion-reference-'));
  temporary.push(root);
  for (const file of ['mara.png', 'move.mp4']) writeFileSync(join(root, file), file);
  return {
    label: 'project',
    config: {
      providers: { image: 'mock', video: provider },
      models: {},
      model_choice: { video: { provider, model } },
      formats: { master: { id: '16x9', width: 1920, height: 1080 } },
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 100, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const batch = (references: string[], extra: Record<string, unknown> = {}) =>
  BatchSchema.parse([{ operation: 'referenceToVideo', role: 'video.reference_to_video', prompt: FLEX, references, durationSeconds: 5, ...extra }]);
const dryRun = { dryRun: true, log: false } as const;

describe('a motion reference', () => {
  it('is billed by its seconds on top of the clip and counts as no picture', async () => {
    vi.mocked(media.probeDuration).mockReturnValue(2);
    const [plain] = await runBatch(project(), batch(['mara.png']), dryRun);
    const [steered] = await runBatch(project(), batch(['move.mp4', 'mara.png']), dryRun);
    expect(plain!.resolved.cost).toBeCloseTo(0.5, 6);
    expect(steered!.resolved.cost).toBeCloseTo(0.7, 6);
  });

  it('is refused over 45 seconds', async () => {
    vi.mocked(media.probeDuration).mockReturnValue(46);
    await expect(runBatch(project(), batch(['mara.png', 'move.mp4']), dryRun)).rejects.toThrow(/at most 45 s/);
  });

  it('is refused on a model that takes images only', async () => {
    await expect(runBatch(project('minimax-h3-max', 'comfyui'), batch(['mara.png', 'move.mp4']), dryRun)).rejects.toThrow(/takes images only/);
    await expect(
      runBatch(project(), batch(['move.mp4'], { operation: 'imageToVideo', role: 'video.image_to_video', prompt: 'x' }), dryRun),
    ).rejects.toThrow(/takes images only/);
  });
});
