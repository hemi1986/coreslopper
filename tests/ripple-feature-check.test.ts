/**
 * ST-248: the closing check of feature ripple. A filed clip goes from one edited frame through `ripple`, the art
 * director and `--replace` into the 16:9 render, in a sandbox workspace on comfyui/minimax-h3-max with the provider
 * answered by a ComfyUI stand-in behind `fetch`, without keys or a GPU. The Remotion renderer is stubbed with a tiny
 * ffmpeg clip so the project render runs without a browser.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify } from 'yaml';
import { nodesWithTitle, type ComfyWorkflow } from '../packages/providers/src/index.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { reviewImage } from '../packages/cli/src/review-image.ts';
import { rippleClip } from '../packages/cli/src/ripple.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { MediaLayer } from '../packages/remotion/src/components/MediaLayer.tsx';
import type { VideoProps } from '../packages/remotion/src/types.ts';
import { inWorkspace, localMotionWorkspace, type KitWorkspace } from './helpers/local-motion-workspace.ts';

const { renderer, videos } = vi.hoisted(() => ({
  renderer: { media: [] as Record<string, unknown>[], serveUrl: '' },
  videos: [] as Record<string, unknown>[],
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async () => renderer.serveUrl,
}));

vi.mock('@remotion/renderer', () => ({
  selectComposition: async (options: Record<string, unknown>) => {
    const props = options.inputProps as { durationInFrames?: number; width?: number; height?: number; fps?: number };
    return {
      id: String(options.id),
      durationInFrames: props.durationInFrames ?? 90,
      width: props.width ?? 1920,
      height: props.height ?? 1080,
      fps: props.fps ?? 30,
    };
  },
  renderMedia: async (options: Record<string, unknown>) => {
    renderer.media.push(options);
    const props = options.inputProps as { pass?: string; project?: unknown };
    if (props.project !== undefined && options.outputLocation) {
      execFileSync(resolveBinary('ffmpeg'), [
        '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x36:r=30:d=0.2',
        '-pix_fmt', 'yuv420p', '-c:v', 'libx264', String(options.outputLocation),
      ]);
    } else {
      await writeFile(String(options.outputLocation), `rendered ${props.pass ?? 'video'} video`);
    }
  },
  renderStill: async () => undefined,
}));

vi.mock('remotion', () => ({
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  Img: () => null,
  OffthreadVideo: (props: Record<string, unknown>) => {
    videos.push(props);
    return null;
  },
  interpolate: (value: number) => value,
  random: () => 0.5,
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => 0,
  useVideoConfig: () => ({ durationInFrames: 90, fps: 30 }),
}));

/** An 8-second timing of one section "scene". */
const TIMING = {
  version: 1,
  audio: { path: 'audio/song.wav', duration: 8, sampleRate: 48_000 },
  bpm: 120,
  beats: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  downbeats: [0, 2, 4, 6, 8],
  onsets: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  energy: { hop: 512, fps: 10, values: [0.5] },
  sections: [{ id: 'scene', label: 'Scene', start: 0, end: 8, confidence: 1, sources: ['fixture'] }],
  lines: [],
  meta: { generator: 'test' },
};

const time = (seconds: number) => ({ type: 'time', seconds });

/** shot-004 (5 s) and shot-005 (3 s), two filed AI clips. */
const STORYBOARD = {
  version: 1,
  shots: [
    {
      id: 'shot-004',
      section: 'scene',
      start: time(0),
      end: time(5),
      source: 'ai-clip',
      description: 'A woman in a raincoat crosses a rainy street.',
      prompts: { keyframe: 'A woman in a grey raincoat on a rainy street.', video: 'She crosses the street.' },
      asset: 'assets/clips/shot-004.mp4',
      refs: { style: [], characters: [] },
    },
    {
      id: 'shot-005',
      section: 'scene',
      start: time(5),
      end: time(8),
      source: 'ai-clip',
      description: 'She reaches the other side.',
      prompts: { keyframe: 'The woman on the pavement.', video: 'She steps onto the pavement.' },
      asset: 'assets/clips/shot-005.mp4',
      refs: { style: [], characters: [] },
    },
  ],
};

const CHANGE = 'her raincoat is red';

const media = await mkdtemp(join(tmpdir(), 'cs-st248-media-'));
const workspaces: string[] = [];

