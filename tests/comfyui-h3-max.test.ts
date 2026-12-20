// ST-232: the MiniMax H3 Ultimate Max graph runs every local clip operation from one file. The adapter sets the mode
// for the operation, keeps only the loaders that mode reads, and takes speed, upscale, size and the sound pass from
// the catalog params.
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ComfyUIProvider,
  H3_CONTROL_MODEL_FILES,
  inspectWorkflow,
  nodesWithTitle,
  parseWorkflow,
  type ComfyWorkflow,
  type ProviderInput,
} from '../packages/providers/src/index.ts';
import type { FetchLike } from '../packages/providers/src/http.ts';
import { ConfigError, loadModelsConfig, modelCatalog } from '../packages/core/src/index.ts';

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

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** Input files on disk, one per name, each with its own content. */
async function inputFiles(...names: string[]) {
  const root = await mkdtemp(join(tmpdir(), 'h3-max-'));
  roots.push(root);
  const files: Record<string, string> = {};
  for (const name of names) {
    files[name] = join(root, name);
    await writeFile(files[name]!, `content of ${name}`);
  }
  return { root, files };
}

/** A ComfyUI server that takes uploads and a prompt and returns one video. */
function fakeServer() {
  const uploads: { name: string; content: string }[] = [];
  let prompt: ComfyWorkflow | undefined;
  const fetchImpl: FetchLike = async (url, init) => {
    if (url.endsWith('/upload/image')) {
      const form = init?.body as FormData;
      const file = form.get('image') as File;
      uploads.push({ name: file.name, content: await file.text() });
      return Response.json({ name: file.name, subfolder: 'coreslopper' });
    }
    if (url.endsWith('/prompt')) {
      prompt = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      return Response.json({ prompt_id: 'abc123def456' });
    }
    if (url.includes('/history/')) {
      const outputs = { '82': { images: [{ filename: 'clip.mp4', subfolder: 'video', type: 'output' }] } };
      return Response.json({ abc123def456: { status: { status_str: 'success', completed: true }, outputs } });
    }
    if (url.includes('/view?')) return new Response('mp4');
    return new Response('', { status: 404 });
  };
  return {
    provider: new ComfyUIProvider({ workflowsDir: WORKFLOWS, fetchImpl, pollIntervalMs: 1 }),
    uploads,
    submitted: () => prompt!,
    /** The name the server gave the upload of an input file. */
    uploaded: (name: string) => `coreslopper/${uploads.find((upload) => upload.content === `content of ${name}`)!.name}`,
  };
}

/**
 * The guides a pass runs, first to last, as [frame, image]: walk back from the Mode switch's guided branch to the
 * pass's reference node. The graph computes a frame as round(seconds × 24) from the guide's time float.
 */
function guideChain(workflow: ComfyWorkflow, chosen: string, reference: string): [number, unknown][] {
  const source = (value: unknown) => (value as [string, number])[0];
  const chain: [number, unknown][] = [];
  let id = source(workflow[chosen]!.inputs.on_true);
  while (id !== reference) {
    const guide = workflow[id]!;
    expect(guide.class_type).toBe('MiniMaxH3AddGuide');
    expect(source(guide.inputs.latent)).toBe(reference);
    let frame = guide.inputs.frame_idx;
    if (Array.isArray(frame)) {
      const math = workflow[source(frame)]!;
      expect(math.inputs.expression).toBe('round(a * 24)');
      frame = Math.round((workflow[source(math.inputs['values.a'])]!.inputs.value as number) * 24);
    }
    chain.unshift([frame as number, workflow[source(guide.inputs.image)]!.inputs.image]);
    id = source(guide.inputs.positive);
  }
  return chain;
}

