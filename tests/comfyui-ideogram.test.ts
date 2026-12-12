import { afterEach, describe, expect, it } from 'vitest';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ComfyUIProvider,
  inspectWorkflow,
  parseWorkflow,
  type ComfyWorkflow,
  type FetchLike,
} from '../packages/providers/src/index.ts';

// Ideogram 4.6 Dev: the shipped exports fit their operations, and an edit with extra references wires them into
// both cs_references nodes (Magic Prompt counts images.image1…, ReferenceMultiLatent images.image0…) in one order.
// The quality graphs carry their defaults in the file (24 steps; edit: Snapback off): catalog and item
// params merge shallowly, so an item's own node_inputs must not drop them.

const WORKFLOWS = join(__dirname, '..', 'comfyui', 'workflows');
const temporary: string[] = [];

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function shipped(name: string): Promise<ComfyWorkflow> {
  return parseWorkflow(await readFile(join(WORKFLOWS, `${name}.json`), 'utf8'), name);
}

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-ideogram-'));
  temporary.push(root);
  const dir = join(root, 'workflows');
  await mkdir(dir, { recursive: true });
  for (const name of ['ideogram-t2i', 'ideogram-edit']) await copyFile(join(WORKFLOWS, `${name}.json`), join(dir, `${name}.json`));
  const images = await Promise.all(
    ['edit-me', 'second', 'third'].map(async (name) => {
      const path = join(root, `${name}.png`);
      await writeFile(path, name);
      return path;
    }),
  );
  return { root, dir, images };
}

function server() {
  let prompt: ComfyWorkflow | undefined;
  let polls = 0;
  const fetchImpl: FetchLike = async (url, init) => {
    // No model list: the model-file check is skipped.
    if (url.includes('/object_info/')) return Response.json({});
    if (url.endsWith('/upload/image')) {
      const form = init?.body as FormData;
      const file = form.get('image') as File;
      return Response.json({ name: file.name, subfolder: String(form.get('subfolder')), type: 'input' });
    }
    if (url.endsWith('/prompt')) {
      prompt = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      return Response.json({ prompt_id: 'ideogram1', number: 1, node_errors: {} });
    }
    if (url.includes('/history/')) {
      polls += 1;
      if (polls < 2) return Response.json({});
      return Response.json({
        ideogram1: {
          status: { status_str: 'success', completed: true, messages: [] },
          outputs: { '18': { images: [{ filename: 'ideogram_00001_.png', subfolder: '', type: 'output' }] } },
        },
      });
    }
    if (url.includes('/view?')) return new Response(Buffer.from('fake-png'), { headers: { 'content-type': 'image/png' } });
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, submitted: () => prompt! };
}

function provider(dir: string, fake: ReturnType<typeof server>): ComfyUIProvider {
  return new ComfyUIProvider({ baseUrl: 'http://comfy.test:8188/', workflowsDir: dir, fetchImpl: fake.fetchImpl, pollIntervalMs: 1 });
}