afterAll(async () => {
  await rm(media, { recursive: true, force: true });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (renderer.serveUrl) await rm(renderer.serveUrl, { recursive: true, force: true });
  for (const root of workspaces.splice(0)) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  renderer.media.length = 0;
  videos.length = 0;
  renderer.serveUrl = await mkdtemp(join(tmpdir(), 'cs-st248-serve-'));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

/** A 64x36 clip of `frames` frames at 24 fps with sound, whose picture is `colour`. */
function clip(frames: number, colour: string): Buffer {
  const path = join(media, 'clip.mp4');
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=${colour}:s=64x36:r=24`,
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-frames:v', String(frames), '-t', String(frames / 24),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path,
  ]);
  return readFileSync(path);
}

/** The frames of a clip's picture. */
function frameCount(path: string): number {
  return Number(
    execFileSync(resolveBinary('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', path])
      .toString()
      .trim(),
  );
}

/** The mean RGB of a clip's first frame. */
function firstColour(path: string): number[] {
  const raw = execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-i', path, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
  return [raw[0]!, raw[1]!, raw[2]!];
}

/** The red PNG the stand-in returns for the frame's edit. */
function editedImage(): Buffer {
  const png = join(media, 'edited.png');
  execFileSync(resolveBinary('ffmpeg'), ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x36', '-frames:v', '1', png]);
  return readFileSync(png);
}

/**
 * A ComfyUI server stand-in behind `fetch`: it keeps every submitted workflow and every upload, and answers the Max
 * graph (tagged `cs_mode`) with a red clip of the 124 frames the Ripple Clip node edits of a 5 s clip, and an image
 * workflow with a red PNG.
 */
function standIn() {
  const prompts: ComfyWorkflow[] = [];
  const uploads = new Map<string, Buffer>();
  let answer: Buffer = Buffer.alloc(0);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      uploads.set(`coreslopper/${file.name}`, Buffer.from(await file.arrayBuffer()));
      return Response.json({ name: file.name, subfolder: 'coreslopper' });
    }
    if (url.endsWith('/prompt')) {
      const workflow = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      prompts.push(workflow);
      answer = nodesWithTitle(workflow, 'cs_mode').length > 0 ? clip(124, 'red') : editedImage();
      return Response.json({ prompt_id: `p${String(prompts.length).padStart(10, '0')}` });
    }
    if (url.includes('/history/')) {
      const id = url.split('/history/')[1]!;
      const workflow = prompts.at(-1)!;
      const video = nodesWithTitle(workflow, 'cs_mode').length > 0;
      const output = nodesWithTitle(workflow, 'cs_output')[0]!;
      const file = video
        ? { filename: 'clip.mp4', subfolder: 'video', type: 'output' }
        : { filename: 'image.png', subfolder: '', type: 'output' };
      return Response.json({ [id]: { status: { status_str: 'success', completed: true }, outputs: { [output]: { images: [file] } } } });
    }
    if (url.includes('/view?')) return new Response(new Uint8Array(answer));
    if (url.includes('/object_info/')) return Response.json({});
    throw new Error(`unexpected fetch ${url}`);
  });
  const video = () => prompts.find((workflow) => nodesWithTitle(workflow, 'cs_mode').length > 0)!;
  const image = () => prompts.find((workflow) => nodesWithTitle(workflow, 'cs_mode').length === 0)!;
  return { prompts, uploads, video, image };
}

/** The name the stand-in gave the upload of a file with this content. */
const uploaded = (content: Buffer, extension: string) =>
  `coreslopper/${createHash('sha256').update(content).digest('hex').slice(0, 16)}${extension}`;

/** The node a workflow tags with `tag`. */
const tagged = (workflow: ComfyWorkflow, tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!;

/** A fresh sandbox workspace: the demo music video on comfyui/minimax-h3-max with the filed grey clips of both shots. */
async function sandbox(): Promise<KitWorkspace> {
  const target = await localMotionWorkspace();
  workspaces.push(target.root);
  await mkdir(join(target.projectDir, 'assets', 'clips'), { recursive: true });
  // The workspace ships the ComfyUI workflows next to its projects, as `dev:workspace` copies them.
  await cp(join(process.cwd(), 'comfyui', 'workflows'), join(target.root, 'comfyui', 'workflows'), { recursive: true });
  await writeFile(join(target.projectDir, 'timing.json'), `${JSON.stringify(TIMING, null, 2)}\n`);
  await writeFile(join(target.projectDir, 'storyboard.yaml'), stringify(STORYBOARD));
  await writeFile(join(target.projectDir, 'assets', 'clips', 'shot-004.mp4'), clip(120, 'gray'));
  await writeFile(join(target.projectDir, 'assets', 'clips', 'shot-005.mp4'), clip(72, 'gray'));
  const config = join(target.projectDir, 'project.yaml');
  await writeFile(
    config,
    (await readFile(config, 'utf8'))
      .replace('  image: mock\n', '  image: comfyui\n')
      .replace('  video: mock\n', '  video: comfyui\n')
      .replace('models: {}\n', 'models: {}\nmodel_choice:\n  video:\n    provider: comfyui\n    model: minimax-h3-max\n'),
  );
  return target;
}

/** The agent's ripple of shot-004's clip at second 2. */
const ripple = (target: KitWorkspace, replace = false) =>
  rippleClip(target.projectDir, {
    clip: join(target.projectDir, 'assets', 'clips', 'shot-004.mp4'),
    at: 2,
    prompt: CHANGE,
    subject: 'shot-004',
    replace,
  });

/** The 16:9 render's props and the shot's media layer as Remotion would draw it. */
async function render16x9(target: KitWorkspace, shotId: string) {
  const output = await renderProject({ projectDir: target.projectDir, format: '16x9' });
  expect(existsSync(output)).toBe(true);
  const finalCall = renderer.media.find((call) => (call.inputProps as { project?: unknown }).project !== undefined)!;
  const props = finalCall.inputProps as VideoProps;
  const shot = props.shots.find((candidate) => candidate.id === shotId)!;
  videos.length = 0;
  renderToStaticMarkup(
    createElement(MediaLayer, {
      asset: shot.asset,
      clipIn: shot.clipIn,
      style: props.style,
      width: props.width,
      height: props.height,
      description: shot.description,
    }),
  );
  return { props, shot, video: videos[0]! };
}

describe('ripple feature check', () => {
  it("ST-248: An edited frame ripples through a shot's clip", async () => {
    const target = await sandbox();
    const comfy = standIn();

    await inWorkspace(target, async () => {
      const result = await ripple(target);

      // The frame at second 2 is edited with the change, the clip's frame as image 1.
      const edit = JSON.stringify(comfy.image());
      expect(edit).toContain(CHANGE);
      expect(edit).toContain(uploaded(readFileSync(join(target.projectDir, result.frame)), '.png'));
      // The Max workflow runs Ripple with the edited frame on the Ripple anchor, its marker at frame 48.
      const max = comfy.video();
      expect(tagged(max, 'cs_mode').inputs.choice).toBe('Ripple (edit a clip)');
      expect(JSON.parse(String(tagged(max, 'cs_ripple_clip').inputs.markers))).toEqual([{ id: 1, frame: 48, edited: '', edited_at: null }]);
      expect(tagged(max, 'cs_ripple_edit').inputs.image).toBe(uploaded(editedImage(), '.png'));

      // Attempt 2 is filed at the clip's length and recorded, with no hand edit.
      expect(result).toMatchObject({ out: 'assets/clips/attempts/shot-004-a2.mp4', attempt: 2, replaced: false });
      expect(frameCount(join(target.projectDir, result.out))).toBe(120);
      const records = readFileSync(join(target.projectDir, 'assets', 'review', 'ripples.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      expect(records).toEqual([expect.objectContaining({ clip: 'assets/clips/shot-004.mp4', second: 2, change: CHANGE, attempt: 2, out: result.out, edited: result.edited })]);
    });
  }, 60_000);

  it('ST-248: The art director judges the Ripple attempt against its edited frame', async () => {
    const target = await sandbox();
    standIn();

    await inWorkspace(target, async () => {
      const result = await ripple(target);
      let prompt = '';
      await reviewImage(target.projectDir, {
        clip: join(target.projectDir, result.out),
        shot: 'shot-004',
        attempt: result.attempt,
        frames: async () => [join(target.projectDir, result.frame)],
        runner: async (text) => {
          prompt = text;
          return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
        },
      });
      expect(prompt).toContain(`its frame at 2 s was edited ("${CHANGE}", the edited frame `);
      expect(prompt).toContain(result.edited.split('/').at(-1));
      expect(prompt).toContain('a Ripple attempt whose change does not hold from the first frame to the last');
    });
  }, 60_000);

  it('ST-248: A replaced Ripple clip reaches the render', async () => {
    const target = await sandbox();
    standIn();

    await inWorkspace(target, async () => {
      const result = await ripple(target, true);
      const filed = join(target.projectDir, 'assets', 'clips', 'shot-004.mp4');
      expect(readFileSync(filed).equals(readFileSync(join(target.projectDir, result.out)))).toBe(true);
      // The Ripple clip is red from its first frame; the old grey clip is kept as attempt 1.
      expect(firstColour(filed)[0]).toBeGreaterThan(200);
      expect(existsSync(join(target.projectDir, 'assets', 'clips', 'attempts', 'shot-004-a1.mp4'))).toBe(true);

      const { shot, video } = await render16x9(target, 'shot-004');
      expect(shot.asset).toBe('projects/demo/assets/clips/shot-004.mp4');
      expect(shot.clipIn).toBeUndefined();
      expect(video).toMatchObject({ src: '/projects/demo/assets/clips/shot-004.mp4' });
      expect(video.trimBefore).toBeUndefined();
    });
  }, 60_000);
});
