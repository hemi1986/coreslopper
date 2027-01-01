/**
 * ST-275: the closing check of feature meridian. In a sandbox workspace a set world goes through the plates, a world
 * shot and its world render into the film, and an episode continues the earlier one. Meridian is the tests' stand-in,
 * so no GPU is needed; the board is its request handler and its page module on a fake DOM. Remotion's bundler and
 * renderer are stubbed, so the film renders without a browser: what a render plays is read from the props it gets and
 * from the shot drawn from them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { SetBibleSchema } from '../packages/core/src/index.ts';
import { assetsPlan, formatAssetsPlan } from '../packages/cli/src/assets-plan.ts';
import { runDoctor } from '../packages/cli/src/doctor.ts';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { runQa } from '../packages/cli/src/qa.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { renderProject } from '../packages/cli/src/render.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { pngSize, renderWorldPlates } from '../packages/cli/src/world-plates.ts';
import { readWorldRenderRecord, renderWorldShots } from '../packages/cli/src/world-render.ts';
import { reviewWorldShot, type WorldReviewDeps } from '../packages/cli/src/world-review.ts';
import { ShotRenderer } from '../packages/remotion/src/components/ShotRenderer.tsx';
import type { FormatId, VideoProps } from '../packages/remotion/src/types.ts';
import { FakeElement, FakeText } from './helpers/fake-dom.ts';
import { inWorkspace, localMotionWorkspace } from './helpers/local-motion-workspace.ts';
import { meridianStand, type StageRecord } from './helpers/meridian-stand.ts';
import { worldRenderWorkspace } from './helpers/world-render-project.ts';
import { worldSeriesWorkspace, type Episode } from './helpers/world-series-project.ts';

const { renderer, videos } = vi.hoisted(() => ({
  renderer: {
    serveUrl: '',
    publicDir: '',
    /** Per `renderMedia` call: its props, and the text of every shot's asset as the render's public directory serves it. */
    calls: [] as { props: unknown; served: Record<string, string> }[],
  },
  videos: [] as { src: string }[],
}));

vi.mock('@remotion/bundler', () => ({
  bundle: async (options: { publicDir: string }) => {
    renderer.publicDir = options.publicDir;
    return renderer.serveUrl;
  },
}));

vi.mock('@remotion/renderer', () => ({
  selectComposition: async (options: { id: string; inputProps: VideoProps }) => {
    const { durationInFrames, width, height, fps } = options.inputProps;
    return { id: options.id, durationInFrames, width, height, fps };
  },
  renderMedia: async (options: { inputProps: VideoProps; outputLocation: string }) => {
    const served = Object.fromEntries(
      options.inputProps.shots.flatMap((shot) => (shot.asset ? [[shot.id, readFileSync(join(renderer.publicDir, shot.asset), 'utf8')]] : [])),
    );
    renderer.calls.push({ props: options.inputProps, served });
    execFileSync(resolveBinary('ffmpeg'), [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=64x36:r=30:d=0.2',
      '-pix_fmt', 'yuv420p', '-c:v', 'libx264', options.outputLocation,
    ]);
  },
  renderStill: async () => undefined,
}));

