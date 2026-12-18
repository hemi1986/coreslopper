// ST-236: an item with guide frames runs on MiniMax H3 Max in the graph's Multiframe mode.
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BatchSchema, runBatch, type BatchTarget } from '../packages/cli/src/generate.ts';
import {
  ComfyUIProvider,
  nodesWithTitle,
  type ComfyWorkflow,
  type FetchLike,
  type Provider,
  type ProviderKind,
} from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A ComfyUI server double that keeps the submitted workflows and returns one video. */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push(url);
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: file.name, subfolder: 'coreslopper' });
    }
    if (url.endsWith('/prompt')) {
      prompts.push((JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt);
      return Response.json({ prompt_id: 'p0000000001' });
    }
    if (url.includes('/history/')) {
      const outputs = { '82': { images: [{ filename: 'clip.mp4', subfolder: 'video', type: 'output' }] } };
      return Response.json({ p0000000001: { status: { status_str: 'success', completed: true }, outputs } });
    }
    if (url.includes('/view?')) return new Response('mp4');
    if (url.includes('/object_info/')) return Response.json({});
    throw new Error(`unexpected fetch ${url}`);
  };
  let providers = 0;
  const providerFactory = (_kind: ProviderKind): Provider => {
    providers += 1;
    return new ComfyUIProvider({ fetchImpl, pollIntervalMs: 1 });
  };
  return { providerFactory, prompts, calls, providersBuilt: () => providers };
}

const IMAGES = {
  'shot-004.png': 'keyframe bytes',
  'shot-004.guide-1.png': 'first guide bytes',
  'shot-004.guide-2.png': 'second guide bytes',
};

