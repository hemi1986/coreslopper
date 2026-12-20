// ST-237: a chained clip on a MiniMax H3 Max model continues the clip it chains from (the graph's Extend mode).
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { BatchSchema, projectTarget, runBatch } from '../packages/cli/src/generate.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { addToQueue, runQueue, type QueueItemInput } from '../packages/cli/src/queue.ts';
import { loadProject, type LoadedProject } from '../packages/core/src/index.ts';
import { nodesWithTitle, type ComfyWorkflow } from '../packages/providers/src/index.ts';

const media = mkdtempSync(join(tmpdir(), 'cs-extend-media-'));
const temporary: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});
afterAll(() => rmSync(media, { recursive: true, force: true }));

/** Frames of the clip the server double returns: what MiniMax H3 renders for 3 s after the 22 frames of Extend. */
const GENERATED_FRAMES = 107;

/**
 * The generated clip: frame n (from 0) has the luma 16 + 2n, and its sound is silent but for a tone from 0.5 s after
 * frame 22 starts.
 */
let generated: Buffer;
let keyframe: Buffer;
beforeAll(() => {
  const ffmpeg = resolveBinary('ffmpeg');
  const clip = join(media, 'generated.mp4');
  const tone = 22 / 24 + 0.5;
  execFileSync(ffmpeg, [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', "color=c=black:s=64x64:r=24,format=yuv420p,geq=lum='16+2*N':cb=128:cr=128",
    '-f', 'lavfi', '-i', `aevalsrc='if(between(t,${tone},${tone + 0.1}),0.8*sin(2*PI*1000*t),0)':s=48000`,
    '-frames:v', String(GENERATED_FRAMES), '-t', String(GENERATED_FRAMES / 24),
    '-c:v', 'libx264', '-crf', '10', '-c:a', 'aac', '-b:a', '192k', clip,
  ]);
  generated = readFileSync(clip);
  const png = join(media, 'keyframe.png');
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=gray:s=256x144', '-frames:v', '1', png]);
  keyframe = readFileSync(png);
});

/** The mean luma of every frame of a clip. */
function lumas(clip: string): number[] {
  const raw = execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-i', clip, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const size = 64 * 64;
  return Array.from({ length: raw.length / size }, (_, frame) => {
    let sum = 0;
    for (const value of raw.subarray(frame * size, (frame + 1) * size)) sum += value;
    return sum / size;
  });
}

/** The second at which a clip's sound first gets loud. */
function toneAt(clip: string): number {
  const raw = execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-i', clip, '-f', 's16le', '-ac', '1', '-ar', '48000', '-']);
  for (let index = 0; index < raw.length / 2; index += 1) {
    if (Math.abs(raw.readInt16LE(index * 2)) > 8000) return index / 48000;
  }
  return Number.NaN;
}

/** A ComfyUI server double behind `fetch` that keeps the submitted workflows and returns the generated clip. */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: file.name, subfolder: 'coreslopper' });
    }
    if (url.endsWith('/prompt')) {
      prompts.push((JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt);
      return Response.json({ prompt_id: 'p0000000001' });
    }
    if (url.includes('/history/')) {
      const output = nodesWithTitle(prompts.at(-1)!, 'cs_output')[0]!;
      const outputs = { [output]: { images: [{ filename: 'clip.mp4', subfolder: 'video', type: 'output' }] } };
      return Response.json({ p0000000001: { status: { status_str: 'success', completed: true }, outputs } });
    }
    if (url.includes('/view?')) return new Response(new Uint8Array(generated));
    if (url.includes('/object_info/')) return Response.json({});
    throw new Error(`unexpected fetch ${url}`);
  });
  return { prompts };
}

/** The name the server gave the upload of a file with this content. */
const uploaded = (content: string | Buffer, extension: string) =>
  `coreslopper/${createHash('sha256').update(content).digest('hex').slice(0, 16)}${extension}`;

