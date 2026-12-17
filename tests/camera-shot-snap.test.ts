// ST-216: after the render, a crash zoom's clip is ramped to three frames (ADR 0072): the zoom window is found
// by comparing every frame with the first and the last, played in three frames with its audio sped up, and the
// manifest records the window and the factor; a clip without a clear zoom and other camera shots stay as rendered.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { BatchSchema, runBatch, toRequest, type BatchTarget } from '../packages/cli/src/generate.ts';
import { repoRoot } from '../packages/core/src/index.ts';
import {
  GenerationRunner,
  MockProvider,
  type ProviderInput,
  type ProviderOutput,
  type ProviderKind,
} from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});

let ffmpeg: string | undefined;
let ffprobe: string | undefined;
try {
  ffmpeg = resolveBinary('ffmpeg');
  ffprobe = resolveBinary('ffprobe');
} catch {
  ffmpeg = undefined;
  ffprobe = undefined;
}

/** A 124-frame, 24 fps clip of 160x90 with a zoom over the stretch the snap detects at frames 48-110. */
function writeZoomClip(directory: string): string {
  const BW = 320;
  const BH = 180;
  const W = 160;
  const H = 90;
  const FRAMES = 124;
  const FPS = 24;
  const base = Buffer.alloc(BW * BH * 3);
  for (let y = 0; y < BH; y += 1) {
    for (let x = 0; x < BW; x += 1) {
      const cx = x - BW / 2;
      const cy = y - BH / 2;
      const r = Math.hypot(cx, cy);
      const a = Math.sin(x * 0.13) + Math.cos(y * 0.17);
      const b = (Math.floor(x / 20) + Math.floor(y / 20)) % 2 ? 1 : 0;
      const c = Math.sin(r * 0.2);
      const i = (y * BW + x) * 3;
      base[i] = Math.max(0, Math.min(255, 128 + 60 * a + 30 * b));
      base[i + 1] = Math.max(0, Math.min(255, 128 + 60 * Math.sin(x * 0.07 + y * 0.11)));
      base[i + 2] = Math.max(0, Math.min(255, 128 + 60 * c + 40 * b));
    }
  }
  const sample = (x: number, y: number): [number, number, number] => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const x1 = Math.min(BW - 1, x0 + 1);
    const y1 = Math.min(BH - 1, y0 + 1);
    const X0 = Math.max(0, Math.min(BW - 1, x0));
    const Y0 = Math.max(0, Math.min(BH - 1, y0));
    const channels: [number, number, number] = [0, 0, 0];
    for (let c = 0; c < 3; c += 1) {
      const p00 = base[(Y0 * BW + X0) * 3 + c]!;
      const p10 = base[(Y0 * BW + x1) * 3 + c]!;
      const p01 = base[(y1 * BW + X0) * 3 + c]!;
      const p11 = base[(y1 * BW + x1) * 3 + c]!;
      channels[c] = (p00 * (1 - fx) + p10 * fx) * (1 - fy) + (p01 * (1 - fx) + p11 * fx) * fy;
    }
    return channels;
  };
  const zoomFrame = (z: number): Buffer => {
    const buffer = Buffer.alloc(W * H * 3);
    const cropW = BW / z;
    const cropH = BH / z;
    const ox = (BW - cropW) / 2;
    const oy = (BH - cropH) / 2;
    for (let y = 0; y < H; y += 1) {
      for (let x = 0; x < W; x += 1) {
        const p = sample(ox + ((x + 0.5) * cropW) / W, oy + ((y + 0.5) * cropH) / H);
        const i = (y * W + x) * 3;
        buffer[i] = Math.round(p[0]);
        buffer[i + 1] = Math.round(p[1]);
        buffer[i + 2] = Math.round(p[2]);
      }
    }
    return buffer;
  };
  const frames: Buffer[] = [];
  for (let i = 0; i < FRAMES; i += 1) {
    let t = 0;
    if (i >= 120) t = 1;
    else if (i >= 48) t = (i - 48) / (120 - 48);
    frames.push(zoomFrame(1 + 3 * t));
  }
  const raw = join(directory, 'zoom.rgb');
  writeFileSync(raw, Buffer.concat(frames));
  const clip = join(directory, 'zoom.mp4');
  execFileSync(ffmpeg!, [
    '-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', raw,
    '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p',
    clip,
  ]);
  return clip;
}

