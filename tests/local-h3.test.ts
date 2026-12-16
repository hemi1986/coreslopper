// ST-209: plain MiniMax H3 on the local ComfyUI server – vast's template graphs, the local catalog model
// `comfyui/minimax-h3`, and the H3 Prompt on it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadModelsConfig, modelCatalog, providerFacts } from '@coreslopper/core';
import { h3Family, inspectWorkflow, parseWorkflow } from '../packages/providers/src/index.ts';

const ROOT = join(__dirname, '..', 'comfyui');
const read = (dir: string, name: string) => readFileSync(join(ROOT, dir, `${name}.json`), 'utf8');

describe('plain MiniMax H3 on the local ComfyUI server', () => {
  it('(ST-209) the local graphs are vast template graphs, byte for byte', () => {
    for (const name of ['h3-t2v', 'h3-i2v', 'h3-flf2v', 'h3-ref2va']) {
      expect(read('workflows', name), name).toBe(read('vast', name));
      const workflow = parseWorkflow(read('workflows', name), `${name}.json`);
      expect(h3Family(workflow), name).toBe('plain');
      expect(inspectWorkflow(workflow).warnings, name).toEqual([]);
    }
  });

  it('(ST-209) comfyui runs plain H3, and its minimax-h3 model offers the four clip operations with their prompt forms', async () => {
    expect(providerFacts('comfyui').plainH3).toBe(true);
    const model = modelCatalog(await loadModelsConfig()).models.find((entry) => entry.provider === 'comfyui' && entry.id === 'minimax-h3')!;
    const forms = Object.fromEntries(Object.entries(model.operations).map(([operation, entry]) => [operation, [entry!.model, entry!.h3, entry!.default ?? false]]));
    expect(forms).toEqual({
      text_to_video: ['h3-t2v', 'base', false],
      image_to_video: ['h3-i2v', 'base', false],
      first_last_frame: ['h3-flf2v', 'ref', false],
      reference_to_video: ['h3-ref2va', 'ref', false],
    });
  });
});