describe('the MiniMax H3 Max workflow', () => {
  it('fits every clip operation; warns only that MiniMax turbo applies partly on the int8_convrot base', () => {
    const inspection = inspectWorkflow(parseWorkflow(readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8'), 'h3-max'));
    expect(inspection.kind).toBe('video');
    expect(inspection.operations).toEqual([
      'textToVideo',
      'imageToVideo',
      'firstLastFrameToVideo',
      'referenceToVideo',
      'rippleVideo',
      'lipSync',
    ]);
    expect(inspection.warnings).toEqual([expect.stringMatching(/^speed "MiniMax turbo" applies only partly: .*adaln_proj/)]);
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

  it('reports the guide and Extend tags to doctor, and warns about a graph without them', () => {
    const text = readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8');
    const complete = inspectWorkflow(parseWorkflow(text, 'h3-max'));
    expect(complete.titles).toMatchObject({ extendVideo: ['27'], extendSound: ['94:85'] });
    expect(complete.warnings.filter((warning) => !warning.startsWith('speed "MiniMax turbo"'))).toEqual([]);

    const older = text.replace(/ cs:(guide_1|guide_at_2|extend_video|extend_sound)\b/g, '');
    expect(inspectWorkflow(parseWorkflow(older, 'h3-max')).warnings.slice(0, 2)).toEqual([
      'no node titled cs:guide_1, cs:guide_at_2; the Multiframe mode cannot run',
      'no node titled cs:extend_video, cs:extend_sound; the Extend mode cannot run',
    ]);
  });

  it('the Max graph is one catalog model, and its image-to-video note names Multiframe and Extend', async () => {
    const config = await loadModelsConfig();
    const max = modelCatalog(config).models.filter((model) => model.provider === 'comfyui' && Object.values(model.operations).some((entry) => entry?.h3Max));
    expect(max.map((model) => model.id)).toEqual(['minimax-h3-max']);
    const note = max[0]!.operations.image_to_video!.notes;
    expect(note).toContain('Multiframe');
    expect(note).toContain('Extend');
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

  it('reference-to-video wires every reference into both Ref2VA passes and takes audio only for lip-sync', async () => {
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
    ).rejects.toThrow('takes audio only for lip-sync');
    await expect(
      comfy.buildPrompt(input({ references: references.concat('d.png', 'e.png') }), 'referenceToVideo', {
        indexedReferences: ['1', '2', '3', '4', '5'],
      }),
    ).rejects.toThrow('takes 4 by default');
  });

  it('lip-sync runs R2V on the pick\'s settings with the vocal anchored from frame 0 on the picture pass', async () => {
    const pika = { speed: 'Pika Flex', upscale: 'Off', megapixels: 2, better_sound: false };
    const workflow = await comfy.buildPrompt(
      input({ references: ['key.png'], audio: 'vocal.wav', audioStartSeconds: 12.5, durationSeconds: 4.2 }, pika),
      'lipSync',
      { indexedReferences: ['up/key.png'], audio: 'up/vocal.wav' },
    );
    expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'R2V (references)', index: 4 });
    expect(one(workflow, 'cs_speed').inputs.choice).toMatch(/^Pika Flex \(/);
    expect(one(workflow, 'cs_better_sound').inputs.value).toBe(false);
    expect(one(workflow, 'cs_megapixels').inputs.megapixels).toBe(2);
    expect(one(workflow, 'cs_ref_0').inputs.image).toBe('up/key.png');
    expect(has(workflow, 'cs_ref_1')).toBe(false);
    expect(one(workflow, 'cs_audio')).toMatchObject({ class_type: 'LoadAudio', inputs: { audio: 'up/vocal.wav' } });
    const [audioId] = nodesWithTitle(workflow, 'cs_audio');
    expect(one(workflow, 'cs_audio_start')).toMatchObject({
      class_type: 'TrimAudioDuration',
      inputs: { audio: [audioId, 0], start_index: 12.5, duration: 4.2 },
    });
    // The guide sits between the mode's conditioning and the guider; the vocal never reaches ref_audios.
    const template = parseWorkflow(readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8'), 'h3-max');
    const [guiderId] = nodesWithTitle(template, 'cs_guider');
    const guide = workflow[(one(workflow, 'cs_guider').inputs.conditioning as [string, number])[0]]!;
    expect(guide.class_type).toBe('MiniMaxH3AddGuide');
    expect(guide.inputs).toMatchObject({
      positive: template[guiderId!]!.inputs.conditioning,
      frame_idx: 0,
      audio: [nodesWithTitle(workflow, 'cs_audio_start')[0], 0],
    });
    expect(guide.inputs.image).toBeUndefined();
    const sampler = Object.values(workflow).find((node) => (node.inputs.guider as [string, number] | undefined)?.[0] === guiderId)!;
    expect(guide.inputs.latent).toEqual(sampler.inputs.latent_image);
    expect(workflow[(guide.inputs.audio_vae as [string, number])[0]]!.class_type).toBe('VAELoader');
    for (const node of Object.values(workflow)) expect(Object.keys(node.inputs).filter((name) => /ref_audio/.test(name))).toEqual([]);
    for (const tag of ['cs_start_image', 'cs_end_image', 'cs_control_video']) expect(has(workflow, tag), tag).toBe(false);
    expect(danglingLinks(workflow)).toEqual([]);

    await expect(comfy.buildPrompt(input({ audio: 'vocal.wav' }), 'lipSync', { audio: 'up/vocal.wav' })).rejects.toThrow(
      'needs the keyframe as the first reference',
    );
    await expect(
      comfy.buildPrompt(input({ references: ['key.png'], audio: 'vocal.wav' }), 'lipSync', { indexedReferences: ['up/key.png'] }),
    ).rejects.toThrow('the vocal that drives the lip-sync');
    await expect(
      comfy.buildPrompt(
        input({ references: ['key.png'], audio: 'vocal.wav' }, { ...pika, node_inputs: { 'cs:audio.audio': 'other.wav' } }),
        'lipSync',
        { indexedReferences: ['up/key.png'], audio: 'up/vocal.wav' },
      ),
    ).rejects.toThrow('or the vocal');
  });

  it('a pose control video runs ControlNet (pose) with its strength; a depth video is read as it is', async () => {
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

    // The pose graph draws the pose: RT-DETR finds the people, SDPose their keypoints.
    const apply = one(workflow, 'cs_control_strength');
    expect(workflow[(apply.inputs.control_video as [string, number])[0]]!.class_type).toBe('SDPoseDrawKeypoints');

    // A depth video is the control itself: the Fun ControlNet reads its frames, and the pose nodes and models go.
    const depth = await comfy.buildPrompt(input({ control: { ...control, type: 'depth' } }), 'textToVideo', { control: 'up/depth.mp4' });
    expect(one(depth, 'cs_mode').inputs).toMatchObject({ choice: 'ControlNet (pose)', index: 6 });
    expect(one(depth, 'cs_control_video').inputs.file).toBe('up/depth.mp4');
    const depthApply = one(depth, 'cs_control_strength');
    expect(depthApply.inputs.strength).toBe(1.2);
    const frames = depth[(depthApply.inputs.control_video as [string, number])[0]]!;
    expect(frames.class_type).toBe('ResizeImageMaskNode');
    const classes = Object.values(depth).map((node) => node.class_type);
    for (const gone of ['SDPoseDrawKeypoints', 'SDPoseKeypointExtractor', 'RTDETR_detect', 'CheckpointLoaderSimple']) {
      expect(classes, gone).not.toContain(gone);
    }
    const files = Object.values(depth).flatMap((node) => Object.values(node.inputs).filter((value) => typeof value === 'string'));
    expect(files.filter((file) => /sdpose|rt_detr/i.test(file as string))).toEqual([]);
    expect(files).toContain('minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors');
    expect(danglingLinks(depth)).toEqual([]);
  });

  it('refuses params of other graphs, a choice the graph does not have and node_inputs outside its tags', async () => {
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, turbo: false, steps: 20 }), 'textToVideo')).rejects.toThrow(
      'The Max graph sets steps and LoRA through params.speed',
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, speed: 'warp' }), 'textToVideo')).rejects.toThrow(
      /speed "warp" is not a choice\. Choices: pi-H3 4 steps .* \| MiniMax turbo LoRA \(8 steps\)/,
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, speed: 'pi-H3' }), 'textToVideo')).rejects.toThrow('is ambiguous');
    // v1.3.1 scales the 2x frames back to the Megapixels size: no more resolution than Off.
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, upscale: 'Steppe 2x on top' }), 'textToVideo')).rejects.toThrow(
      'gives no more resolution than "Off"',
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { '94:38.lora_name': 'x' } }), 'textToVideo')).rejects.toThrow(
      'must address a cs: tag',
    );
    await expect(comfy.buildPrompt(input({}, { ...QUALITY, node_inputs: { 'cs:mode.choice': 'Ripple' } }), 'textToVideo')).rejects.toThrow(
      'cannot change the mode',
    );
    await expect(comfy.buildPrompt(input({ durationSeconds: undefined }), 'textToVideo')).rejects.toThrow('needs durationSeconds');
    await expect(comfy.buildPrompt(input(), 'upscaleVideo')).rejects.toThrow('but the batch item asks for upscaleVideo');
    await expect(
      comfy.buildPrompt(input({ references: ['hero.png'], audio: 'vocal.wav' }), 'referenceToVideo', { indexedReferences: ['up/hero.png'] }),
    ).rejects.toThrow('or make the item a lipSync item');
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

  it('guide frames run Multiframe: keyframe and guide frames as pictures, each with its guide in both passes', async () => {
    const guideFrames = [
      { image: 'g1.png', atSeconds: 2 },
      { image: 'g2.png', atSeconds: 4 },
      { image: 'g3.png', atSeconds: 4.5 },
    ];
    for (const count of [1, 2, 3]) {
      const workflow = await comfy.buildPrompt(input({ references: ['start.png'], guideFrames: guideFrames.slice(0, count) }), 'imageToVideo', {
        start: 'up/start.png',
        guides: ['up/g1.png', 'up/g2.png', 'up/g3.png'].slice(0, count),
      });
      expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'Multiframe', index: 5 });
      expect(danglingLinks(workflow)).toEqual([]);
      for (const tag of ['cs_start_image', 'cs_end_image', 'cs_control_video']) expect(has(workflow, tag), tag).toBe(false);

      const pictures = ['up/start.png', 'up/g1.png', 'up/g2.png', 'up/g3.png'].slice(0, count + 1);
      const expected = [
        [0, 'up/start.png'],
        ...guideFrames.slice(0, count).map((frame, index) => [Math.round(frame.atSeconds * 24), `up/g${index + 1}.png`]),
      ];
      for (const pass of ['94:92:53', '94:311:53']) {
        const references = pictures.map((_, index) => {
          const [source] = workflow[pass]!.inputs[`ref_images.ref_image_${index}`] as [string, number];
          return workflow[source]!.inputs.image;
        });
        expect(references, pass).toEqual(pictures);
        expect(workflow[pass]!.inputs[`ref_images.ref_image_${count + 1}`]).toBeUndefined();
      }
      // The chain each pass hands to its Mode switch: main pass 94:92:66, sound pass 94:311:66.
      for (const [chosen, reference] of [
        ['94:92:66', '94:92:53'],
        ['94:311:66', '94:311:53'],
      ] as const) {
        expect(guideChain(workflow, chosen, reference), `${chosen} with ${count}`).toEqual(expected);
      }
      expect(Object.values(workflow).filter((node) => node.class_type === 'MiniMaxH3AddGuide' && !node.inputs.image && !/Last frames/.test(node._meta!.title!))).toEqual([]);
      for (const index of [0, 1, 2]) expect(has(workflow, `cs_guide_${index}`), `guide ${index}`).toBe(index < count);
    }
  });

  it('uploads the start frame and every guide frame of a Multiframe clip', async () => {
    const { root, files } = await inputFiles('start.png', 'g1.png', 'g2.png');
    const server = fakeServer();
    await server.provider.imageToVideo(
      input({
        references: [files['start.png']!],
        guideFrames: [
          { image: files['g1.png']!, atSeconds: 2 },
          { image: files['g2.png']!, atSeconds: 4 },
        ],
        outputDir: join(root, 'out'),
      }),
    );
    expect(server.uploads).toHaveLength(3);
    const [start, first, second] = ['start.png', 'g1.png', 'g2.png'].map((name) => server.uploaded(name));
    const prompt = server.submitted();
    expect(one(prompt, 'cs_guide_0').inputs.image).toBe(first);
    expect(one(prompt, 'cs_guide_1').inputs.image).toBe(second);
    expect(one(prompt, 'cs_ref_0').inputs.image).toBe(start);
  });

  it('refuses no or more than three guide frames and a second before the clip', async () => {
    const frame = { image: 'g.png', atSeconds: 1 };
    const build = (guideFrames: { image: string; atSeconds: number }[]) =>
      comfy.buildPrompt(input({ references: ['s.png'], guideFrames }), 'imageToVideo', {
        start: 'up/s.png',
        guides: guideFrames.map(() => 'up/g.png'),
      });
    await expect(build([])).rejects.toThrow('takes one to 3 guide frames, got 0');
    await expect(build([frame, frame, frame, frame])).rejects.toThrow('takes one to 3 guide frames, got 4');
    for (const atSeconds of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(build([{ ...frame, atSeconds }]), String(atSeconds)).rejects.toThrow('needs a second of 0 or more');
    }
  });

  it('a clip to continue runs Extend with it in the Video loader, its sound kept and no other input', async () => {
    for (const operation of ['textToVideo', 'imageToVideo'] as const) {
      const workflow = await comfy.buildPrompt(input({ extendVideo: '/p/shot-004.mp4', durationSeconds: 94 / 24 }), operation, {
        start: 'up/chain-frame.png',
        extend: 'up/shot-004.mp4',
      });
      expect(one(workflow, 'cs_mode').inputs).toMatchObject({ choice: 'Extend (continue a clip)', index: 7 });
      expect(one(workflow, 'cs_extend_video').inputs.file).toBe('up/shot-004.mp4');
      expect(one(workflow, 'cs_extend_sound').inputs.value).toBe(true);
      expect(one(workflow, 'cs_duration').inputs.value).toBe(94 / 24);
      for (const tag of INPUT_LOADERS.filter((tag) => tag !== 'cs_control_video')) expect(has(workflow, tag), tag).toBe(false);
      expect(danglingLinks(workflow)).toEqual([]);
    }
  });

  it('uploads the clip to continue and no start frame', async () => {
    const { root, files } = await inputFiles('start.png', 'shot-004.mp4');
    const server = fakeServer();
    await server.provider.imageToVideo(
      input({ references: [files['start.png']!], extendVideo: files['shot-004.mp4']!, outputDir: join(root, 'out') }),
    );
    expect(server.uploads.map((upload) => upload.content)).toEqual(['content of shot-004.mp4']);
    const prompt = server.submitted();
    expect(one(prompt, 'cs_extend_video').inputs.file).toBe(server.uploaded('shot-004.mp4'));
    expect(has(prompt, 'cs_start_image')).toBe(false);
  });

  const guided = { references: ['s.png'], guideFrames: [{ image: 'g.png', atSeconds: 2 }] };
  const guidedUploads = { start: 'up/s.png', guides: ['up/g.png'] };

  it('stops a graph without a tag the mode needs and names it', async () => {
    const graph = readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8');
    const { root } = await inputFiles();
    const without = async (tag: string) => {
      await writeFile(join(root, 'h3-max.json'), graph.replace(new RegExp(` ${tag}\\b`), ''));
      return new ComfyUIProvider({ workflowsDir: root });
    };
    for (const tag of ['cs:guide_0', 'cs:guide_1', 'cs:guide_2', 'cs:guide_at_0', 'cs:guide_at_2']) {
      const build = (await without(tag)).buildPrompt(input(guided), 'imageToVideo', guidedUploads);
      await expect(build, tag).rejects.toThrow(ConfigError);
      await expect((await without(tag)).buildPrompt(input(guided), 'imageToVideo', guidedUploads), tag).rejects.toThrow(tag);
    }
    for (const tag of ['cs:extend_video', 'cs:extend_sound']) {
      const build = (await without(tag)).buildPrompt(input({ extendVideo: 'c.mp4' }), 'textToVideo', { extend: 'up/c.mp4' });
      await expect(build, tag).rejects.toThrow(`node titled ${tag}`);
    }
    // A graph of another family has no Mode combo, so it runs neither mode.
    for (const extra of [guided, { references: ['s.png'], extendVideo: 'c.mp4' }]) {
      const build = comfy.buildPrompt(input({ ...extra, model: 'ltx-i2v' }, {}), 'imageToVideo', guidedUploads);
      await expect(build).rejects.toThrow(ConfigError);
      await expect(comfy.buildPrompt(input({ ...extra, model: 'ltx-i2v' }, {}), 'imageToVideo', guidedUploads)).rejects.toThrow(
        'has no node titled cs:mode',
      );
    }
  });

  it('refuses guide frames or a clip to continue together with another input it cannot run', async () => {
    const control = { video: '/p/c.mp4', type: 'pose' as const, strength: 1 };
    const uploads = { ...guidedUploads, extend: 'up/c.mp4', control: 'up/control.mp4' };
    const refused = (extra: Partial<ProviderInput>, operation: Parameters<typeof comfy.buildPrompt>[1] = 'imageToVideo') =>
      comfy.buildPrompt(input(extra), operation, uploads);
    await expect(refused({ ...guided, extendVideo: 'c.mp4' })).rejects.toThrow('guide frames take no clip to continue');
    await expect(refused({ ...guided, control })).rejects.toThrow('guide frames take no control video');
    await expect(refused({ extendVideo: 'c.mp4', control })).rejects.toThrow('a clip to continue takes no control video');
    for (const operation of ['textToVideo', 'firstLastFrameToVideo', 'referenceToVideo'] as const) {
      await expect(refused(guided, operation), operation).rejects.toThrow('takes guide frames only with imageToVideo');
    }
    for (const operation of ['firstLastFrameToVideo', 'referenceToVideo'] as const) {
      await expect(refused({ extendVideo: 'c.mp4' }, operation), operation).rejects.toThrow(
        'continues a clip only with textToVideo or imageToVideo',
      );
    }
  });

  it('keeps node_inputs off the nodes that guide frames, a clip to continue or a control video fill', async () => {
    const control = { video: '/p/c.mp4', type: 'pose' as const, strength: 1 };
    const cases: [Partial<ProviderInput>, Parameters<typeof comfy.buildPrompt>[1], string[]][] = [
      [guided, 'imageToVideo', ['cs:guide_0.image', 'cs:guide_at_0.value', 'cs:ref_0.image', 'cs:ref_1.image']],
      [{ extendVideo: 'c.mp4' }, 'textToVideo', ['cs:extend_video.file', 'cs:control_video.file', 'cs:extend_sound.value']],
      // One Video loader serves both, so either tag reaches the control video.
      [{ control }, 'textToVideo', ['cs:extend_video.file']],
    ];
    for (const [extra, operation, keys] of cases) {
      for (const key of keys) {
        const params = { ...QUALITY, node_inputs: { [key]: 'other' } };
        const build = comfy.buildPrompt(input(extra, params), operation, {
          ...guidedUploads,
          extend: 'up/c.mp4',
          control: 'up/control.mp4',
        });
        await expect(build, key).rejects.toThrow(`node_inputs "${key}" cannot change`);
      }
    }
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

  it('loads the Fun ControlNet Union 2.0 patch that doctor checks for (ADR 0073)', () => {
    const patch = H3_CONTROL_MODEL_FILES.patch.file;
    const max = parseWorkflow(readFileSync(join(WORKFLOWS, 'h3-max.json'), 'utf8'), 'h3-max');
    const files = Object.values(max).flatMap((node) => Object.values(node.inputs).filter((value) => typeof value === 'string'));
    expect(files).toContain(patch);
    expect(files.filter((value) => /fun_controlnet/.test(String(value)))).toEqual([patch]);
  });

  it('runs on the weights of params.weights: int8 as shipped, or the pruned-bf16 or bf16 files', async () => {
    const files = (workflow: ComfyWorkflow) =>
      Object.values(workflow).flatMap((node) => Object.values(node.inputs).filter((value): value is string => typeof value === 'string'));
    const shipped = files(await comfy.buildPrompt(input({}, { speed: 'Pika Flex' }), 'textToVideo'));
    expect(shipped).toContain('minimax_h3_fl2va_pruned_int8_convrot.safetensors');
    expect(files(await comfy.buildPrompt(input({}, { speed: 'Pika Flex', weights: 'int8' }), 'textToVideo'))).toEqual(shipped);
    const pruned = files(await comfy.buildPrompt(input({}, { speed: 'Pika Flex', weights: 'pruned-bf16' }), 'textToVideo'));
    expect(pruned).toEqual(
      expect.arrayContaining([
        'minimax_h3_fl2va_pruned_bf16.safetensors',
        'minimax_h3_ref2va_pruned_bf16.safetensors',
        'qwen3vl_32b_minimax_h3_int8_convrot.safetensors',
        'minimax_h3_video_vae_fp16.safetensors',
        'minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors',
      ]),
    );
    expect(pruned.filter((file) => /^minimax_h3_(fl2va|ref2va)_pruned_int8/.test(file))).toEqual([]);
    await expect(comfy.buildPrompt(input({}, { weights: 'fp4' }), 'textToVideo')).rejects.toThrow(
      'ComfyUI param weights must be one of int8, pruned-bf16, bf16, got "fp4".',
    );
  });
});