/** A small filed clip, with a sound track unless `sound` is false; `label` makes its bytes its own. */
function filedClip(label: string, { sound = true } = {}): Buffer {
  const clip = join(media, 'filed.mp4');
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=24',
    ...(sound ? ['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-c:a', 'aac'] : []),
    '-t', '0.25', '-c:v', 'libx264', '-metadata', `comment=${label}`, clip,
  ]);
  return readFileSync(clip);
}

/** A copy of the demo project on a local video model, with the clip of shot-004 filed. */
async function project(model: string, predecessor = filedClip('the clip of shot-004')): Promise<LoadedProject> {
  const directory = mkdtempSync(join(tmpdir(), 'cs-extend-'));
  temporary.push(directory);
  const root = join(directory, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
  });
  const config = join(root, 'project.yaml');
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace('  video: mock\n', '  video: comfyui\n') +
      `model_choice:\n  video:\n    provider: comfyui\n    model: ${model}\n`,
  );
  file(root, 'assets/clips/shot-004.mp4', predecessor);
  return loadProject(root);
}

function file(root: string, path: string, content: string | Buffer): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const CHAIN_FRAME = 'assets/keyframes/chain/shot-005-start.png';

/** The chained clip item of shot-005, as the queue holds it. */
const chained = (extra: Record<string, unknown> = {}): QueueItemInput => ({
  id: 'clip:shot-005',
  out: 'assets/clips/shot-005.mp4',
  chainFrom: 'clip:shot-004',
  operation: 'imageToVideo',
  role: 'video.image_to_video.quality',
  references: [CHAIN_FRAME],
  durationSeconds: 3,
  seed: 2005,
  ...extra,
});

/** Run the queue on the real generate path; returns the queue log. */
async function run(loaded: LoadedProject): Promise<string[]> {
  const log: string[] = [];
  const result = await runQueue(loaded.paths.root, {
    tries: 1,
    deps: {
      lastFrame: async (_clip, output) => file(dirname(output), output.slice(dirname(output).length + 1), keyframe),
      log: (line) => log.push(line),
      // The fake server's clips are 64x64: their size says nothing about the model (queue run's size check).
      clipSize: () => undefined,
    },
  });
  expect(result.errors, log.join('\n')).toEqual([]);
  return log;
}

