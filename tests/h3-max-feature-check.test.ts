/**
 * ST-241: the closing check of feature h3-max (phase 2). A shot with guide frames and a chained shot travel through
 * validation, the queue, the generation and the 16:9 render in a sandbox workspace on comfyui/minimax-h3-max, with
 * the provider answered by a ComfyUI stand-in behind `fetch`, without keys or a GPU. The Remotion renderer is stubbed
 * with a tiny ffmpeg clip so the project render runs without a browser.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { loadProject } from '@coreslopper/core';
import { nodesWithTitle, type ComfyWorkflow } from '../packages/providers/src/index.ts';
import { contactSheet, type ContactSheet } from '../packages/cli/src/board-contact-sheet.ts';
import { addToQueue, buildShotItems, runQueue } from '../packages/cli/src/queue.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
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

/** shot-004 (5 s) with guide frames 2 s and 4 s after its start; shot-005 (3 s) chains from it. */
const STORYBOARD = {
  version: 1,
  shots: [
    {
      id: 'shot-004',
      section: 'scene',
      start: time(0),
      end: time(5),
      source: 'ai-clip',
      description: 'A dancer on a rooftop at dusk.',
      prompts: { keyframe: 'A dancer stands on a rooftop at dusk.', video: 'The dancer turns and raises her arms.' },
      asset: 'assets/clips/shot-004.mp4',
      guideFrames: [
        { at: time(2), prompt: 'The same shot; the dancer has turned to the city.' },
        { at: time(4), prompt: 'The same shot; her arms are raised above her head.' },
      ],
      refs: { style: [], characters: [] },
    },
    {
      id: 'shot-005',
      section: 'scene',
      start: time(5),
      end: time(8),
      source: 'ai-clip',
      description: 'The dancer goes on, the city lights come on.',
      prompts: { keyframe: 'The dancer on the rooftop, the city lights on.', video: 'She lowers her arms as the city lights come on.' },
      asset: 'assets/clips/shot-005.mp4',
      chaining: { enabled: true, from: 'shot-004' },
      refs: { style: [], characters: [] },
    },
  ],
};

/** The frames of every clip the stand-in returns: frame n has the luma 16 + 2n, with a sound track. */
const GENERATED_FRAMES = 107;

const media = await mkdtemp(join(tmpdir(), 'cs-st241-media-'));
const workspaces: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (renderer.serveUrl) await rm(renderer.serveUrl, { recursive: true, force: true });
  for (const root of workspaces.splice(0)) await rm(root, { recursive: true, force: true });
});

beforeEach(async () => {
  renderer.media.length = 0;
  videos.length = 0;
  renderer.serveUrl = await mkdtemp(join(tmpdir(), 'cs-st241-serve-'));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

/** A clip of GENERATED_FRAMES with sound; `label` makes its bytes its own. */
function generatedClip(label: string): Buffer {
  const clip = join(media, 'generated.mp4');
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', "color=c=black:s=64x64:r=24,format=yuv420p,geq=lum='16+2*N':cb=128:cr=128",
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
    '-frames:v', String(GENERATED_FRAMES), '-t', String(GENERATED_FRAMES / 24),
    '-c:v', 'libx264', '-crf', '10', '-c:a', 'aac', '-metadata', `comment=${label}`, clip,
  ]);
  return readFileSync(clip);
}

