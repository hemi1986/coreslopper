// ST-232: the MiniMax H3 Ultimate Max graph runs every local clip operation from one file. The adapter sets the mode
// for the operation, keeps only the loaders that mode reads, and takes speed, upscale, size and the sound pass from
// the catalog params.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ComfyUIProvider,
  inspectWorkflow,
  nodesWithTitle,
  parseWorkflow,
  type ComfyWorkflow,
  type ProviderInput,
} from '../packages/providers/src/index.ts';

const WORKFLOWS = join(__dirname, '..', 'comfyui', 'workflows');
const comfy = new ComfyUIProvider({ workflowsDir: WORKFLOWS, fetchImpl: async () => Response.json({}) });
const QUALITY = { speed: 'MiniMax turbo', upscale: 'Steppe 2x', megapixels: 2, better_sound: true };

function input(extra: Partial<ProviderInput> = {}, params: Record<string, unknown> = QUALITY): ProviderInput {
  return {
    model: 'h3-max',
    prompt: 'integrated_multimodal_description: [Shot 1] A lighthouse at dawn.',
    references: [],
    seed: 7,
    width: 1920,
    height: 1080,
    durationSeconds: 5,
    params,
    outputDir: '/tmp/out',
    idempotencyKey: 'abcdef0123456789xyz',
    ...extra,
  };
}

const one = (workflow: ComfyWorkflow, tag: string) => {
  const [id, ...more] = nodesWithTitle(workflow, tag);
  expect(more, tag).toEqual([]);
  return workflow[id!]!;
};
const has = (workflow: ComfyWorkflow, tag: string) => nodesWithTitle(workflow, tag).length > 0;

/** Every input loader of the graph. */
const INPUT_LOADERS = [
  'cs_start_image',
  'cs_end_image',
  'cs_ref_0',
  'cs_ref_1',
  'cs_control_video',
  'cs_guide_0',
  'cs_guide_1',
  'cs_guide_2',
];

/** Every link points at a node of the graph: no loader the adapter removed is still read. */
function danglingLinks(workflow: ComfyWorkflow): string[] {
  return Object.entries(workflow).flatMap(([id, node]) =>
    Object.entries(node.inputs)
      .filter(([, value]) => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && !workflow[value[0]])
      .map(([name]) => `${id}.${name}`),
  );
}

function linkedFrom(workflow: ComfyWorkflow, source: string): string[] {
  return Object.entries(workflow).flatMap(([id, node]) =>
    Object.entries(node.inputs)
      .filter(([, value]) => Array.isArray(value) && value[0] === source)
      .map(([name]) => `${id}.${name}`),
  );
}

