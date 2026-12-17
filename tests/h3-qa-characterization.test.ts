// Characterization tests for packages/core/src/h3.ts and packages/cli/src/qa.ts before ST-227 extends them.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { h3Frames, renderH3Prompt } from '../packages/core/src/h3.ts';
import { checkManifest } from '../packages/cli/src/qa.ts';

describe('H3 prompt helpers (characterization)', () => {
  it('rounds a duration to MiniMax H3 frames', () => {
    expect(h3Frames(73 / 24)).toBe(73);
    expect(h3Frames(3)).toBe(73);
    expect(h3Frames(5.17)).toBe(124);
  });

  it('renders a base prompt with its three fields', () => {
    const text = renderH3Prompt({
      shots: [{ text: 'A woman walks through the rain.' }],
      soundscape: 'Rain on a tin roof.',
    });
    expect(text).toBe(
      'integrated_multimodal_description: [Shot 1] A woman walks through the rain.\n\n' +
        'overall_soundscape: Rain on a tin roof.\n\n' +
        'non_diegetic_music: N/A',
    );
  });
});

describe('QA manifest helper (characterization)', () => {
  it('reconciles a manifest with the recorded spend', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'cs-manifest-char-'));
    const path = join(dir, 'manifest.jsonl');
    await writeFile(path, `${JSON.stringify({ hash: 'a', status: 'ok', costUsd: 0.25 })}\n`);
    const check = await checkManifest({
      paths: { manifest: path },
      state: { budget: { spentUsd: 0.25 } },
    } as Parameters<typeof checkManifest>[0]);
    expect(check).toMatchObject({ name: 'Manifest', result: 'PASS' });
  });
});