function writeStillClip(directory: string): string {
  const clip = join(directory, 'still.mp4');
  execFileSync(ffmpeg!, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', 'color=c=0x336699:size=160x90:rate=24',
    '-frames:v', '124',
    '-c:v', 'libx264', '-crf', '0', '-pix_fmt', 'yuv420p',
    clip,
  ]);
  return clip;
}

function frameCount(clip: string): number {
  return Number(
    execFileSync(
      ffprobe!,
      ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', clip],
      { encoding: 'utf8' },
    ).trim(),
  );
}

class ClipProvider extends MockProvider {
  constructor(
    private readonly clip: string,
    private readonly onCall?: () => void,
  ) {
    super();
  }

  override async referenceToVideo(input: ProviderInput): Promise<ProviderOutput> {
    this.onCall?.();
    mkdirSync(input.outputDir, { recursive: true });
    const destination = join(input.outputDir, `clip-${input.seed}.mp4`);
    copyFileSync(this.clip, destination);
    return { files: [destination] };
  }
}

function project(): BatchTarget {
  const root = mkdtempSync(join(tmpdir(), 'cs-snap-'));
  temporary.push(root);
  mkdirSync(join(root, 'assets', 'refs'), { recursive: true });
  writeFileSync(join(root, 'assets', 'refs', 'hero.png'), 'png');
  return {
    label: 'project',
    config: {
      providers: { image: 'mock', video: 'mock' },
      models: {},
      formats: { master: { id: '16x9', aspect: '16:9', width: 1920, height: 1080, fps: 24 }, derivatives: [] },
      batch_cap_usd: undefined,
      kind: 'music-video',
      model_choice: {},
    } as unknown as BatchTarget['config'],
    state: { budget: { totalUsd: 10, spentUsd: 0, reservedUsd: 0 }, updatedAt: '' },
    paths: { root, assets: join(root, 'assets'), manifest: join(root, 'assets', 'manifest.jsonl') },
    saveState: async () => undefined,
  };
}

const cameraItem = (cameraShot: string, out: string) => ({
  operation: 'referenceToVideo',
  role: 'video.reference_to_video',
  id: 'clip:shot-004',
  cameraShot,
  prompt: 'The camera moves. Room tone.',
  references: ['assets/refs/hero.png'],
  out,
});