describe('continued clip generation', () => {
  it('ST-237: A chained clip on a Max model continues its predecessor', async () => {
    const comfy = fakeComfy();
    const predecessor = filedClip(randomUUID());
    const loaded = await project('minimax-h3-max', predecessor);
    addToQueue(loaded, [chained({ prompt: 'She walks on.' })]);
    await run(loaded);

    expect(comfy.prompts).toHaveLength(1);
    const workflow = comfy.prompts[0]!;
    const tagged = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;
    expect(tagged('cs_mode').inputs.choice).toBe('Extend (continue a clip)');
    expect(tagged('cs_extend_video').inputs.file).toBe(uploaded(predecessor, '.mp4'));
    // The graph takes seconds and rounds round(seconds × 24) up to 17n+5 frames.
    expect(Math.round((tagged('cs_duration').inputs.value as number) * 24)).toBe(107);

    const filed = join(loaded.paths.root, 'assets/clips/shot-005.mp4');
    const source = lumas(join(media, 'generated.mp4'));
    const clip = lumas(filed);
    expect(clip).toHaveLength(85);
    // Frame 23 of the generated clip is index 22; its neighbours are two luma steps away.
    expect(Math.abs(clip[0]! - source[22]!)).toBeLessThan(1);
    expect(Math.abs(clip[84]! - source[106]!)).toBeLessThan(1);
    // The tone starts 0.5 s after generated frame 23.
    expect(toneAt(filed)).toBeGreaterThan(0.47);
    expect(toneAt(filed)).toBeLessThan(0.53);
  });

  it('ST-237: A clip too long to extend chains from the last frame', async () => {
    const comfy = fakeComfy();
    const loaded = await project('minimax-h3-max');
    const prompt = `She walks on, ${randomUUID()}.`;
    addToQueue(loaded, [chained({ prompt, durationSeconds: 9.5 })]);
    const log = await run(loaded);

    expect(comfy.prompts).toHaveLength(1);
    const workflow = comfy.prompts[0]!;
    const tagged = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;
    expect(tagged('cs_mode').inputs.choice).toBe('I2V (first frame)');
    expect(tagged('cs_start_image').inputs.image).toBe(uploaded(keyframe, '.png'));
    expect(tagged('cs_duration').inputs.value).toBe(9.5);
    expect(log.join('\n')).toContain(
      'clip:shot-005: 9.5 s plus the 22 frames of Extend exceed 10 s; chained from the last frame',
    );
    expect(lumas(join(loaded.paths.root, 'assets/clips/shot-005.mp4'))).toHaveLength(GENERATED_FRAMES);
  });

  it('ST-237: A replaced predecessor is a new generation', async () => {
    const comfy = fakeComfy();
    const loaded = await project('minimax-h3-max');
    const item = chained({ prompt: `She walks on, ${randomUUID()}.` });
    const again = async () => {
      addToQueue(loaded, [item], { replace: true });
      await run(loaded);
    };

    await again();
    // The unchanged item is served from the cache, so a miss below is the new attempt's doing.
    await again();
    expect(comfy.prompts).toHaveLength(1);

    // A new attempt of shot-004 is filed. Its last frame stays the same here, so only the clip itself differs.
    const attempt = filedClip('a new attempt of shot-004');
    file(loaded.paths.root, 'assets/clips/shot-004.mp4', attempt);
    await again();

    expect(comfy.prompts).toHaveLength(2);
    const workflow = comfy.prompts[1]!;
    expect(workflow[nodesWithTitle(workflow, 'cs_extend_video')[0]!]!.inputs.file).toBe(uploaded(attempt, '.mp4'));
    const manifest = readFileSync(loaded.paths.manifest, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(manifest.map((line) => line.cached)).toEqual([false, true, false]);
  });

  it('ST-237: Another model chains from the last frame as before', async () => {
    const comfy = fakeComfy();
    const loaded = await project('minimax-h3-pika');
    // The text is new on every run, so the shared generation cache never answers for the server.
    const fl2va = { shots: [`The shot begins exactly on Picture 1. She walks on, ${randomUUID()}.`], soundscape: 'Rain.' };
    addToQueue(loaded, [chained({ fl2va })]);
    await run(loaded);

    expect(comfy.prompts).toHaveLength(1);
    const workflow = comfy.prompts[0]!;
    expect(nodesWithTitle(workflow, 'cs_mode')).toEqual([]);
    expect(workflow[nodesWithTitle(workflow, 'cs_start_image')[0]!]!.inputs.image).toBe(uploaded(keyframe, '.png'));
    expect(lumas(join(loaded.paths.root, 'assets/clips/shot-005.mp4'))).toHaveLength(GENERATED_FRAMES);
    const manifest = readFileSync(loaded.paths.manifest, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(manifest.at(-1)).toMatchObject({ operation: 'imageToVideo', references: [CHAIN_FRAME] });
  });

  it('chains a clip from the last frame when its predecessor has no sound for Extend', async () => {
    const comfy = fakeComfy();
    const loaded = await project('minimax-h3-max', filedClip('silent', { sound: false }));
    addToQueue(loaded, [chained({ prompt: `She walks on, ${randomUUID()}.` })]);
    const log = await run(loaded);

    expect(comfy.prompts).toHaveLength(1);
    const workflow = comfy.prompts[0]!;
    const tagged = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;
    expect(tagged('cs_mode').inputs.choice).toBe('I2V (first frame)');
    expect(tagged('cs_start_image').inputs.image).toBe(uploaded(keyframe, '.png'));
    expect(tagged('cs_duration').inputs.value).toBe(3);
    expect(log.join('\n')).toContain(
      'clip:shot-005: the clip to continue has no sound, which Extend needs; chained from the last frame',
    );
    expect(lumas(join(loaded.paths.root, 'assets/clips/shot-005.mp4'))).toHaveLength(GENERATED_FRAMES);
  });

  /** A dry run of one chained item on MiniMax H3 Max, as `generate` takes it. */
  async function dryRun(extra: Record<string, unknown>) {
    const loaded = await project('minimax-h3-max');
    file(loaded.paths.root, CHAIN_FRAME, keyframe);
    file(loaded.paths.root, 'assets/keyframes/end.png', keyframe);
    const { id, out: _out, chainFrom: _from, ...item } = chained({ prompt: 'She walks on.', ...extra });
    const batch = BatchSchema.parse([{ ...item, id, chainClip: 'assets/clips/shot-004.mp4' }]);
    const [done] = await runBatch(projectTarget(loaded), batch, { dryRun: true, log: false });
    return done!.resolved;
  }

  it('generates the shortest H3 length that holds the clip after the overlap, up to the longest clip', async () => {
    // 3.55 s are 86 started frames: 108 with the overlap, so 124 and not the 107 that would hold 85.
    expect((await dryRun({ durationSeconds: 3.55 })).extend?.frames).toBe(124);
    // 218 frames plus 22 are the 240 of the longest clip; one more started frame is over it.
    expect((await dryRun({ durationSeconds: 218 / 24 })).extend?.frames).toBe(243);
    const over = await dryRun({ durationSeconds: 218.5 / 24 });
    expect(over.extend).toBeUndefined();
    expect(over.durationSeconds).toBe(218.5 / 24);
  });

  it('chains a first and last frame clip from the last frame, since Extend reads no end frame', async () => {
    const resolved = await dryRun({
      operation: 'firstLastFrameToVideo',
      role: 'video.first_last_frame',
      references: [CHAIN_FRAME, 'assets/keyframes/end.png'],
    });
    expect(resolved.extend).toBeUndefined();
    expect(resolved.notes).toContain(
      'clip:shot-005: Extend takes no firstLastFrameToVideo item; chained from the last frame',
    );
  });

  it('writes a continued clip\'s h3 prompt without the keyframe alignment line', async () => {
    const h3 = { shots: [{ text: 'She walks on.' }], soundscape: 'Rain.' };
    const resolved = await dryRun({ prompt: undefined, h3 });
    expect(resolved.extend).toBeDefined();
    expect(resolved.prompt).toContain('She walks on.');
    expect(resolved.prompt).not.toContain('<Picture 1>');
  });

  it('refuses a clip to continue that is missing or no file, and guide frames on a chained item', async () => {
    const guideFrames = [{ image: 'assets/keyframes/end.png', atSeconds: 2 }];
    await expect(dryRun({ guideFrames })).rejects.toThrow(
      'clip:shot-005: an item with guide frames continues no clip; drop its guide frames or its chaining',
    );
    const loaded = await project('minimax-h3-max');
    file(loaded.paths.root, CHAIN_FRAME, keyframe);
    const { id, out: _out, chainFrom: _from, ...item } = chained({ prompt: 'She walks on.' });
    for (const chainClip of ['assets/clips/missing.mp4', 'assets/clips']) {
      const batch = BatchSchema.parse([{ ...item, id, chainClip }]);
      await expect(runBatch(projectTarget(loaded), batch, { dryRun: true, log: false })).rejects.toThrow(
        `clip:shot-005: Missing clip to continue: ${join(loaded.paths.root, chainClip)}`,
      );
    }
    file(loaded.paths.root, 'assets/clips/broken.mp4', 'no video at all');
    const broken = BatchSchema.parse([{ ...item, id, chainClip: 'assets/clips/broken.mp4' }]);
    await expect(runBatch(projectTarget(loaded), broken, { dryRun: true, log: false })).rejects.toThrow(
      `clip:shot-005: Cannot read the clip to continue: ${join(loaded.paths.root, 'assets/clips/broken.mp4')}`,
    );
  });
});
