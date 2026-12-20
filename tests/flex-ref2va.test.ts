import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  FLEX_NO_MUSIC,
  checkFlexPrompt,
  flexSections,
  renderFlexPrompt,
  type FlexPromptInput,
} from '@coreslopper/core';
import {
  ComfyUIProvider,
  inspectWorkflow,
  nodesWithTitle,
  parseWorkflow,
  type ComfyWorkflow,
  type FetchLike,
} from '../packages/providers/src/index.ts';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.js';

/** The shipped plain MiniMax H3 reference-to-video graph: the adapter wires its references by title. */
const WORKFLOW = 'h3-ref2va.json';
const workflowText = readFileSync(join(__dirname, '..', 'comfyui', 'workflows', WORKFLOW), 'utf8');
const original = (): ComfyWorkflow => parseWorkflow(workflowText, WORKFLOW);

/** A Flex prompt as a model card's example reads: two pictures, three subjects, and a score. */
const examplePrompt = [
  'subject_definitions:\n' +
    '<Subject 1> is the station exterior in <Picture 2>. Reference role: form and material anchor. Features to follow ' +
    'exactly: a wide white saucer-shaped upper hull with a lit yellow-orange window band around the rim.\n' +
    '<Subject 2> is the pilot in <Picture 1>. Reference role: identity and gear anchor. Features to follow exactly: a ' +
    'dark matte flight helmet with a wide glossy black visor and one thin orange glowing ring. Do not carry over the ' +
    'light grey studio background of <Picture 1>.\n' +
    '<Subject 3> is the station interior, invented to match <Subject 1>: a dark hangar bay with ribbed white-metal walls.',
  'summary:\n[reference generation] A five-second single continuous shot: the station of <Picture 2> hangs in orbit, ' +
    'the camera travels inside and reveals the pilot of <Picture 1> on the catwalk. One move, no cut.',
  'retention_analysis:\n' +
    '<Subject 1> (appears in [Shot 1]): fully_preserved - saucer hull, panel seams, yellow-orange rim band.\n' +
    '<Subject 2> (appears at the end of [Shot 1]): fully_preserved - helmet silhouette, glossy visor, the orange ring.\n' +
    '<Subject 3> (appears at the end of [Shot 1]): attribute_transfer - the ribbed white-metal language of <Subject 1> ' +
    'is carried inside; the bay layout itself is new.\n' +
    '<Picture 1> background: weak_reference only - its light grey studio backdrop is discarded entirely.',
  'detailed_description:\n' +
    'Refined retro-futurist cinematography in a single unbroken move, deep blacks, fine grain and no lens flares.\n\n' +
    '[Shot 1] Wide establishing frame: the station of <Subject 1> hangs in the black. The camera pushes in with small ' +
    'amplitude at slow speed, straight toward the saucer rim.\n\n' +
    'At about one and a half seconds a rectangular bay mouth opens in the rim, and the interior lights of <Subject 3> ' +
    'come up in rows.\n\n' +
    'At about three seconds the camera is inside, gliding down the hangar, and comes to rest at about four and a half ' +
    'seconds, framing <Subject 2> on the catwalk in three-quarter profile.',
  'overall_soundscape:\nDeep vacuum silence outside, then pressurised air rushing past the lens and distant bulkhead clanks.',
  'non_diegetic_music:\nA slow retro synthwave pad that holds one low chord through the exterior.',
].join('\n\n');
/** The example with the score replaced by the house rule. */
const fixedExample = examplePrompt.replace(/non_diegetic_music:\n[\s\S]*$/, `non_diegetic_music:\n${FLEX_NO_MUSIC}`);

const flex: FlexPromptInput = {
  subjects: [
    {
      is: 'the pilot',
      picture: 1,
      role: 'identity and gear anchor',
      features: 'a dark matte helmet with a glossy black visor and one orange ring',
      avoid: 'the light grey studio background of <Picture 1>',
    },
    { is: 'the hangar, invented to match <Subject 1>: ribbed white metal and orange strip lights' },
  ],
  summary: 'A five-second single shot: the camera glides down the hangar to the pilot.',
  retention: [
    { subject: 1, appears: '[Shot 1]', label: 'fully_preserved', note: 'helmet, visor, orange ring' },
    { subject: 2, appears: '[Shot 1]', label: 'attribute_transfer', note: 'the orange of the visor becomes the strip lights' },
  ],
  backgrounds: [{ picture: 1, label: 'weak_reference', note: 'its grey backdrop is discarded' }],
  style: 'Retro-futurist cinematography, one unbroken move, deep blacks.',
  shots: [
    [
      'The camera glides down <Subject 2> at chest height.',
      'At about three seconds it comes to rest on <Subject 1>, who turns their head toward the lens.',
    ],
  ],
  soundscape: 'Hangar hum, distant clanks, a suit hiss. A radio on the catwalk plays a faint old pop song.',
};