vi.mock('remotion', async (original) => ({
  ...(await original<typeof import('remotion')>()),
  Freeze: ({ children }: { children?: ReactNode }) => children ?? null,
  OffthreadVideo: (props: { src: string }) => {
    videos.push(props);
    return null;
  },
  staticFile: (path: string) => `/${path}`,
  useCurrentFrame: () => 0,
  useVideoConfig: () => ({ durationInFrames: 120, fps: 30 }),
}));
vi.mock('../packages/remotion/src/components/Transition.tsx', () => ({
  Transition: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../packages/remotion/src/components/ShotChimes.tsx', () => ({ ShotChimes: () => null }));
vi.mock('../packages/remotion/src/hooks/useTiming.ts', () => ({
  useEnergy: () => 0,
  useBeat: () => ({ progress: 0, downbeat: false, index: 0 }),
}));

const roots: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  renderer.calls.length = 0;
  videos.length = 0;
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

/** A workspace of this file, removed after its test. */
async function sandbox<T extends { root: string }>(created: Promise<T>): Promise<T> {
  const target = await created;
  roots.push(target.root);
  return target;
}

/** Meridian as every command here gets it: its stand-in, on Linux, with nothing of this computer's environment. */
const meridianDeps = (meridian = meridianStand()) => ({
  run: meridian.run,
  log: () => undefined,
  progress: () => undefined,
  platform: 'linux' as const,
  env: {},
});

/** One GET of the board's request handler. */
function get(root: string, url: string) {
  const handler = boardHandler({ root });
  const req = Object.assign(Readable.from([]), { method: 'GET', url, headers: { host: '127.0.0.1:4848' } });
  return new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((done) => {
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      headers: {} as Record<string, unknown>,
      setHeader(name: string, value: unknown) { this.headers[name.toLowerCase()] = value; },
      writeHead(status: number, head: Record<string, unknown> = {}) { this.statusCode = status; Object.assign(this.headers, head); return this; },
      write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
      end(chunk?: Buffer | string) { if (chunk) chunks.push(Buffer.from(chunk)); done({ status: this.statusCode, headers: this.headers, body: Buffer.concat(chunks).toString('utf8') }); },
      on() { return this; }, once() { return this; }, emit() { return true; }, removeListener() { return this; },
    };
    void handler(req as never, res as never);
  });
}

/** The project's page on the board: the page module reads the board's own routes and draws into a fake DOM. */
async function projectPage(root: string, slug: string): Promise<FakeElement[]> {
  const main = new FakeElement('main');
  vi.stubGlobal('navigator', { language: 'en-US' });
  vi.stubGlobal('document', {
    createElement: (tag: string) => new FakeElement(tag),
    createTextNode: (data: string) => new FakeText(data),
    getElementById: (id: string) => (id === 'main' ? main : null),
    documentElement: new FakeElement('html'),
  });
  vi.stubGlobal('location', { hash: '' });
  vi.stubGlobal('fetch', async (path: string) => {
    const response = await get(root, path);
    return { ok: response.status === 200, statusText: String(response.status), json: async () => JSON.parse(response.body) as unknown };
  });
  // @ts-expect-error the board's page modules are plain JS without type declarations
  const page = (await import('../packages/cli/src/board/production.js')) as { showProduction(key: string): Promise<unknown> };
  await page.showProduction(`project:${slug}`);
  return main.all();
}

beforeAll(async () => {
  renderer.serveUrl = await mkdtemp(join(tmpdir(), 'cs-st275-serve-'));
});
afterAll(() => rm(renderer.serveUrl, { recursive: true, force: true }));

/** Renders a format of the film, and draws `shot` from the props the renderer got, as the composition would. */
async function film(projectDir: string, format: FormatId, shot: string) {
  renderer.calls.length = 0;
  videos.length = 0;
  await renderProject({ projectDir, format });
  const [{ props: inputProps, served }] = renderer.calls as [(typeof renderer.calls)[number]];
  const props = inputProps as VideoProps;
  const drawn = props.shots.find((candidate) => candidate.id === shot)!;
  renderToStaticMarkup(
    createElement(ShotRenderer, { shot: drawn, timing: props.timing, style: props.style, width: props.width, height: props.height }),
  );
  return { size: [props.width, props.height], plays: videos.map((video) => video.src), clip: served[shot] };
}

/** An art director that passes what it is shown; the frames and the sheet are stand-ins, the clips being no videos. */
function passingArtDirector(): WorldReviewDeps {
  const write = async (output: string) => {
    await writeFile(output, 'png');
    return output;
  };
  return {
    frame: (_clip, _position, output) => write(output),
    sheet: async (_tiles, output) => void (await write(output)),
    runner: async () => JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } }),
  };
}