function manifestLines(target: BatchTarget): Array<Record<string, unknown>> {
  return readFileSync(target.paths.manifest, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

const factory = (clip: string) => (_kind: ProviderKind) => new ClipProvider(clip);

describe.skipIf(!ffmpeg || !ffprobe)('crash-zoom ramp after the render', () => {
  let fixtureDir: string;
  let zoomClip: string;
  let stillClip: string;

  beforeAll(() => {
    fixtureDir = mkdtempSync(join(tmpdir(), 'cs-snap-fixture-'));
    zoomClip = writeZoomClip(fixtureDir);
    stillClip = writeStillClip(fixtureDir);
  });
  afterAll(() => {
    if (fixtureDir) rmSync(fixtureDir, { recursive: true, force: true });
  });

  it("ST-216: A crash zoom's window is ramped to three frames", async () => {
    const target = project();
    const [done] = await runBatch(target, BatchSchema.parse([cameraItem('crash-zoom-in', 'assets/clips/shot-004.mp4')]), {
      log: false,
      providerFactory: factory(zoomClip),
      cacheKey: { test: randomUUID() },
    });

    const filed = join(target.paths.root, 'assets/clips/shot-004.mp4');
    expect(frameCount(filed)).toBe(65);
    expect(done!.result!.files[0]).toBeDefined();
    expect(manifestLines(target)[0]).toMatchObject({
      cameraShot: 'crash-zoom-in',
      zoomWindow: [48, 110],
      zoomFactor: 20.7,
    });
  });

  it('ST-216: A clip without a clear zoom is filed unchanged', async () => {
    const target = project();
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    await runBatch(target, BatchSchema.parse([cameraItem('crash-zoom-out', 'assets/clips/shot-001.mp4')]), {
      providerFactory: factory(stillClip),
      cacheKey: { test: randomUUID() },
    });

    const filed = join(target.paths.root, 'assets/clips/shot-001.mp4');
    expect(readFileSync(filed).equals(readFileSync(stillClip))).toBe(true);
    expect(lines).toContain('crash-zoom-out: no zoom window found, clip left as rendered');
  });

  it('ST-216: Another camera shot is not ramped', async () => {
    const target = project();
    await runBatch(target, BatchSchema.parse([cameraItem('dolly-zoom', 'assets/clips/shot-004.mp4')]), {
      log: false,
      providerFactory: factory(zoomClip),
      cacheKey: { test: randomUUID() },
    });

    const filed = join(target.paths.root, 'assets/clips/shot-004.mp4');
    expect(readFileSync(filed).equals(readFileSync(zoomClip))).toBe(true);
    expect(frameCount(filed)).toBe(124);
  });

  it('reuses a ramped crash-zoom cache entry and logs the ramp', async () => {
    const target = project();
    const cacheKey = { test: randomUUID() };
    let providerCalls = 0;
    const providerFactory = () => new ClipProvider(zoomClip, () => void (providerCalls += 1));
    const item = cameraItem('crash-zoom-in', 'assets/clips/shot-004.mp4');
    await runBatch(target, BatchSchema.parse([item]), { log: false, providerFactory, cacheKey });

    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
    const [second] = await runBatch(target, BatchSchema.parse([item]), { providerFactory, cacheKey });

    expect(providerCalls).toBe(1);
    expect(second!.result!.cached).toBe(true);
    expect(frameCount(join(target.paths.root, 'assets/clips/shot-004.mp4'))).toBe(65);
    const manifest = manifestLines(target);
    expect(manifest).toHaveLength(2);
    expect(manifest[1]).toMatchObject({
      cameraShot: 'crash-zoom-in',
      zoomWindow: [48, 110],
      zoomFactor: 20.7,
      cached: true,
    });
    expect(lines).toContain('crash-zoom-in: zoom window 48-110 frames, sped up 20.7x to 3 frames');
  });

  it('does not reuse a pre-ramp unramped cache entry', async () => {
    const target = project();
    const cacheKey = { test: randomUUID() };
    const item = cameraItem('crash-zoom-in', 'assets/clips/shot-004.mp4');
    const [dry] = await runBatch(target, BatchSchema.parse([item]), { dryRun: true, log: false });
    const outputDir = join(target.paths.assets, 'video', 'reference_to_video');
    const request = toRequest(dry!.resolved, target.config.formats.master, outputDir, target.paths.root);
    // What ST-215 cached: the provider's raw clip under the key without a post-process marker.
    const oldRunner = new GenerationRunner({
      provider: new ClipProvider(zoomClip),
      cacheDir: join(repoRoot(), '.cache', 'generations'),
      manifestPath: join(target.paths.assets, 'old-manifest.jsonl'),
      cacheKey,
    });
    const old = await oldRunner.run(request);
    expect(frameCount(old.files[0]!)).toBe(124);

    let providerCalls = 0;
    const [done] = await runBatch(target, BatchSchema.parse([item]), {
      log: false,
      providerFactory: () => new ClipProvider(zoomClip, () => void (providerCalls += 1)),
      cacheKey,
    });

    expect(providerCalls).toBe(1);
    expect(done!.result!.cached).toBe(false);
    expect(frameCount(join(target.paths.root, 'assets/clips/shot-004.mp4'))).toBe(65);
    expect(manifestLines(target)[0]).toMatchObject({ zoomWindow: [48, 110], zoomFactor: 20.7 });
  });
});
