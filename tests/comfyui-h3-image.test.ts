// ST-210: MiniMax-H3-Image on the local ComfyUI server. The shipped exports fit text-to-image and image edit; the
// adapter fills prompt, seed, size and references, and the prompt enhancer switch (node 61) is reachable by node_inputs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ComfyUIProvider, inspectWorkflow, nodesWithTitle, parseWorkflow, type ProviderInput } from '../packages/providers/src/index.ts';

const WORKFLOWS = join(__dirname, '..', 'comfyui', 'workflows');
const comfy = new ComfyUIProvider({ workflowsDir: WORKFLOWS, fetchImpl: async () => Response.json({}) });

function input(model: string, params: Record<string, unknown> = {}): ProviderInput {
  return { model, prompt: 'A lighthouse at dawn.', references: [], seed: 7, width: 1920, height: 1080, params, outputDir: '/tmp/out' };
}

describe('MiniMax H3 Image workflows', () => {
  it('(ST-210) the exports fit text-to-image and image edit without warnings', () => {
    for (const [name, operation] of [['h3-image-t2i', 'generateImage'], ['h3-image-edit', 'editImage']] as const) {
      const inspection = inspectWorkflow(parseWorkflow(readFileSync(join(WORKFLOWS, `${name}.json`), 'utf8'), name));
      expect(inspection.operations, name).toEqual([operation]);
      expect(inspection.warnings, name).toEqual([]);
    }
  });

  it('(ST-210) text-to-image takes the prompt, seed and size, and the enhancer switch', async () => {
    const workflow = await comfy.buildPrompt(input('h3-image-t2i', { megapixels: 16, size_multiple: 32, node_inputs: { '61.value': false } }), 'generateImage');
    const byTag = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!.inputs;
    expect(byTag('cs_prompt').value).toBe('A lighthouse at dawn.');
    expect(byTag('cs_seed').seed).toBe(7);
    expect(byTag('cs_resolution')).toMatchObject({ aspect_ratio: '16:9 (Widescreen)', megapixels: 16, multiple: 32 });
    expect(workflow['61']!.inputs.value).toBe(false);
    expect(workflow['23:22']!.inputs.switch).toEqual(['61', 0]);
    expect(byTag('cs_output').filename_prefix).toMatch(/^coreslopper\/h3-image-t2i\//);
  });

  it('(ST-210) an edit loads the image to edit and links extra references into the model and the enhancer', async () => {
    const workflow = await comfy.buildPrompt(input('h3-image-edit'), 'editImage', { start: 'coreslopper/edit-me.png', references: ['coreslopper/b.png', 'coreslopper/c.png'] });
    expect(workflow['45']!.inputs.image).toBe('coreslopper/edit-me.png');
    const slots = (id: string, prefix: string) =>
      Object.entries(workflow[id]!.inputs).filter(([name]) => name.startsWith(prefix)).map(([name, link]) => [name, (link as [string, number])[0]]);
    expect(slots('32', 'images.image_')).toEqual([['images.image_1', '48'], ['images.image_2', 'ref_2'], ['images.image_3', 'ref_3']]);
    expect(slots('34', 'images.image')).toEqual([['images.image1', '48'], ['images.image2', 'ref_2'], ['images.image3', 'ref_3']]);
    expect(workflow['ref_2']!.inputs.image).toBe('coreslopper/b.png');
    expect(workflow['56']!.inputs['resize_type.megapixels']).toBe(4);
    expect(Object.values(workflow).some((node) => node.class_type === 'ImageCompare')).toBe(false);
  });
});