/** A project on comfyui with the shot's keyframe and two guide frame images. */
function project(model = 'minimax-h3-max'): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-guides-'));
  temporary.push(root);
  mkdirSync(join(root, 'assets', 'keyframes'), { recursive: true });
  for (const [name, content] of Object.entries(IMAGES)) writeFileSync(join(root, 'assets', 'keyframes', name), content);
  return {
    label: 'project',
    config: {
      providers: { image: 'comfyui', video: 'comfyui' },
      models: {},
      formats: { master: { id: '16x9', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice: { video: { provider: 'comfyui', model } },
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

/** A reference-form H3 prompt that defines `<Picture 1>` to `<Picture n>`. */
function refPrompt(pictures: number) {
  return {
    subjects: ['the singer in <Picture 1>, with a red coat.'],
    pictures: Array.from({ length: pictures }, (_, index) => ({
      picture: index + 1,
      text: index === 0 ? 'the first frame of [Shot 1].' : `guide frame ${index} of [Shot 1].`,
    })),
    summary: { tasks: ['keyframe completion'], text: 'The singer crosses the roof.' },
    retention: [{ subject: 1, marker: 'fully_preserved', shots: [1], text: 'face and coat.' }],
    shots: [{ text: 'The singer crosses the roof as the camera follows.' }],
    soundscape: 'Wind over the roof.',
  };
}

const clipItem = (seconds: number[], extra: Record<string, unknown> = {}) => ({
  operation: 'imageToVideo',
  role: 'video.image_to_video.quality',
  id: 'clip:shot-004',
  out: 'assets/clips/shot-004.mp4',
  references: ['assets/keyframes/shot-004.png'],
  guideFrames: seconds.map((atSeconds, index) => ({ image: `assets/keyframes/shot-004.guide-${index + 1}.png`, atSeconds })),
  h3: refPrompt(seconds.length + 1),
  durationSeconds: 5,
  seed: 2004,
  ...extra,
});

/** The name the server gave the upload of a file with this content. */
const uploaded = (content: string) => `coreslopper/${createHash('sha256').update(content).digest('hex').slice(0, 16)}.png`;

/** The guides a pass runs, first to last, as [frame, image]: from the Mode switch back to the pass's reference node. */
function guideChain(workflow: ComfyWorkflow, chosen: string, reference: string): [number, unknown][] {
  const source = (value: unknown) => (value as [string, number])[0];
  const chain: [number, unknown][] = [];
  let id = source(workflow[chosen]!.inputs.on_true);
  while (id !== reference) {
    const guide = workflow[id]!;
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

describe('guide frame generation', () => {
  it('ST-236: An item with guide frames runs in the Multiframe mode', async () => {
    const comfy = fakeComfy();
    const target = project();
    const [done] = await runBatch(target, BatchSchema.parse([clipItem([2, 4])]), {
      log: false,
      providerFactory: comfy.providerFactory,
      cacheKey: { test: randomUUID() },
    });

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(done!.resolved.notes).toContain(
      'guide frames: Multiframe · keyframe at frame 0, guide frames at frames 48, 96 · 124 frames',
    );
    const workflow = comfy.prompts[0]!;
    const tagged = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;
    expect(tagged('cs_mode').inputs.choice).toBe('Multiframe');
    // The graph rounds 5 s up to 124 frames itself.
    expect(tagged('cs_duration').inputs.value).toBe(5);
    expect(tagged('cs_prompt').inputs.value).toContain('<Picture 3> is guide frame 2 of [Shot 1].');
    for (const [chosen, reference] of [
      ['94:92:66', '94:92:53'],
      ['94:311:66', '94:311:53'],
    ] as const) {
      expect(guideChain(workflow, chosen, reference), chosen).toEqual([
        [0, uploaded('keyframe bytes')],
        [48, uploaded('first guide bytes')],
        [96, uploaded('second guide bytes')],
      ]);
    }
    expect(done!.out).toBe(join(target.paths.root, 'assets/clips/shot-004.mp4'));
    expect(existsSync(done!.out!)).toBe(true);
  });

  it('ST-236: A model without the Multiframe mode refuses the item', async () => {
    const comfy = fakeComfy();
    const target = project('minimax-h3-pika');
    await expect(
      runBatch(target, BatchSchema.parse([clipItem([2], { h3: undefined, prompt: 'The singer crosses the roof.' })]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow('clip:shot-004: comfyui/minimax-h3-pika takes no guide frames; pick a MiniMax H3 Max model');
    expect(comfy.providersBuilt()).toBe(0);
    expect(comfy.calls).toEqual([]);
  });

  it('ST-236: A guide frame beyond the clip is refused', async () => {
    const comfy = fakeComfy();
    const target = project();
    await expect(
      runBatch(target, BatchSchema.parse([clipItem([3.5], { durationSeconds: 3 })]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey: { test: randomUUID() },
      }),
    ).rejects.toThrow("clip:shot-004: guide frame 1 at 3.5 s lies beyond the clip's 73 frames");
    expect(comfy.providersBuilt()).toBe(0);
    expect(comfy.calls).toEqual([]);
  });

  it('ST-236: A changed guide frame is a new generation', async () => {
    const comfy = fakeComfy();
    const target = project();
    const cacheKey = { test: randomUUID() };
    const run = async (seconds: number) => {
      const [done] = await runBatch(target, BatchSchema.parse([clipItem([seconds])]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey,
      });
      return done!.result!;
    };

    const first = await run(2);
    // The unchanged item is served from the cache, so a miss below is the change's doing.
    expect(await run(2)).toMatchObject({ cached: true, hash: first.hash });

    const image = join(target.paths.root, 'assets/keyframes/shot-004.guide-1.png');
    writeFileSync(image, 'another guide image');
    const otherImage = await run(2);
    expect(otherImage.cached).toBe(false);
    expect(otherImage.hash).not.toBe(first.hash);

    writeFileSync(image, IMAGES['shot-004.guide-1.png']);
    const otherSecond = await run(2.5);
    expect(otherSecond.cached).toBe(false);
    expect(otherSecond.hash).not.toBe(first.hash);
  });

  it('refuses an H3 prompt that does not define the keyframe and every guide frame as a picture', async () => {
    const dryRun = (h3: unknown) =>
      runBatch(project(), BatchSchema.parse([clipItem([2, 4], { h3 })]), { dryRun: true, log: false });
    await expect(dryRun(refPrompt(2))).rejects.toThrow(
      'comfyui/minimax-h3-max: <Picture 3> is not defined under "pictures"; define the keyframe as <Picture 1> and guide frame n as <Picture n+1>.',
    );
    const { pictures: _pictures, ...withoutPictures } = refPrompt(3);
    await expect(dryRun(withoutPictures)).rejects.toThrow('<Picture 1> is not defined under "pictures"');
    await expect(dryRun(refPrompt(4))).rejects.toThrow('defines <Picture 4>, but the item has 3 image reference(s)');
    await expect(
      dryRun({ shots: [{ text: 'The singer crosses the roof.' }], soundscape: 'Wind.' }),
    ).rejects.toThrow('takes the reference form of the h3 prompt here');
  });

  it('refuses a guide frame item the Multiframe mode would drop an input of, before any call', async () => {
    const comfy = fakeComfy();
    const target = project();
    writeFileSync(join(target.paths.root, 'assets', 'vocal.wav'), 'wav');
    mkdirSync(join(target.paths.root, 'assets', 'keyframes', 'folder.png'));
    const run = (extra: Record<string, unknown>, seconds = [2]) =>
      runBatch(target, BatchSchema.parse([clipItem(seconds, { h3: undefined, prompt: 'She sings.', ...extra })]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey: { test: randomUUID() },
      });
    const keyframe = 'assets/keyframes/shot-004.png';

    await expect(run({ references: [keyframe, keyframe] })).rejects.toThrow(
      'clip:shot-004: an item with guide frames takes one reference, its keyframe; got 2',
    );
    await expect(run({ audio: 'assets/vocal.wav' })).rejects.toThrow('clip:shot-004: an item with guide frames takes no audio');
    await expect(run({ operation: 'referenceToVideo', role: 'video.reference_to_video' })).rejects.toThrow(
      'clip:shot-004: guide frames need an imageToVideo item; referenceToVideo takes no guide frames',
    );
    for (const image of ['assets/keyframes/missing.png', 'assets/keyframes/folder.png']) {
      await expect(run({ guideFrames: [{ image, atSeconds: 2 }] })).rejects.toThrow(
        `clip:shot-004: Missing guide frame image: ${join(target.paths.root, image)}`,
      );
    }
    expect(() => BatchSchema.parse([clipItem([1, 2, 3, 4])])).toThrow('at most three guide frames');
    expect(comfy.providersBuilt()).toBe(0);
    expect(comfy.calls).toEqual([]);
  });

  it('refuses a guide frame on the keyframe\'s frame or on another guide frame\'s frame, before any call', async () => {
    const comfy = fakeComfy();
    const target = project();
    const run = (seconds: number[]) =>
      runBatch(target, BatchSchema.parse([clipItem(seconds)]), {
        log: false,
        providerFactory: comfy.providerFactory,
        cacheKey: { test: randomUUID() },
      });

    // 0.02 s is 0.48 frames, which rounds to the keyframe's frame 0.
    for (const atSeconds of [0, 0.02]) {
      await expect(run([atSeconds])).rejects.toThrow(
        `clip:shot-004: guide frame 1 at ${atSeconds} s falls on frame 0, which the keyframe anchors`,
      );
    }
    // 2 s and 2.01 s both round to frame 48. Guide frames that do not follow each other are compared too.
    writeFileSync(join(target.paths.root, 'assets/keyframes/shot-004.guide-3.png'), 'third guide bytes');
    await expect(run([2, 2.01])).rejects.toThrow('clip:shot-004: guide frame 2 at 2.01 s falls on frame 48, which guide frame 1 anchors');
    await expect(run([2, 4, 2])).rejects.toThrow('clip:shot-004: guide frame 3 at 2 s falls on frame 48, which guide frame 1 anchors');
    expect(comfy.providersBuilt()).toBe(0);
    expect(comfy.calls).toEqual([]);

    // Neighbouring frames are each their own: 1/24 s is frame 1.
    await expect(runBatch(target, BatchSchema.parse([clipItem([1 / 24, 2 / 24])]), { dryRun: true, log: false })).resolves.toHaveLength(1);
  });

  it('takes a guide frame on the last frame of the clip and refuses the frame after it', async () => {
    const target = project();
    const dryRun = (seconds: number[]) =>
      runBatch(target, BatchSchema.parse([clipItem(seconds, { durationSeconds: 3 })]), { dryRun: true, log: false });
    // 73 frames are the frames 0 to 72: 3 s is frame 72.
    await expect(dryRun([3])).resolves.toHaveLength(1);
    await expect(dryRun([1, 73 / 24])).rejects.toThrow("guide frame 2 at 3.0416666666666665 s lies beyond the clip's 73 frames");
  });
});