describe('the MiniMax H3 Max workflow', () => {
  it('fits every clip operation, without warnings', () => {
    const inspection = inspectWorkflow(parseWorkflow(readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8'), 'h3-max'));
    expect(inspection.kind).toBe('video');
    expect(inspection.operations).toEqual(['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo']);
    expect(inspection.warnings).toEqual([]);
  });

  it('carries the guide frame loaders of the export, tagged and feeding their guide of both passes', () => {
    const graph = parseWorkflow(readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8'), 'h3-max');
    for (const [index, guides] of [
      ['94:92:57', '94:311:57'],
      ['94:92:61', '94:311:61'],
      ['94:92:65', '94:311:65'],
    ].entries()) {
      const loader = nodesWithTitle(graph, `cs_guide_${index}`)[0]!;
      expect(one(graph, `cs_guide_${index}`).class_type).toBe('LoadImage');
      expect(linkedFrom(graph, loader).sort()).toEqual(guides.map((id) => `${id}.image`).sort());
      const time = nodesWithTitle(graph, `cs_guide_at_${index}`)[0]!;
      expect(graph[time]!._meta!.title).toContain(`Guide ${index + 1} at (s)`);
    }
    expect(nodesWithTitle(graph, 'cs_extend_video')).toEqual(nodesWithTitle(graph, 'cs_control_video'));
    expect(one(graph, 'cs_extend_video').class_type).toBe('LoadVideo');
    expect(one(graph, 'cs_extend_sound').inputs.value).toBe(true);
  });

  it('text-to-video runs mode T2V without any input loader, at the catalog settings', async () => {
    const workflow = await comfy.buildPrompt(input(), 'textToVideo');
    expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'T2V', index: 0 });
    for (const tag of INPUT_LOADERS) expect(has(workflow, tag), tag).toBe(false);
    expect(danglingLinks(workflow)).toEqual([]);
    expect(one(workflow, 'cs_prompt').inputs.value).toBe('integrated_multimodal_description: [Shot 1] A lighthouse at dawn.');
    expect(one(workflow, 'cs_duration').inputs.value).toBe(5);
    expect(one(workflow, 'cs_seed').inputs.noise_seed).toBe(7);
    expect(one(workflow, 'cs_aspect').inputs).toMatchObject({ aspect_ratio: '16:9 (Widescreen)', megapixels: 2 });
    expect(one(workflow, 'cs_megapixels').inputs.megapixels).toBe(2);
    expect(one(workflow, 'cs_speed').inputs).toMatchObject({ choice: 'MiniMax turbo LoRA (8 steps)', index: 2 });
    expect(one(workflow, 'cs_upscale').inputs).toMatchObject({ choice: 'Steppe 2x (more detail: H3 at half size, then 2x to your size)', index: 2 });
    expect(one(workflow, 'cs_better_sound').inputs.value).toBe(true);
    expect(one(workflow, 'cs_output').inputs.filename_prefix).toBe('coreslopper/h3-max/abcdef0123456789');
  });

  it('image-to-video keeps the first frame, first/last frame both frames', async () => {
    const i2v = await comfy.buildPrompt(input({ references: ['start.png'] }), 'imageToVideo', { start: 'up/start.png' });
    expect(one(i2v, 'cs_mode').inputs).toMatchObject({ choice: 'I2V (first frame)', index: 1 });
    expect(one(i2v, 'cs_start_image').inputs.image).toBe('up/start.png');
    for (const tag of ['cs_end_image', 'cs_ref_0', 'cs_control_video']) expect(has(i2v, tag), tag).toBe(false);
    expect(danglingLinks(i2v)).toEqual([]);

    const flf = await comfy.buildPrompt(input({ references: ['start.png', 'end.png'] }), 'firstLastFrameToVideo', {
      start: 'up/start.png',
      end: 'up/end.png',
    });
    expect(one(flf, 'cs_mode').inputs).toMatchObject({ choice: 'First + last frame', index: 3 });
    expect(one(flf, 'cs_start_image').inputs.image).toBe('up/start.png');
    const end = nodesWithTitle(flf, 'cs_end_image')[0]!;
    expect(flf[end]!.inputs.image).toBe('up/end.png');
    // The last frame feeds both FL2VA passes of the graph.
    expect(linkedFrom(flf, end)).toHaveLength(2);
    expect(has(flf, 'cs_ref_0')).toBe(false);
    expect(danglingLinks(flf)).toEqual([]);
  });

  it('reference-to-video wires every reference into both Ref2VA passes and takes no audio reference', async () => {
    const references = ['a.png', 'b.png', 'c.png'];
    const workflow = await comfy.buildPrompt(input({ references }), 'referenceToVideo', {
      indexedReferences: ['up/a.png', 'up/b.png', 'up/c.png'],
    });
    expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'R2V (references)', index: 4 });
    const slots = [0, 1, 2].map((index) => nodesWithTitle(workflow, `cs_ref_${index}`)[0]!);
    expect(slots.map((id) => workflow[id]!.inputs.image)).toEqual(['up/a.png', 'up/b.png', 'up/c.png']);
    slots.forEach((id, index) => {
      const links = linkedFrom(workflow, id);
      expect(links, `ref ${index}`).toHaveLength(2);
      for (const link of links) expect(link).toMatch(new RegExp(`\\.ref_images\\.ref_image_${index}$`));
    });
    for (const tag of ['cs_start_image', 'cs_end_image', 'cs_control_video']) expect(has(workflow, tag), tag).toBe(false);
    expect(danglingLinks(workflow)).toEqual([]);

    const single = await comfy.buildPrompt(input({ references: ['a.png'] }), 'referenceToVideo', { indexedReferences: ['up/a.png'] });
    expect(has(single, 'cs_ref_1')).toBe(false);
    expect(danglingLinks(single)).toEqual([]);

    await expect(
      comfy.buildPrompt(input({ references: ['a.png'], audio: 'voice.wav' }), 'referenceToVideo', { indexedReferences: ['up/a.png'] }),
    ).rejects.toThrow('takes no audio reference');
    await expect(
      comfy.buildPrompt(input({ references: references.concat('d.png', 'e.png') }), 'referenceToVideo', {
        indexedReferences: ['1', '2', '3', '4', '5'],
      }),
    ).rejects.toThrow('takes 4 by default');
  });

  it('a pose control video runs ControlNet (pose) with its strength; depth is refused', async () => {
    const control = { video: '/p/shot-004.preview.mp4', type: 'pose' as const, strength: 1.2 };
    const workflow = await comfy.buildPrompt(input({ control }, { ...QUALITY, speed: 'None' }), 'textToVideo', { control: 'up/preview.mp4' });
    expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'ControlNet (pose)', index: 6 });
    expect(one(workflow, 'cs_control_video').inputs.file).toBe('up/preview.mp4');
    expect(one(workflow, 'cs_control_strength').inputs.strength).toBe(1.2);
    expect(one(workflow, 'cs_speed').inputs).toMatchObject({ choice: 'None (20 steps, slow)', index: 5 });
    for (const tag of ['cs_start_image', 'cs_end_image', 'cs_ref_0']) expect(has(workflow, tag), tag).toBe(false);
    expect(danglingLinks(workflow)).toEqual([]);

    const withReference = await comfy.buildPrompt(input({ control, references: ['a.png'] }), 'referenceToVideo', {
      control: 'up/preview.mp4',
      indexedReferences: ['up/a.png'],
    });
    expect(one(withReference, 'cs_mode').inputs.choice).toBe('ControlNet (pose)');
    expect(one(withReference, 'cs_ref_0').inputs.image).toBe('up/a.png');

    await expect(
      comfy.buildPrompt(input({ control: { ...control, type: 'depth' } }), 'textToVideo', { control: 'up/depth.mp4' }),
    ).rejects.toThrow('a depth control video runs on the depth graph');
  });

  it('refuses params of other graphs, a choice the graph does not have and node_inputs outside its tags', async () => {
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, turbo: false, steps: 20 }), 'textToVideo')).rejects.toThrow(
      'The Max graph sets steps and LoRA through params.speed',
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, speed: 'warp' }), 'textToVideo')).rejects.toThrow(
      /speed "warp" is not a choice\. Choices: pi-H3 4 steps .* \| MiniMax turbo LoRA \(8 steps\)/,
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, speed: 'pi-H3' }), 'textToVideo')).rejects.toThrow('is ambiguous');
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { '94:38.lora_name': 'x' } }), 'textToVideo')).rejects.toThrow(
      'must address a cs: tag',
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { 'cs:mode.choice': 'Ripple' } }), 'textToVideo')).rejects.toThrow(
      'cannot change the mode',
    );
    await expect(comfy.buildPrompt(input({ durationSeconds: undefined }), 'textToVideo')).rejects.toThrow('needs durationSeconds');
    await expect(comfy.buildPrompt(input(), 'lipSync')).rejects.toThrow('but the batch item asks for lipSync');
    for (const key of ['cs:speed.choice', 'cs_upscale.index']) {
      await expect(comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { [key]: 'None (20 steps, slow)' } }), 'textToVideo')).rejects.toThrow(
        /cannot set the (speed|upscale); set params\.(speed|upscale)/,
      );
    }
    for (const [params, message] of [
      [{ ...QUALITY, megapixels: 0 }, 'megapixels must be a positive number'],
      [{ ...QUALITY, megapixels: 'big' }, 'megapixels must be a positive number'],
      [{ ...QUALITY, better_sound: 'yes' }, 'better_sound must be true or false'],
      [{ ...QUALITY, speed: 3 }, 'speed must be a choice of the graph'],
    ] as const) {
      await expect(comfy.buildPrompt(input({}, params), 'textToVideo'), JSON.stringify(params)).rejects.toThrow(message);
    }
    for (const strength of [-0.1, 1.6, Number.NaN]) {
      await expect(
        comfy.buildPrompt(input({ control: { video: '/p/c.mp4', type: 'pose', strength } }), 'textToVideo', { control: 'up/c.mp4' }),
      ).rejects.toThrow('The control strength must be a number from 0 to 1.5.');
    }
    const sharper = await comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { 'cs:aspect.multiple': 64 } }), 'textToVideo');
    expect(one(sharper, 'cs_aspect').inputs.multiple).toBe(64);
  });

  it('the draft variant picks RelayVSR 2x at 0.9 MP without the sound pass', async () => {
    const workflow = await comfy.buildPrompt(
      input({}, { speed: 'pi-H3 4 steps', upscale: 'RelayVSR 2x', megapixels: 0.9, better_sound: false }),
      'textToVideo',
    );
    expect(one(workflow, 'cs_speed').inputs).toMatchObject({ choice: 'pi-H3 4 steps (needs ComfyUI-piFlow)', index: 0 });
    expect(one(workflow, 'cs_upscale').inputs).toMatchObject({ choice: 'RelayVSR 2x (H3 at half size, then 2x to your size)', index: 1 });
    expect(one(workflow, 'cs_aspect').inputs.megapixels).toBe(0.9);
    expect(one(workflow, 'cs_megapixels').inputs.megapixels).toBe(0.9);
    expect(one(workflow, 'cs_better_sound').inputs.value).toBe(false);
  });

  it('loads the same Fun ControlNet Union 2.0 patch as the pose control graph (ADR 0073)', () => {
    const read = (name: string) => readFileSync(join(WORKFLOWS, `${name}.json`), 'utf8');
    const pose = parseWorkflow(read('h3-t2v-control-pose'), 'h3-t2v-control-pose');
    const patch = Object.values(pose).find((node) => node.class_type === 'ModelPatchLoader')!.inputs.name as string;
    expect(patch).toBe('minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors');
    const max = parseWorkflow(read('h3-max'), 'h3-max');
    const files = Object.values(max).flatMap((node) => Object.values(node.inputs).filter((value) => typeof value === 'string'));
    expect(files).toContain(patch);
    expect(files.filter((value) => /fun_controlnet/.test(String(value)))).toEqual([patch]);
  });
});