describe('Ideogram 4.6 workflows', () => {
  it('ideogram-t2i is an image workflow for generateImage without warnings', async () => {
    const inspection = inspectWorkflow(await shipped('ideogram-t2i'));
    expect(inspection.kind).toBe('image');
    expect(inspection.operations).toEqual(['generateImage']);
    expect(inspection.warnings).toEqual([]);
  });

  it('ideogram-edit is an image workflow for editImage with two cs_references nodes', async () => {
    const inspection = inspectWorkflow(await shipped('ideogram-edit'));
    expect(inspection.kind).toBe('image');
    expect(inspection.operations).toEqual(['editImage']);
    expect(inspection.titles.references).toEqual(['7', '59']);
    expect(inspection.warnings).toEqual([]);
  });

  it('text to image sets the aspect, the catalog size params and Magic Prompt off', async () => {
    const { dir, root } = await setup();
    const fake = server();
    await provider(dir, fake).generateImage({
      model: 'ideogram-t2i',
      prompt: 'a poster that reads NIGHT SHIFT',
      seed: 7,
      width: 1080,
      height: 1920,
      params: { megapixels: 2, size_multiple: 32, node_inputs: { '6.value': false } },
      outputDir: join(root, 'out'),
    });
    const prompt = fake.submitted();
    expect(prompt['5']!.inputs.value).toBe('a poster that reads NIGHT SHIFT');
    expect(prompt['11']!.inputs.noise_seed).toBe(7);
    expect(prompt['16']!.inputs).toMatchObject({ aspect_ratio: '9:16 (Portrait Widescreen)', megapixels: 2, multiple: 32 });
    expect(prompt['6']!.inputs.value).toBe(false);
    // The Magic Prompt seed stays fixed so its caption is cached.
    expect(prompt['7']!.inputs.seed).toBe(42);
  });

  it('an edit wires extra references into both cs_references nodes in the same order', async () => {
    const { dir, root, images } = await setup();
    const fake = server();
    const result = await provider(dir, fake).editImage({
      model: 'ideogram-edit',
      prompt: 'put the hat from image 2 and the scarf from image 3 on the person',
      references: images,
      seed: 3,
      outputDir: join(root, 'out'),
    });
    const prompt = fake.submitted();
    expect(prompt['55']!.inputs.image).toMatch(/^coreslopper\//);
    expect(prompt['5']!.inputs.value).toBe('put the hat from image 2 and the scarf from image 3 on the person');
    expect(prompt['11']!.inputs.noise_seed).toBe(3);

    // The image to edit keeps its slot in both nodes.
    expect(prompt['7']!.inputs['images.image1']).toEqual(['55', 0]);
    expect(prompt['59']!.inputs['images.image0']).toEqual(['56', 0]);
    // Extra references continue each node's own count with the same loaders.
    const magic = ['images.image2', 'images.image3'].map((slot) => prompt['7']!.inputs[slot]);
    const latent = ['images.image1', 'images.image2'].map((slot) => prompt['59']!.inputs[slot]);
    expect(magic).toEqual([['ref_2', 0], ['ref_3', 0]]);
    expect(latent).toEqual(magic);
    expect(prompt['ref_2']!.inputs.image).not.toBe(prompt['ref_3']!.inputs.image);
    expect(Object.keys(prompt['7']!.inputs).filter((name) => name.startsWith('images.'))).toHaveLength(3);
    expect(Object.keys(prompt['59']!.inputs).filter((name) => name.startsWith('images.'))).toHaveLength(3);
    expect(result.files[0]!.endsWith('.png')).toBe(true);
  });
});

describe('Ideogram 4.6 quality workflows', () => {
  it('ideogram-t2i-quality is the t2i graph at 24 steps', async () => {
    const workflow = await shipped('ideogram-t2i-quality');
    const inspection = inspectWorkflow(workflow);
    expect(inspection.operations).toEqual(['generateImage']);
    expect(inspection.warnings).toEqual([]);
    expect(workflow['15']!.inputs.steps).toBe(24);
  });

  it('ideogram-edit-quality runs 24 steps with Magic Prompt on and Snapback off by default', async () => {
    const workflow = await shipped('ideogram-edit-quality');
    const inspection = inspectWorkflow(workflow);
    expect(inspection.operations).toEqual(['editImage']);
    expect(inspection.titles.references).toEqual(['7', '59']);
    expect(inspection.warnings).toEqual([]);
    expect(workflow['15']!.inputs.steps).toBe(24);
    expect(workflow['6']!.inputs.value).toBe(true);
    // The save node reads the switch; Snapback runs only when 62.value is true.
    expect(workflow['62']!.inputs.value).toBe(false);
    expect(workflow['63']!.inputs).toMatchObject({ switch: ['62', 0], on_false: ['14', 0], on_true: ['61', 0] });
    expect(workflow['18']!.inputs.images).toEqual(['63', 0]);
  });

});
