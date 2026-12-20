import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import type { FlexPromptInput } from '@coreslopper/core';
import { silentWav } from '../packages/providers/src/index.ts';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';
import { resolveBinary } from '../packages/cli/src/media.js';

function hasFfprobe(): boolean {
  try {
    resolveBinary('ffprobe');
    return true;
  } catch {
    return false;
  }
}

function target(): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-lipsync-'));
  writeFileSync(join(root, 'face.png'), '');
  writeFileSync(join(root, 'ref1.png'), '');
  writeFileSync(join(root, 'ref2.png'), '');
  mkdirSync(join(root, 'assets', 'audio-segments'), { recursive: true });
  writeFileSync(join(root, 'assets', 'audio-segments', 'shot-022-lead.wav'), silentWav(5.457));
  return {
    label: 'project',
    config: {
      kind: 'music-video',
      providers: { image: 'mock', video: 'mock', lipsync: 'comfyui' },
      models: {},
      formats: { master: { id: '16x9', width: 1920, height: 1080 } },
      batch_cap_usd: undefined,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const flex: FlexPromptInput = {
  subjects: [{ is: 'the singer', picture: 1, role: 'identity and framing anchor', features: 'green ponytail, freckles' }],
  summary: 'A static close-up: the singer sings the anchored vocal into the lens.',
  retention: [{ subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'face, hair, jacket' }],
  style: 'Bright high-key pop studio light, static camera.',
  shots: [['She sings "Lächeln, liken, weiter so" in German, lips in time with the vocal.', 'At about five seconds she holds a closed smile.']],
  soundscape: 'Only her lead vocal, as anchored.',
};

const item = {
  operation: 'lipSync',
  role: 'video.lipsync',
  references: ['face.png'],
  audio: 'assets/audio-segments/shot-022-lead.wav',
  flex,
};

const onChoice = (choice: Record<string, unknown>) => {
  const chosen = target();
  chosen.config = { ...chosen.config, model_choice: choice } as BatchTarget['config'];
  return chosen;
};

describe.skipIf(!hasFfprobe())('local lip-sync batch items', () => {
  it('runs on the Max graph by default, on its pika preset without the sound pass, with the length taken from the vocal', async () => {
    const [entry] = await runBatch(target(), BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    // The sound pass would replace the anchored vocal, so the lip-sync operation keeps it off.
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
    expect(entry?.resolved.durationSeconds).toBeCloseTo(5.457, 2);
    expect(entry?.resolved.cost).toBe(0);
    expect(entry?.resolved.notes?.join(' ')).toMatch(
      /lip-sync: comfyui\/minimax-h3-max \(h3-max\) · R2V with the vocal anchored from frame 0 · speed Pika Flex · 141 frames/,
    );
  });

  it('runs on the pick\'s preset when the Max graph is the lip-sync or the video model (ADR 0077)', async () => {
    const pick = { provider: 'comfyui', model: 'minimax-h3-max', preset: 'quality' };
    const [entry] = await runBatch(onChoice({ lipsync: pick }), BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 2, better_sound: false });
    expect(entry?.resolved.durationSeconds).toBeCloseTo(5.457, 2);
    // The video pick stands in for a missing lip-sync pick.
    const video = onChoice({ video: { ...pick, preset: 'draft' } });
    video.config = { ...video.config, providers: { image: 'mock', video: 'comfyui', lipsync: 'comfyui' } } as BatchTarget['config'];
    const [byVideo] = await runBatch(video, BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(byVideo?.resolved).toMatchObject({ model: 'h3-max' });
    expect(byVideo?.resolved.params).toMatchObject({ speed: 'pi-H3 4 steps', upscale: 'RelayVSR 2x', megapixels: 0.9, better_sound: false });
  });

  it('runs picks of the earlier Pika lip-sync ids on the Max graph: the 1 MP one on pika, the full one on quality', async () => {
    const earlier = async (model: string) =>
      (await runBatch(onChoice({ lipsync: { provider: 'comfyui', model } }), BatchSchema.parse([item]), { dryRun: true, log: false }))[0];
    const small = await earlier('minimax-h3-pika-lipsync');
    expect(small?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(small?.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 0.92, better_sound: false });
    const full = await earlier('minimax-h3-pika-lipsync-full');
    expect(full?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(full?.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 2, better_sound: false });
  });

  it('takes more than two references, each named in the Flex prompt', async () => {
    const three = BatchSchema.parse([{ ...item, references: ['face.png', 'ref1.png', 'ref2.png'] }]);
    await expect(runBatch(target(), three, { dryRun: true, log: false })).rejects.toThrow(/reference 2 is never named/);
  });

  it('runs LTX lip-sync when it is the lip-sync model, with a plain prompt and at most two frames (ADR 0062)', async () => {
    const { flex: _flex, ...rest } = item;
    const onLtx = () => onChoice({ lipsync: { provider: 'comfyui', model: 'ltx-2.5-lipsync' } });
    const ltx = BatchSchema.parse([{ ...rest, prompt: 'She sings with accurate lip sync.' }]);
    const [entry] = await runBatch(onLtx(), ltx, { dryRun: true, log: false });
    expect(entry?.resolved.model).toBe('ltx25-lipsync-flf2v');
    expect(entry?.resolved.params).toMatchObject({ frame_step: 8, megapixels: 0.8 });
    // What LTX cannot take names the model that can.
    await expect(runBatch(onLtx(), BatchSchema.parse([item]), { dryRun: true, log: false })).rejects.toThrow(
      /"flex" lip-sync prompts need the Max graph.*Pick comfyui \/ minimax-h3-max as the lip-sync model/,
    );
    const threeOnLtx = BatchSchema.parse([{ ...rest, prompt: 'x', references: ['face.png', 'ref1.png', 'ref2.png'] }]);
    await expect(runBatch(onLtx(), threeOnLtx, { dryRun: true, log: false })).rejects.toThrow(
      /only lip-sync on the Max graph \(comfyui \/ minimax-h3-max\) takes more references/,
    );
  });
});