describe('Flex prompt schema', () => {
  it('accepts the example once non_diegetic_music is "none"', () => {
    expect(() => checkFlexPrompt(fixedExample, 2)).not.toThrow();
  });

  it('rejects the example as is: it asks for a synthwave score', () => {
    expect(() => checkFlexPrompt(examplePrompt, 2)).toThrow(/non_diegetic_music must be exactly/);
  });

  it('requires a reference image for every <Picture N> and names every reference', () => {
    expect(() => checkFlexPrompt(fixedExample, 1)).toThrow(/<Picture 2> has no reference image/);
    expect(() => checkFlexPrompt(fixedExample, 3)).toThrow(/reference 3 is never named/);
  });

  it('checks section order, retention labels, shots, and time marks', () => {
    const swapped = fixedExample.replace('summary:', 'tmp:').replace('retention_analysis:', 'summary:').replace('tmp:', 'retention_analysis:');
    expect(() => checkFlexPrompt(swapped, 2)).toThrow(/out of order/);
    expect(() => checkFlexPrompt(fixedExample.replace('fully_preserved', 'kept'), 2)).toThrow(/without a label/);
    expect(() => checkFlexPrompt(fixedExample.replace('[Shot 1]', '[Scene]').replaceAll('[Shot 1]', '[Scene]'), 2)).toThrow(
      /no \[Shot N\] block/,
    );
    expect(() => checkFlexPrompt(fixedExample.replaceAll(/at about/gi, 'around'), 2)).toThrow(/time marks/);
    const decimal = fixedExample.replaceAll(/at about [^.\n]*?seconds?/gi, 'at about 1.5 seconds');
    expect(decimal).toContain('at about 1.5 seconds');
    expect(() => checkFlexPrompt(decimal, 2)).not.toThrow();
  });

  it('renders a structured prompt in schema order with the fixed music line', () => {
    const text = renderFlexPrompt(flex);
    expect(flexSections(text).map((section) => section.name)).toEqual([
      'subject_definitions',
      'summary',
      'retention_analysis',
      'detailed_description',
      'overall_soundscape',
      'non_diegetic_music',
    ]);
    expect(text).toContain('<Subject 1> is the pilot in <Picture 1>. Reference role: identity and gear anchor.');
    expect(text).toContain('[reference generation] A five-second');
    expect(text).toContain('<Picture 1> background: weak_reference only - its grey backdrop is discarded.');
    expect(text).toContain('[Shot 1] The camera glides');
    // Music inside the scene stays in the soundscape; the score line is always "none".
    expect(text).toContain('A radio on the catwalk plays');
    expect(text.endsWith(`non_diegetic_music:\n${FLEX_NO_MUSIC}`)).toBe(true);
  });
});

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function setup(workflow: ComfyWorkflow = original()) {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-ref2va-'));
  temporary.push(root);
  const dir = join(root, 'workflows');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, WORKFLOW), JSON.stringify(workflow));
  const refs = await Promise.all(
    Array.from({ length: 9 }, async (_, index) => {
      const path = join(root, `ref${index}.png`);
      await writeFile(path, `ref-${index}`);
      return path;
    }),
  );
  return { dir, refs };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function fakeServer() {
  let prompt: ComfyWorkflow | undefined;
  const uploads: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    if (url.endsWith('/upload/image')) {
      const form = init?.body as FormData;
      const file = form.get('image') as File;
      uploads.push(file.name);
      return json({ name: file.name, subfolder: String(form.get('subfolder')), type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompt = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      return json({ prompt_id: 'ref2va000000001', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      return json({
        ref2va000000001: {
          status: { status_str: 'success', completed: true },
          outputs: { '92': { images: [{ filename: 'clip.mp4', subfolder: 'video', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('mp4'), { status: 200 });
    if (url.includes('/object_info/')) return json({});
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, uploads, submitted: () => prompt! };
}

function input(refs: string[], extra: Record<string, unknown> = {}) {
  return {
    model: 'h3-ref2va',
    prompt: fixedExample,
    references: refs,
    seed: 42,
    width: 1920,
    height: 1080,
    durationSeconds: 3.2,
    params: { megapixels: 0.9 },
    outputDir: '/tmp/unused',
    idempotencyKey: 'abcdef0123456789ffff',
    ...extra,
  };
}

/** Reference inputs of the MiniMax node, in order, and the LoadImage they come from. */
function referenceWiring(workflow: ComfyWorkflow): [string, string, string][] {
  const consumer = Object.values(workflow).find((node) => node.class_type === 'MiniMaxH3ReferenceToVideo')!;
  return Object.entries(consumer.inputs)
    .filter(([name]) => name.startsWith('ref_images.'))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, link]) => {
      const source = workflow[(link as [string, number])[0]]!;
      return [name, source._meta!.title!, String(source.inputs.image)];
    });
}

describe('reference-to-video in the ComfyUI adapter', () => {
  it('is found by its cs: tags and fits referenceToVideo only', () => {
    const inspection = inspectWorkflow(original());
    expect(inspection.operations).toEqual(['referenceToVideo']);
    expect(inspection.referenceSlots).toBe(2);
    expect(Object.keys(inspection.titles)).toEqual(expect.arrayContaining(['duration', 'output', 'prompt', 'resolution', 'seed']));
  });

  it('treats cs: and cs_ as the same tag', () => {
    const workflow = original();
    expect(nodesWithTitle(workflow, 'cs_prompt')).toEqual(nodesWithTitle(workflow, 'cs:prompt'));
    expect(nodesWithTitle(workflow, 'cs_resolution')).toEqual(nodesWithTitle(workflow, 'cs:aspect'));
  });

  it.each([
    [1, ['ref_images.ref_image_0']],
    [2, ['ref_images.ref_image_0', 'ref_images.ref_image_1']],
    [3, ['ref_images.ref_image_0', 'ref_images.ref_image_1', 'ref_images.ref_image_2']],
  ])('wires %i reference image(s) by title and link', async (count, slots) => {
    const { dir, refs } = await setup();
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    const images = refs.slice(0, count).map((_, index) => `coreslopper/r${index}.png`);
    const workflow = await comfy.buildPrompt(input(refs.slice(0, count)), 'referenceToVideo', { indexedReferences: images });
    const wiring = referenceWiring(workflow);
    expect(wiring.map(([name]) => name)).toEqual(slots);
    expect(wiring.map(([, title]) => title)).toEqual(images.map((_, index) => `cs:ref_${index}`));
    expect(wiring.map(([, , image]) => image)).toEqual(images);
    expect(Object.values(workflow).filter((node) => node.class_type === 'LoadImage')).toHaveLength(count);
  });

  it('sets aspect, size, seed, duration, and the output prefix', async () => {
    const { dir, refs } = await setup();
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    const workflow = await comfy.buildPrompt(input(refs.slice(0, 2), { width: 1080, height: 1920 }), 'referenceToVideo', {
      indexedReferences: ['a.png', 'b.png'],
    });
    const byTitle = (title: string) => workflow[nodesWithTitle(workflow, title)[0]!]!.inputs;
    expect(byTitle('cs:aspect')).toMatchObject({ aspect_ratio: '9:16 (Portrait Widescreen)', megapixels: 0.9, multiple: 32 });
    expect(byTitle('cs:seed').noise_seed).toBe(42);
    expect(byTitle('cs:duration').value).toBe(3.2);
    expect(byTitle('cs:prompt').value).toBe(fixedExample);
    expect(byTitle('cs:output').filename_prefix).toBe('coreslopper/h3-ref2va/abcdef0123456789');
  });

  it('names added reference nodes ref_N, so a cs_ref_N key never addresses them by ID', async () => {
    const { dir, refs } = await setup();
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    const workflow = await comfy.buildPrompt(input(refs.slice(0, 3)), 'referenceToVideo', {
      indexedReferences: ['a.png', 'b.png', 'c.png'],
    });
    expect(workflow['ref_2']).toMatchObject({ _meta: { title: 'cs:ref_2' }, inputs: { image: 'c.png' } });
    expect(Object.keys(workflow).filter((id) => id.startsWith('cs_ref_'))).toEqual([]);
  });

  it.each(['cs:aspect', 'cs:seed', 'cs:duration', 'cs:prompt', 'cs:output', 'cs:ref_0'])(
    'stops with a ConfigError when %s is missing',
    async (tag) => {
      const changed = original();
      changed[nodesWithTitle(changed, tag)[0]!]!._meta = { title: 'untitled' };
      const { dir, refs } = await setup(changed);
      const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
      await expect(
        comfy.buildPrompt(input(refs.slice(0, 1)), 'referenceToVideo', { indexedReferences: ['a.png'] }),
      ).rejects.toThrow(new RegExp(`has no node titled ${tag}\\b`));
    },
  );

  it('takes 4 references by default and at most 9', async () => {
    const { dir, refs } = await setup();
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    const names = (n: number) => ({ indexedReferences: refs.slice(0, n).map((_, i) => `r${i}.png`) });
    await expect(comfy.buildPrompt(input(refs.slice(0, 5)), 'referenceToVideo', names(5))).rejects.toThrow(
      /takes 4 by default.*hard limit 9/,
    );
    const nine = await comfy.buildPrompt(
      input(refs, { params: { max_references: 9 } }),
      'referenceToVideo',
      names(9),
    );
    expect(referenceWiring(nine)).toHaveLength(9);
    await expect(
      comfy.buildPrompt(input(refs, { params: { max_references: 10 } }), 'referenceToVideo', names(9)),
    ).rejects.toThrow(/from 1 to 9/);
  });

  it('rejects audio references and node-ID patches', async () => {
    const { dir, refs } = await setup();
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    const uploads = { indexedReferences: ['a.png'] };
    await expect(comfy.buildPrompt(input(refs.slice(0, 1), { audio: '/x.wav' }), 'referenceToVideo', uploads)).rejects.toThrow(
      /no audio reference/,
    );
    await expect(
      comfy.buildPrompt(input(refs.slice(0, 1), { params: { node_inputs: { '123.sampler_name': 'euler' } } }), 'referenceToVideo', uploads),
    ).rejects.toThrow(/must address a cs: tag/);
  });

  it('refuses a standalone Pika H3 Flex graph and names the Max model that runs the LoRA', async () => {
    // Such a graph samples on seven manual sigmas; coreslopper ships none any more.
    const pika = original();
    pika['900'] = { class_type: 'ManualSigmas', inputs: { sigmas: '1.0, 0.8, 0.0' }, _meta: { title: 'ManualSigmas' } };
    const { dir, refs } = await setup(pika);
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: fakeServer().fetchImpl });
    await expect(
      comfy.buildPrompt(input(refs.slice(0, 1)), 'referenceToVideo', { indexedReferences: ['a.png'] }),
    ).rejects.toThrow(/standalone Pika H3 Flex graph.*comfyui \/ minimax-h3-max \(preset pika\)/);
  });

  it('uploads every reference through /upload/image and queues the wired graph', async () => {
    const { dir, refs } = await setup();
    const server = fakeServer();
    const outputDir = await mkdtemp(join(tmpdir(), 'coreslopper-ref2va-out-'));
    temporary.push(outputDir);
    const comfy = new ComfyUIProvider({ workflowsDir: dir, fetchImpl: server.fetchImpl, pollIntervalMs: 1 });
    const output = await comfy.referenceToVideo({ ...input(refs.slice(0, 3)), outputDir });
    expect(server.uploads).toHaveLength(3);
    // Uploads are named by content hash; the wiring keeps references[k] on cs:ref_k.
    const hashed = [0, 1, 2].map((index) => `coreslopper/${createHash('sha256').update(`ref-${index}`).digest('hex').slice(0, 16)}.png`);
    expect(referenceWiring(server.submitted()).map(([, , image]) => image)).toEqual(hashed);
    expect(output.files).toHaveLength(1);
  });
});

function target(
  kind: 'music-video' | 'episode',
  master = { id: '16x9', width: 1920, height: 1080 },
  choice?: Record<string, unknown>,
): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-ref2va-'));
  for (let index = 0; index < 3; index += 1) writeFileSync(join(root, `ref${index}.png`), '');
  return {
    label: 'project',
    config: {
      kind,
      providers: { image: 'topview', video: 'topview' },
      // Topview has no reference-to-video model, so the item runs locally, on the local default.
      ...(choice ? { model_choice: choice } : {}),
      models: {},
      formats: { master },
      batch_cap_usd: undefined,
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

describe('referenceToVideo batch items', () => {
  const item = { operation: 'referenceToVideo', role: 'video.reference_to_video', references: ['ref0.png'], durationSeconds: 5, flex };

  it('renders "flex" into the prompt and always runs locally', async () => {
    const batch = BatchSchema.parse([item]);
    expect(batch[0]!.prompt).toContain(`non_diegetic_music:\n${FLEX_NO_MUSIC}`);
    const [entry] = await runBatch(target('music-video'), batch, { dryRun: true, log: false });
    // The local default is the Max graph on its pika preset: the Pika Flex LoRA at about 1 MP, no sound pass.
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
  });

  it('runs a pick of the earlier id minimax-h3-pika on the Max graph, on the same preset', async () => {
    const earlier = target('music-video', undefined, { reference_to_video: { provider: 'comfyui', model: 'minimax-h3-pika' } });
    const [entry] = await runBatch(earlier, BatchSchema.parse([item]), { dryRun: true, log: false });
    expect(entry?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(entry?.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 0.92, better_sound: false });
  });

  it('a bench target that pins the Max model by its id or an earlier id runs it on that preset', async () => {
    const pinned = (choice: Record<string, unknown>, model: string) => {
      const chosen = target('music-video', undefined, choice);
      chosen.config = { ...chosen.config, pin: { model } } as BatchTarget['config'];
      return runBatch(chosen, BatchSchema.parse([item]), { dryRun: true, log: false });
    };
    // The earlier id names the pika preset, whatever preset the project runs the model on.
    const turbo = { reference_to_video: { provider: 'comfyui', model: 'minimax-h3-max', preset: 'turbo' } };
    const [earlier] = await pinned(turbo, 'minimax-h3-pika');
    expect(earlier?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(earlier?.resolved.params).toMatchObject({ speed: 'Pika Flex', upscale: 'Off', megapixels: 0.92, better_sound: false });
    // The id alone names the default preset.
    const [byId] = await pinned({ reference_to_video: { provider: 'comfyui', model: 'minimax-h3' } }, 'minimax-h3-max');
    expect(byId?.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(byId?.resolved.params).toMatchObject({ speed: 'Pika Flex', megapixels: 0.92 });
  });

  it('refuses "flex" on a plain MiniMax H3 model and names the model that takes it', async () => {
    const plain = target('music-video', undefined, { reference_to_video: { provider: 'comfyui', model: 'minimax-h3' } });
    await expect(runBatch(plain, BatchSchema.parse([item]), { dryRun: true, log: false })).rejects.toThrow(
      /gives "flex", which only the Max graph takes \(comfyui \/ minimax-h3-max\)/,
    );
  });

  it('takes the aspect from the master format, not the project kind', async () => {
    const batch = BatchSchema.parse([item]);
    // A 16:9 episode and a 9:16 episode both render in their master aspect.
    await expect(runBatch(target('episode'), batch, { dryRun: true, log: false })).resolves.toHaveLength(1);
    const vertical = target('episode', { id: '9x16', width: 1080, height: 1920 });
    await expect(runBatch(vertical, batch, { dryRun: true, log: false })).resolves.toHaveLength(1);
    const square = target('music-video', { id: '1x1', width: 1080, height: 1080 });
    await expect(runBatch(square, batch, { dryRun: true, log: false })).rejects.toThrow(
      /renders 16:9 or 9:16, but formats.master is 1080x1080/,
    );
    const portraitItem = BatchSchema.parse([{ ...item, width: 1080, height: 1920 }]);
    await expect(runBatch(target('episode'), portraitItem, { dryRun: true, log: false })).rejects.toThrow(
      /renders the master format's 16:9, but the item asks for 1080x1920/,
    );
  });

  it('rejects audio, too many images, both prompt kinds, and a prompt that misses a picture', async () => {
    expect(() => BatchSchema.parse([{ ...item, audio: 'a.wav' }])).toThrow(/no audio reference/);
    expect(() => BatchSchema.parse([{ ...item, references: Array(10).fill('ref0.png') }])).toThrow(/1 to 9/);
    expect(() => BatchSchema.parse([{ ...item, prompt: 'x' }])).toThrow(/exactly one of/);
    const untimed = BatchSchema.parse([{ ...item, durationSeconds: undefined }]);
    await expect(runBatch(target('music-video'), untimed, { dryRun: true, log: false })).rejects.toThrow(/needs durationSeconds/);
    const twoRefs = BatchSchema.parse([{ ...item, references: ['ref0.png', 'ref1.png'] }]);
    await expect(runBatch(target('music-video'), twoRefs, { dryRun: true, log: false })).rejects.toThrow(
      /reference 2 is never named/,
    );
  });
});