describe('meridian feature check', () => {
  it('ST-275: A set world becomes the plates of its set', async () => {
    const target = await sandbox(worldRenderWorkspace());
    const bible = parse(await readFile(target.file('sets.yaml'), 'utf8')) as { sets: Record<string, unknown>[] };
    bible.sets[0]!.plates = [
      { id: 'door-wide', angle: 'the door, wide', view: { target: 'door', yaw: 20 } },
      { id: 'deck-high', angle: 'the deck from above', view: { target: 'deck', pitch: 35 } },
    ];
    await writeFile(target.file('sets.yaml'), stringify(bible));

    await renderWorldPlates(target.root, target.projectDir, meridianDeps());

    // Both plates are rendered in the master's size, and the set bible names them: nothing but the command wrote it.
    const [hangar] = SetBibleSchema.parse(parse(await readFile(target.file('sets.yaml'), 'utf8'))).sets;
    expect(hangar!.plates.map((plate) => plate.ref)).toEqual(['sets/hangar/plates/door-wide.png', 'sets/hangar/plates/deck-high.png']);
    for (const plate of hangar!.plates) expect(pngSize(target.file(plate.ref!)), plate.id).toEqual({ width: 1920, height: 1080 });
    await inWorkspace(target, () => validateProject(target.projectDir));

    const slug = basename(target.projectDir);
    const page = await projectPage(target.root, slug);
    const [row, ...others] = page.filter((node) => node.has('set-world'));
    expect(others).toEqual([]);
    expect(row!.elements()[0]!.text()).toBe('Hangar');
    const plan = row!.all().find((node) => node.tagName === 'A')!;
    expect(plan.text()).toBe('Plan');
    expect(plan.getAttribute('href')).toBe(`/world-plan/${slug}/plates.html`);
    const viewer = await get(target.root, plan.getAttribute('href')!);
    expect(viewer.status).toBe(200);
    expect(viewer.body).toBe(readFileSync(target.file('review/worlds/plates.html'), 'utf8'));
  });

  it('ST-275: A world shot reaches both renders', async () => {
    // "shot-003" runs from 6 s to 10 s at 30 fps; the song's third downbeat, at 8 s, is its frame 60.
    const target = await sandbox(
      worldRenderWorkspace({
        worldShots: ['shot-003'],
        directions: {
          'shot-003': {
            target: 'door',
            note: 'The door rises and stops on the downbeat.',
            actions: [{ object: 'door', end: { type: 'downbeat', index: 2 }, pos: [0, 3, 0] }],
          },
        },
      }),
    );
    const meridian = meridianStand();

    await inWorkspace(target, async () => {
      await validateProject(target.projectDir);
      await renderWorldShots(target.root, target.projectDir, meridianDeps(meridian));
      await reviewWorldShot(target.projectDir, { shot: 'shot-003', deps: passingArtDirector() });

      expect(meridian.input!.shots).toMatchObject([{ actions: [{ object: 'door', start: 0, end: 60 }] }]);
      const slug = basename(target.projectDir);
      expect(await film(target.projectDir, '16x9', 'shot-003')).toEqual({
        size: [1920, 1080],
        plays: [`/projects/${slug}/assets/worlds/shot-003.16x9.mp4`],
        clip: '16x9 s001 1920x1080',
      });
      expect(await film(target.projectDir, '9x16', 'shot-003')).toEqual({
        size: [1080, 1920],
        plays: [`/projects/${slug}/assets/worlds/shot-003.9x16.mp4`],
        clip: '9x16 s001 1080x1920',
      });

      // The fixture has no song, so `qa` fails on other rows; the world render's row passes.
      vi.spyOn(console, 'log').mockImplementation(() => undefined);
      await expect(runQa({ projectDir: target.projectDir })).rejects.toThrow(/QA failed/);
      const report = await readFile(target.file('review/report.md'), 'utf8');
      expect(report.split('\n').filter((line) => line.startsWith('| World render |'))).toEqual([
        '| World render | PASS | world shots: 1 rendered, current |',
      ]);
      expect((await assetsPlan(target.projectDir)).find((entry) => entry.id === 'world')).toMatchObject({
        shots: ['shot-003'],
        status: 'done',
        reason: '',
      });
    });
  }, 60_000);

  it('ST-275: The next episode continues the world state', async () => {
    const series = await sandbox(worldSeriesWorkspace());
    const first = await series.episode(1, 'hangar');
    await first.direction({ target: 'door', note: 'The door opens.', actions: [{ object: 'door', end: 30, pos: [0, 3, 0] }] });
    await renderWorldShots(series.root, first.dir, meridianDeps());
    const second = await series.episode(2, 'hangar');
    const meridian = meridianStand();

    await renderWorldShots(series.root, second.dir, meridianDeps(meridian));

    const stageRecord = async (episode: Episode) =>
      JSON.parse(await readFile(episode.file('assets/worlds/stage.json'), 'utf8')) as StageRecord;
    const opened = { door: { pos: [0, 3, 0], rot: [0, 0, 0] } };
    const stage = meridian.calls.find((call) => call.args[0] === 'stage')!.args;
    expect(stage).toEqual(expect.arrayContaining(['--match', '--carry']));
    expect(meridian.match).toEqual(await stageRecord(first));
    expect((await stageRecord(first)).sets.hangar!.state_out).toEqual(opened);
    expect((await stageRecord(second)).sets.hangar!.state_in).toEqual(opened);
    expect(readWorldRenderRecord(second.dir)!.continuedFrom).toBe(basename(first.dir));
  });

  it('ST-275: Without Meridian nothing changes', async () => {
    // The demo music video, which has no set bible, with a silent song, in a workspace with what `doctor` requires.
    const target = await sandbox(localMotionWorkspace());
    const skill = '.claude/skills/video-brief/SKILL.md';
    const skillSource = existsSync(join('workspace', skill)) ? join('workspace', skill) : skill;
    await cp(skillSource, join(target.root, skill), { recursive: true });
    for (const path of ['templates', 'scripts/audio-analysis/analyze.py']) {
      await cp(path, join(target.root, path), { recursive: true });
    }
    const song = join(target.projectDir, 'audio', 'song.wav');
    await mkdir(join(song, '..'), { recursive: true });
    execFileSync(resolveBinary('ffmpeg'), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '12', song]);
    // Nothing of this computer's Meridian, rented GPU or ComfyUI reaches `doctor`.
    vi.stubEnv('MERIDIAN_DIR', '');
    vi.stubEnv('VAST_API_KEY', '');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);

    await inWorkspace(target, async () => {
      const { resolved } = await validateProject(target.projectDir);
      expect(resolved.shots.map((shot) => shot.source)).not.toContain('world');
      expect(formatAssetsPlan(await assetsPlan(target.projectDir))).toBe('All asset packages done.');
      for (const format of ['16x9', '9x16', '1x1'] as const) {
        const output = await renderProject({ projectDir: target.projectDir, format, requireAudio: true });
        expect(existsSync(output), format).toBe(true);
      }
      // Three formats, each in three segments: before, in and after the demo's 3D shot.
      expect(renderer.calls).toHaveLength(9);

      const doctor = await runDoctor(target.root, {
        json: true,
        fetchImpl: async () => {
          throw new Error('no network in this test');
        },
      });
      expect(doctor.checks.filter((check) => check.id.startsWith('meridian'))).toEqual([
        expect.objectContaining({ id: 'meridian', ok: false, required: false }),
      ]);
      expect(doctor.checks.filter((check) => check.required && !check.ok)).toEqual([]);
      expect(doctor.ok).toBe(true);
    });
    for (const path of ['.tools', '.cache/meridian', 'projects/demo/assets/worlds', 'projects/demo/review/worlds']) {
      expect(existsSync(join(target.root, path)), path).toBe(false);
    }
  }, 120_000);
});
