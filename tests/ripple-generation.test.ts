// ST-244: a Ripple item – a clip, one edited frame and its second – runs in the MiniMax H3 Max workflow's Ripple mode.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { BatchSchema, projectTarget, runBatch } from '../packages/cli/src/generate.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { loadProject } from '../packages/core/src/index.ts';
import { nodesWithTitle, type ComfyWorkflow } from '../packages/providers/src/index.ts';

const media = mkdtempSync(join(tmpdir(), 'cs-ripple-media-'));
const temporary: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});
afterAll(() => rmSync(media, { recursive: true, force: true }));

/**
 * A small clip of `seconds` at 24 fps with a sound track of `soundSeconds` (default the same); `label` makes its
 * bytes its own.
 */
function clip(seconds: number, label: string, soundSeconds = seconds): Buffer {
  const out = join(media, `${label}.mp4`);
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=black:s=64x64:r=24:d=${seconds}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:d=${soundSeconds}`,
    '-c:v', 'libx264', '-c:a', 'aac', '-metadata', `comment=${label}`, out,
  ]);
  return readFileSync(out);
}

const EDITED = Buffer.from('edited frame bytes');

/** The name the server gave the upload of a file with this content. */
const uploaded = (content: Buffer, extension: string) =>
  `coreslopper/${createHash('sha256').update(content).digest('hex').slice(0, 16)}${extension}`;

/** The frames of a clip's picture and whether it has a sound track. */
function probe(bytes: Buffer): { frames: number; sound: boolean } {
  const path = join(media, `${randomUUID()}.mp4`);
  writeFileSync(path, bytes);
  const ffprobe = resolveBinary('ffprobe');
  const frames = execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', path]);
  const sound = execFileSync(ffprobe, ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path]);
  return { frames: Number(String(frames).trim()), sound: String(sound).trim() !== '' };
}

/**
 * A ComfyUI server double behind `fetch` that keeps the submitted workflows and uploads, and returns one clip: 124
 * frames, what the Ripple Clip node edits of a 5 s clip filled to the 17n+5 grid.
 */
function fakeComfy() {
  const prompts: ComfyWorkflow[] = [];
  const calls: string[] = [];
  const uploads = new Map<string, Buffer>();
  const answer = clip(124 / 24, `answer-${randomUUID()}`);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      uploads.set(`coreslopper/${file.name}`, Buffer.from(await file.arrayBuffer()));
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
    if (url.includes('/view?')) return new Response(new Uint8Array(answer));
    if (url.includes('/object_info/')) return Response.json({});
    throw new Error(`unexpected fetch ${url}`);
  });
  return { prompts, calls, uploads };
}

/** A copy of the demo project on comfyui with the video model `model`, the clip of shot-004 and an edited frame. */
async function project(model: string, source: Buffer) {
  const directory = mkdtempSync(join(tmpdir(), 'cs-ripple-'));
  temporary.push(directory);
  const root = join(directory, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (path) => !/\/(assets|renders|\.cache)(\/|$)/.test(path),
  });
  const config = join(root, 'project.yaml');
  writeFileSync(
    config,
    readFileSync(config, 'utf8').replace('  video: mock\n', '  video: comfyui\n') +
      `model_choice:\n  video:\n    provider: comfyui\n    model: ${model}\n`,
  );
  for (const [path, content] of [
    ['assets/clips/shot-004.mp4', source],
    ['assets/ripples/shot-004-edited.png', EDITED],
  ] as const) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return projectTarget(await loadProject(root));
}

/** The Ripple item of shot-004's clip with its edited frame at `second`. */
const rippleItem = (second: number) => ({
  id: 'ripple:shot-004-a2',
  operation: 'rippleVideo',
  role: 'video.ripple',
  video: 'assets/clips/shot-004.mp4',
  references: ['assets/ripples/shot-004-edited.png'],
  rippleAtSeconds: second,
  out: 'assets/clips/attempts/shot-004-a2.mp4',
});

const run = (target: Awaited<ReturnType<typeof project>>, second: number, extra: Record<string, unknown> = {}) =>
  runBatch(target, BatchSchema.parse([{ ...rippleItem(second), ...extra }]), { log: false, cacheKey: { test: randomUUID() } });

describe('Ripple generation', () => {
  it("ST-244: A Ripple item runs the Max workflow's Ripple mode", async () => {
    const comfy = fakeComfy();
    const source = clip(5, randomUUID());
    const target = await project('minimax-h3-max', source);
    const [done] = await run(target, 2);

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    expect(comfy.prompts).toHaveLength(1);
    const workflow = comfy.prompts[0]!;
    const tagged = (tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;
    expect(tagged('cs_mode').inputs.choice).toBe('Ripple (edit a clip)');
    expect(tagged('cs_upscale').inputs.choice).toMatch(/^Steppe 2x \(/);
    const rippleClip = tagged('cs_ripple_clip');
    expect(rippleClip.class_type).toBe('WN_RippleClip');
    expect(rippleClip.inputs).toMatchObject({ megapixels: 0.52, window_start: 0, duration: 124 / 24 });
    // The 120 frames of the clip are filled to the node's 17n+5 grid with the last frame, sound and all.
    expect(probe(comfy.uploads.get(String(rippleClip.inputs.video))!)).toEqual({ frames: 124, sound: true });
    expect(JSON.parse(String(rippleClip.inputs.markers))).toEqual([{ id: 1, frame: 48, edited: '', edited_at: null }]);
    // The spike's wiring: the graph reads the Ripple Clip's ripple, frames_to_edit and audio outputs.
    const clipId = nodesWithTitle(workflow, 'cs_ripple_clip')[0]!;
    expect(tagged('cs_ripple_in').inputs.on_true).toEqual([clipId, 1]);
    expect(tagged('cs_ripple_frames').inputs.on_true).toEqual([clipId, 0]);
    expect(tagged('cs_ripple_sound').inputs.on_true).toEqual([clipId, 3]);
    const apply = tagged('cs_ripple_apply');
    const editedLoader = workflow[(apply.inputs.edited_anchor_1 as [string, number])[0]]!;
    expect(editedLoader).toMatchObject({ class_type: 'LoadImage', inputs: { image: uploaded(EDITED, '.png') } });
    expect(done!.out).toBe(join(target.paths.root, 'assets/clips/attempts/shot-004-a2.mp4'));
    // The clip keeps its length: what the node edited is cut back to the clip's 120 frames.
    expect(probe(readFileSync(done!.out!))).toEqual({ frames: 120, sound: true });
  });

  it('sends a clip on the 17n+5 grid as it is, and files what comes back', async () => {
    const comfy = fakeComfy();
    const source = clip(124 / 24, randomUUID());
    const target = await project('minimax-h3-max', source);
    const [done] = await run(target, 2);

    const workflow = comfy.prompts[0]!;
    const rippleClip = workflow[nodesWithTitle(workflow, 'cs_ripple_clip')[0]!]!;
    expect(rippleClip.inputs.video).toBe(uploaded(source, '.mp4'));
    expect(probe(readFileSync(done!.out!)).frames).toBe(124);
  });

  it('ST-244: A clip longer than 243 frames is refused', async () => {
    const comfy = fakeComfy();
    const target = await project('minimax-h3-max', clip(12, randomUUID()));
    await expect(run(target, 2)).rejects.toThrow('ripple: the clip is 12.0 s; Ripple edits at most 243 frames (10.1 s)');
    expect(comfy.calls).toEqual([]);
  });

  it('ST-244: An edited frame outside the clip is refused', async () => {
    const comfy = fakeComfy();
    const target = await project('minimax-h3-max', clip(5, randomUUID()));
    await expect(run(target, 6)).rejects.toThrow('ripple: the edited frame at 6.0 s lies outside the 5.0 s clip');
    expect(comfy.calls).toEqual([]);
  });

  it('counts the clip by the frames of its picture, not by a sound track that runs past it', async () => {
    const comfy = fakeComfy();
    const target = await project('minimax-h3-max', clip(5, randomUUID(), 6));
    await expect(run(target, 5.5)).rejects.toThrow('ripple: the edited frame at 5.5 s lies outside the 5.0 s clip');
    expect(comfy.calls).toEqual([]);
  });

  it('refuses node_inputs that would change the Ripple Clip or the edited frame', async () => {
    fakeComfy();
    const target = await project('minimax-h3-max', clip(5, randomUUID()));
    for (const key of ['cs:ripple_clip.markers', 'cs:ripple_edit.image']) {
      await expect(run(target, 2, { params: { node_inputs: { [key]: 'x' } } })).rejects.toThrow('cannot change');
    }
  });

  it('ST-244: A Ripple item runs on the Max workflow whatever the clip model', async () => {
    const comfy = fakeComfy();
    const target = await project('minimax-h3', clip(5, randomUUID()));
    const [done] = await run(target, 2);

    expect(done!.resolved).toMatchObject({ provider: 'comfyui', model: 'h3-max' });
    const workflow = comfy.prompts[0]!;
    expect(workflow[nodesWithTitle(workflow, 'cs_mode')[0]!]!.inputs.choice).toBe('Ripple (edit a clip)');
  });
});