/** A small PNG whose colour comes from `n`, so every image the stand-in returns has bytes of its own. */
function generatedImage(n: number): Buffer {
  const png = join(media, 'generated.png');
  const colour = (0x203040 + n * 0x0b1f07) % 0xffffff;
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x${colour.toString(16).padStart(6, '0')}:s=64x36`, '-frames:v', '1', png,
  ]);
  return readFileSync(png);
}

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

/**
 * A ComfyUI server stand-in behind `fetch`: it keeps every submitted workflow and answers a video workflow (the Max
 * graph, tagged `cs_mode`) with a clip and an image workflow with a PNG, each with bytes of its own.
 */
function standIn() {
  const prompts: ComfyWorkflow[] = [];
  let answer: Buffer = Buffer.alloc(0);
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/upload/image')) {
      const file = (init?.body as FormData).get('image') as File;
      return Response.json({ name: file.name, subfolder: 'coreslopper' });
    }
    if (url.endsWith('/prompt')) {
      const workflow = (JSON.parse(String(init?.body)) as { prompt: ComfyWorkflow }).prompt;
      prompts.push(workflow);
      const video = nodesWithTitle(workflow, 'cs_mode').length > 0;
      answer = video ? generatedClip(`clip ${prompts.length}`) : generatedImage(prompts.length);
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
  const videoPrompts = () => prompts.filter((workflow) => nodesWithTitle(workflow, 'cs_mode').length > 0);
  return { prompts, videoPrompts };
}

/** The name the stand-in gave the upload of a file with this content. */
const uploaded = (content: Buffer, extension: string) =>
  `coreslopper/${createHash('sha256').update(content).digest('hex').slice(0, 16)}${extension}`;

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
      frame = Math.round((workflow[source(math.inputs['values.a'])]!.inputs.value as number) * 24);
    }
    chain.unshift([frame as number, workflow[source(guide.inputs.image)]!.inputs.image]);
    id = source(guide.inputs.positive);
  }
  return chain;
}

/** The input of the node a workflow tags with `tag`. */
const tagged = (workflow: ComfyWorkflow, tag: string) => workflow[nodesWithTitle(workflow, tag)[0]!]!.inputs;

/** A fresh sandbox workspace: the demo music video on comfyui/minimax-h3-max with shot-004 and shot-005. */
async function sandbox(): Promise<KitWorkspace> {
  const target = await localMotionWorkspace();
  workspaces.push(target.root);
  await mkdir(join(target.projectDir, 'assets'), { recursive: true });
  // The workspace ships the ComfyUI workflows next to its projects, as `dev:workspace` copies them.
  await cp(join(process.cwd(), 'comfyui', 'workflows'), join(target.root, 'comfyui', 'workflows'), { recursive: true });
  await writeFile(join(target.projectDir, 'timing.json'), `${JSON.stringify(TIMING, null, 2)}\n`);
  await writeFile(join(target.projectDir, 'storyboard.yaml'), stringify(STORYBOARD));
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

const passingReview = async () => ({ verdict: 'pass' as const, score: 8, issues: [], fix_prompt: 'none' });

/** The stage runner's asset step: queue the keyframes and the clips of both shots and run the queue. */
async function queueAndRun(target: KitWorkspace, options: { replace?: boolean } = {}): Promise<string[]> {
  const log: string[] = [];
  for (const kind of ['keyframe', 'clip'] as const) {
    const loaded = await loadProject(target.projectDir);
    const { items } = await buildShotItems(loaded, { kind, shots: ['004', '005'] });
    addToQueue(loaded, items, options);
  }
  const result = await runQueue(target.projectDir, { tries: 1, deps: { review: passingReview, log: (line) => log.push(line) } });
  expect(result.errors, log.join('\n')).toEqual([]);
  return log;
}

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

/** Enough of the DOM for the contact sheet tab's `sheetBody` to render a card in node. */
class FakeElement {
  tagName: string;
  children: FakeElement[] = [];
  attributes = new Map<string, string>();
  listeners = new Map<string, (event?: unknown) => void>();
  className = '';
  textContent = '';
  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }
  set innerHTML(_value: string) {
    this.children = [];
    this.textContent = '';
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string) {
    return this.attributes.get(name) ?? null;
  }
  addEventListener(name: string, listener: (event?: unknown) => void) {
    this.listeners.set(name, listener);
  }
  appendChild(child: FakeElement | { data: string }) {
    if (child instanceof FakeElement) this.children.push(child);
    else this.textContent += child.data;
    return child;
  }
  all(): FakeElement[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }
  text(): string {
    return this.textContent + this.children.map((child) => child.text()).join('');
  }
}

interface SheetModule {
  sheetBody(slug: string, sheet: unknown): FakeElement[];
}

/** The contact sheet card of a shot as the board's page draws it. */
async function sheetCard(target: KitWorkspace, shotId: string): Promise<FakeElement> {
  const sheet = (await contactSheet(target.projectDir)) as ContactSheet;
  if (sheet.status !== 'ok') throw new Error(`expected a contact sheet, got ${JSON.stringify(sheet)}`);
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => ({ data }),
    getElementById: () => null,
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  const view = (await import('../packages/cli/src/board/contact-sheet.js')) as SheetModule;
  const cards = view.sheetBody('demo', { ...sheet, cards: sheet.cards.filter((card) => card.id === shotId) });
  return cards.flatMap((node) => [node, ...node.all()]).find((node) => node.className === 'sheet-card')!;
}

describe('h3-max feature check', () => {
  it('ST-241: A shot with guide frames reaches the render', async () => {
    const target = await sandbox();
    const comfy = standIn();

    await inWorkspace(target, async () => {
      const { resolved } = await validateProject(target.projectDir);
      expect(resolved.shots[0]!.guideFrames!.map((frame) => frame.afterStartSeconds)).toEqual([2, 4]);

      await queueAndRun(target);
      const keyframes = join(target.projectDir, 'assets', 'keyframes');
      for (const name of ['shot-004.png', 'shot-004.guide-1.png', 'shot-004.guide-2.png']) {
        expect(existsSync(join(keyframes, name)), name).toBe(true);
      }

      const clip004 = comfy.videoPrompts()[0]!;
      expect(tagged(clip004, 'cs_mode').choice).toBe('Multiframe');
      const image = (name: string) => uploaded(readFileSync(join(keyframes, name)), '.png');
      // Both passes of the graph (main and sound) run the keyframe and the two guide frames.
      for (const [chosen, reference] of [
        ['94:92:66', '94:92:53'],
        ['94:311:66', '94:311:53'],
      ] as const) {
        expect(guideChain(clip004, chosen, reference), chosen).toEqual([
          [0, image('shot-004.png')],
          [48, image('shot-004.guide-1.png')],
          [96, image('shot-004.guide-2.png')],
        ]);
      }

      const { shot } = await render16x9(target, 'shot-004');
      expect(shot.asset).toBe('projects/demo/assets/clips/shot-004.mp4');

      const card = await sheetCard(target, 'shot-004');
      const guides = card.all().filter((node) => node.className === 'sheet-guide');
      expect(guides.map((node) => node.text())).toEqual(['2.0 s', '4.0 s']);
      expect(guides.map((node) => node.all().find((child) => child.tagName === 'IMG')!.getAttribute('src'))).toEqual([
        expect.stringContaining('/files/demo/assets/keyframes/shot-004.guide-1.png'),
        expect.stringContaining('/files/demo/assets/keyframes/shot-004.guide-2.png'),
      ]);
    });
  }, 60_000);

  it('ST-241: A chained shot continues its predecessor into the render', async () => {
    const target = await sandbox();
    const comfy = standIn();

    await inWorkspace(target, async () => {
      await queueAndRun(target);
      expect(comfy.videoPrompts()).toHaveLength(2);
      const clip005 = comfy.videoPrompts()[1]!;
      expect(tagged(clip005, 'cs_mode').choice).toBe('Extend (continue a clip)');
      const filed004 = readFileSync(join(target.projectDir, 'assets', 'clips', 'shot-004.mp4'));
      expect(tagged(clip005, 'cs_extend_video').file).toBe(uploaded(filed004, '.mp4'));

      const filed005 = join(target.projectDir, 'assets', 'clips', 'shot-005.mp4');
      const frames = lumas(filed005);
      expect(frames).toHaveLength(GENERATED_FRAMES - 22);
      // The filed clip starts on generated frame 22: luma 16 + 2 × 22, in full range.
      expect(frames[0]).toBeCloseTo(((16 + 2 * 22 - 16) * 255) / 219, -0.5);

      const { shot, video } = await render16x9(target, 'shot-005');
      expect(shot.asset).toBe('projects/demo/assets/clips/shot-005.mp4');
      expect(shot.clipIn).toBeUndefined();
      expect(video).toMatchObject({ src: '/projects/demo/assets/clips/shot-005.mp4' });
      expect(video.trimBefore).toBeUndefined();
    });
  }, 60_000);

  it('ST-241: A changed guide frame makes a new clip', async () => {
    const target = await sandbox();
    const comfy = standIn();

    await inWorkspace(target, async () => {
      await queueAndRun(target);
      const before = comfy.prompts.length;
      const clips = join(target.projectDir, 'assets', 'clips');
      const keyframes = join(target.projectDir, 'assets', 'keyframes');
      const old = {
        guide1: readFileSync(join(keyframes, 'shot-004.guide-1.png')),
        clip004: readFileSync(join(clips, 'shot-004.mp4')),
        clip005: readFileSync(join(clips, 'shot-005.mp4')),
      };

      const storyboardPath = join(target.projectDir, 'storyboard.yaml');
      const storyboard = parse(await readFile(storyboardPath, 'utf8')) as typeof STORYBOARD;
      storyboard.shots[0]!.guideFrames![0]!.prompt = 'The same shot; the dancer has turned to the sunset.';
      await writeFile(storyboardPath, stringify(storyboard));

      // A generation reused from the cache never reaches the server: every one counted here was made again.
      await queueAndRun(target, { replace: true });
      const again = comfy.prompts.slice(before);
      const videoAgain = again.filter((workflow) => nodesWithTitle(workflow, 'cs_mode').length > 0);
      expect(videoAgain.map((workflow) => tagged(workflow, 'cs_mode').choice)).toEqual([
        'Multiframe',
        'Extend (continue a clip)',
      ]);
      // The keyframe and guide frame 2 did not change; guide frame 1 is the one image generated again.
      const imagesAgain = again.filter((workflow) => nodesWithTitle(workflow, 'cs_mode').length === 0);
      expect(imagesAgain).toHaveLength(1);
      expect(JSON.stringify(imagesAgain[0])).toContain('turned to the sunset');

      expect(readFileSync(join(keyframes, 'shot-004.guide-1.png')).equals(old.guide1)).toBe(false);
      expect(readFileSync(join(clips, 'shot-004.mp4')).equals(old.clip004)).toBe(false);
      expect(readFileSync(join(clips, 'shot-005.mp4')).equals(old.clip005)).toBe(false);
    });
  }, 60_000);
});
