import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse, stringify } from 'yaml';
import { DefaultsSchema, POST_CREDITS_SCENE_ARTIFACT, ScriptSchema, postCreditsSceneHash } from '../packages/core/src/index.ts';
import type { Timing } from '../packages/core/src/index.ts';
import { cutShort, shortWindow, type ShortDeps } from '../packages/cli/src/short.ts';
import { readShortRecord, shortRecordPath } from '../packages/cli/src/release-files.ts';
import { cleanupFixtures, episodeFixture, fixture } from './helpers/release-fixture.ts';

// The cut runs against fake media tools: ffmpeg records its arguments and writes the output file, and the
// probe answers for the 9:16 render and for the Short that was cut (the length ffmpeg was asked for).
const ffmpegCalls: string[][] = [];
const NOW = new Date('2026-12-06T10:00:00.000Z');
const deps = (shortProbe?: { width: number; height: number }): ShortDeps => ({
  now: () => NOW,
  ffmpeg: (args) => {
    ffmpegCalls.push(args);
    writeFileSync(args.at(-1)!, 'short');
  },
  probe: (path) => {
    const asked = ffmpegCalls.at(-1);
    const isShort = path.endsWith('-9x16.mp4') && asked !== undefined && !path.endsWith('/renders/9x16.mp4');
    if (!isShort) return { width: 1080, height: 1920, duration: 100 };
    return { ...(shortProbe ?? { width: 1080, height: 1920 }), duration: Number(asked[asked.indexOf('-t') + 1]) };
  },
});

afterEach(cleanupFixtures);
beforeEach(() => {
  ffmpegCalls.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

/** The demo project with a 100 s song: line "l24" at 61.50 s, section "chorus_1" at 60 s, downbeat 39 at 74 s and 40 at 76 s. */
async function project(target?: { min: number; max: number }): Promise<{ dir: string; root: string }> {
  const dir = await fixture();
  const root = join(dirname(dir), '..');
  const timing = JSON.parse(await readFile(join(dir, 'timing.json'), 'utf8'));
  timing.audio.duration = 100;
  timing.sections = [
    { id: 'intro', label: 'Intro', start: 0, end: 60, confidence: 0.99, sources: ['tag'] },
    { id: 'chorus_1', label: 'Chorus 1', start: 60, end: 90, confidence: 0.99, sources: ['tag'] },
    { id: 'outro', label: 'Outro', start: 90, end: 100, confidence: 0.99, sources: ['tag'] },
  ];
  timing.lines = [
    { id: 'l24', section: 'chorus_1', start: 61.5, end: 64, text: 'Neon rain', words: [{ text: 'Neon', start: 61.5, end: 62.5 }, { text: 'rain', start: 62.5, end: 64 }] },
  ];
  timing.downbeats = [...Array.from({ length: 39 }, (_, i) => i * 1.8), 74, 76, 78];
  timing.beats = timing.downbeats;
  await writeFile(join(dir, 'timing.json'), JSON.stringify(timing));
  await writeFile(join(dir, 'timing.overrides.json'), JSON.stringify({ version: 1, sections: [], lines: [], words: [] }));
  await mkdir(join(root, 'config'), { recursive: true });
  const defaults = await readFile(join(process.cwd(), 'config', 'defaults.yaml'), 'utf8');
  await writeFile(join(root, 'config', 'defaults.yaml'), target ? `${defaults}\nshorts:\n  target_seconds:\n    min: ${target.min}\n    max: ${target.max}\n` : defaults);
  return { dir, root };
}

const warnings = () => vi.mocked(console.warn).mock.calls.map((call) => String(call[0]).replace(/^Warning: /, ''));
const recordOf = async (dir: string) => JSON.parse(await readFile(join(dir, 'renders', 'shorts', 'Z1-works.short.json'), 'utf8'));

describe('a Short on a hook line', () => {
  it('ST-125: A Short cut on a hook line records its cut', async () => {
    const { dir, root } = await project();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    const call = ffmpegCalls[0]!;
    expect(call[call.indexOf('-t') + 1]).toBe('14.500');
    expect(warnings()).toEqual([]);
    const sha256 = createHash('sha256').update(await readFile(join(dir, 'renders', '9x16.mp4'))).digest('hex');
    expect(await recordOf(dir)).toMatchObject({
      version: 1,
      name: 'Z1-works',
      from: 'line:l24',
      to: 'downbeat:40',
      start: 61.5,
      end: 76,
      duration: 14.5,
      fps: 30,
      loop: false,
      start_line: 'l24',
      source: { file: 'renders/9x16.mp4', sha256 },
      cut_at: '2026-12-06T10:00:00.000Z',
    });
    const audio = call[call.indexOf('-af') + 1]!;
    expect(audio).toContain('min(1,t/0.02)');
    expect(audio).toContain('/0.4))');
  });

  it('ST-125: A cut outside the Short target warns with the configured range', async () => {
    const { dir, root } = await project({ min: 12, max: 18 });

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '86.5', name: 'Z1-works', deps: deps() });

    expect((await recordOf(dir)).duration).toBe(25);
    expect(warnings()).toContain('25.0 s is outside the 12–18 s target.');
  });

  it('ST-125: A start that is no line or word names no hook line', async () => {
    const { dir, root } = await project();

    await cutShort({ projectDir: dir, root, from: 'section:chorus_1', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    expect(warnings()).toEqual(['The Short does not start on a line or word: "section:chorus_1" names no hook line.']);
    expect(await recordOf(dir)).not.toHaveProperty('start_line');
  });

  it('ST-125: An end off the bar boundary warns', async () => {
    const { dir, root } = await project();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '75.30', name: 'Z1-works', deps: deps() });

    expect(warnings()).toEqual([
      'The Short does not end on a bar boundary (75.30 s); the nearest downbeats are downbeat:39 (74.00 s) and downbeat:40 (76.00 s).',
    ]);
    expect((await readdir(join(dir, 'renders', 'shorts'))).includes('Z1-works-9x16.mp4')).toBe(true);
  });
});

describe('a loop cut', () => {
  const everyTwoSeconds = (until: number) => Array.from({ length: Math.floor(until / 2) + 1 }, (_, i) => i * 2);

  /** The project with a downbeat every 2.00 s from 0 s. */
  async function loopProject() {
    const made = await project();
    const timing = JSON.parse(await readFile(join(made.dir, 'timing.json'), 'utf8'));
    timing.downbeats = everyTwoSeconds(100);
    timing.beats = timing.downbeats;
    await writeFile(join(made.dir, 'timing.json'), JSON.stringify(timing));
    return made;
  }
  /** The project as a music video whose song ends at 78.20 s and is followed by a post-credits scene. */
  async function songWithScene() {
    const made = await project();
    const timing = JSON.parse(await readFile(join(made.dir, 'timing.json'), 'utf8'));
    timing.audio.duration = 78.2;
    timing.sections = [
      { id: 'intro', label: 'Intro', start: 0, end: 60, confidence: 1, sources: [] },
      { id: 'chorus_1', label: 'Chorus 1', start: 60, end: 78.2, confidence: 1, sources: [] },
    ];
    timing.downbeats = everyTwoSeconds(82);
    timing.beats = timing.downbeats;
    await writeFile(join(made.dir, 'timing.json'), JSON.stringify(timing));
    const script = ScriptSchema.parse({
      version: 1,
      scenes: [{ id: 'after', set: 'hallway', description: 'The singer comes back.', lines: [{ id: 'hello', kind: 'dialogue', speaker: 'mila', text: 'Hallo?' }] }],
    });
    await writeFile(join(made.dir, 'script.yaml'), stringify(script));
    const hash = postCreditsSceneHash(script);
    const state = JSON.parse(await readFile(join(made.dir, 'state.json'), 'utf8')) as { artifacts: Record<string, string> };
    state.artifacts[POST_CREDITS_SCENE_ARTIFACT] = hash;
    await writeFile(join(made.dir, 'state.json'), JSON.stringify(state));
    const scene = {
      ...timing,
      audio: { ...timing.audio, path: 'audio/post-credits.wav', duration: 5 },
      sections: [{ id: 'after', label: 'after', start: 0, end: 5, confidence: 1, sources: [] }],
      lines: [{ id: 'hello', section: 'after', start: 1, end: 3, text: 'Hallo?', words: [] }],
      downbeats: [],
      beats: [],
      meta: { generator: 'post-credits-track', scene: hash },
    };
    await writeFile(join(made.dir, 'timing.post-credits.json'), JSON.stringify(scene));
    await writeFile(join(made.dir, 'audio', 'post-credits.wav'), 'RIFF scene');
    return made;
  }
  const logs = () => vi.mocked(console.log).mock.calls.map((call) => String(call[0]));
  const writtenFor = async (dir: string) =>
    (await readdir(join(dir, 'renders', 'shorts')).catch(() => [] as string[])).filter((file) => file.startsWith('Z1-works') || file.startsWith('E1-door'));

  it('ST-126: A loop cut lasts whole bars from its start', async () => {
    const { dir, root } = await loopProject();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '77.80', name: 'Z1-works', loop: true, deps: deps() });

    expect(await recordOf(dir)).toMatchObject({ start: 61.5, end: 77.5, duration: 16, loop: true, bars: 8 });
    expect(logs()).toContain('Loop: end moved from 77.80 s to 77.50 s (8 bars).');
    expect(warnings()).toEqual([]);
  });

  it('ST-126: A loop cut has no fade-out', async () => {
    const { dir, root } = await loopProject();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '77.80', name: 'Z1-works', loop: true, deps: deps() });

    const call = ffmpegCalls[0]!;
    const audio = call[call.indexOf('-af') + 1]!;
    expect(audio).toContain('min(1,t/0.02)');
    expect(audio).not.toContain('max(0,');
  });

  it('ST-126: A timing without downbeats refuses a loop cut', async () => {
    const { dir, root } = await episodeFixture({ seconds: 200 });
    await mkdir(join(root, 'config'), { recursive: true });
    await writeFile(join(root, 'config', 'defaults.yaml'), await readFile(join(process.cwd(), 'config', 'defaults.yaml'), 'utf8'));
    const timing = JSON.parse(await readFile(join(dir, 'timing.json'), 'utf8'));
    expect(timing.downbeats ?? []).toEqual([]);
    timing.lines = [
      { id: 's2-l3', section: timing.sections[0].id, start: 100, end: 104, text: 'Who is there', words: [] },
      { id: 's2-l5', section: timing.sections[0].id, start: 110, end: 116, text: 'The door', words: [] },
    ];
    await writeFile(join(dir, 'timing.json'), JSON.stringify(timing));
    expect(timing.audio.duration).toBeGreaterThan(180);

    await expect(
      cutShort({ projectDir: dir, root, from: 'line:s2-l3', to: 'line:s2-l5:end', name: 'E1-door', loop: true, deps: deps() }),
    ).rejects.toThrow('--loop needs bars, and this timing has no downbeats.');

    expect(ffmpegCalls).toEqual([]);
    expect(await writtenFor(dir)).toEqual([]);
  });

  it('ST-126: A moved end after the song is refused', async () => {
    const { dir, root } = await songWithScene();

    await expect(
      cutShort({ projectDir: dir, root, from: 'line:l24', to: '79.90', name: 'Z1-works', loop: true, deps: deps() }),
    ).rejects.toThrow(/ends at 79\.50 s, after the song ends at 78\.20 s/);

    expect(ffmpegCalls).toEqual([]);
    expect(await writtenFor(dir)).toEqual([]);
  });

  it('prints the bars alone when the end does not move', async () => {
    const { dir, root } = await loopProject();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '77.50', name: 'Z1-works', loop: true, deps: deps() });

    expect(logs()).toContain('Loop: 8 bars.');
    expect(await recordOf(dir)).toMatchObject({ end: 77.5, bars: 8 });
  });

  it('refuses a start with no downbeat a bar after it', () => {
    const timing = { audio: { duration: 100 }, downbeats: [0, 2, 4], lines: [] } as unknown as Timing;

    expect(() => shortWindow('3', '4', timing, 30, { loop: true })).toThrow(/--loop needs a downbeat after 3\.00 s and one bar after it/);
    expect(() => shortWindow('4', '4.5', timing, 30, { loop: true })).toThrow(/--loop needs a downbeat after 4\.00 s/);
    expect(shortWindow('2', '4', timing, 30, { loop: true })).toMatchObject({ end: 4, loop: { bars: 1 } });
  });
});

describe('the Short target in config/defaults.yaml', () => {
  it('is 10 and 20 s when unset and refuses a range the schema forbids', () => {
    const base = parse('version: 1\nformats:\n  master: {}\nbudget: {minimum_usd: 5, suggested_usd: 50}\nrender: {}\nretries: {}\n');
    expect(DefaultsSchema.parse(base).shorts.target_seconds).toEqual({ min: 10, max: 20 });
    for (const target of [{ min: 0.5, max: 20 }, { min: 10, max: 61 }, { min: 20, max: 20 }]) {
      expect(DefaultsSchema.safeParse({ ...base, shorts: { target_seconds: target } }).success, JSON.stringify(target)).toBe(false);
    }
  });

  it('a new cut removes the opening frames of that Short only', async () => {
    const { dir, root } = await project();
    const shorts = join(dir, 'renders', 'shorts');
    for (const file of ['Z1-works-opening-0.jpg', 'Z1-works-opening-3.jpg', 'Z2-other-opening-0.jpg', 'Z1-works-opening-a.jpg', 'Z1-works-opening-0.jpg.bak']) {
      await writeFile(join(shorts, file), 'x');
    }
    // A Short whose name only starts like the one that is cut keeps its frames.
    await writeFile(join(shorts, 'Z1-opening-0.jpg'), 'x');
    await writeFile(join(shorts, 'Z1-opening-a-opening-0.jpg'), 'x');

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1', deps: deps() });

    expect((await readdir(shorts)).filter((file) => file.includes('opening')).sort()).toEqual([
      'Z1-opening-a-opening-0.jpg',
      'Z1-works-opening-0.jpg',
      'Z1-works-opening-0.jpg.bak',
      'Z1-works-opening-3.jpg',
      'Z1-works-opening-a.jpg',
      'Z2-other-opening-0.jpg',
    ]);
  });

  it('a failed re-cut leaves neither the old record nor its opening frames', async () => {
    const { dir, root } = await project();
    const shorts = join(dir, 'renders', 'shorts');
    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });
    await writeFile(join(shorts, 'Z1-works-opening-0.jpg'), 'x');

    await expect(
      cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps({ width: 1920, height: 1080 }) }),
    ).rejects.toThrow(/failed its checks/);

    expect((await readdir(shorts)).filter((file) => file.startsWith('Z1-works-opening') || file.endsWith('.short.json'))).toEqual([]);
  });

  it('a Short record that breaks the schema is refused on write and on read', async () => {
    const { dir, root } = await project();
    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });
    const renders = join(dir, 'renders');
    expect(((await readShortRecord(renders, 'Z1-works')) as { start_line?: string })?.start_line).toBe('l24');
    const path = shortRecordPath(renders, 'Z1-works');
    await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, 'utf8')), source: { file: 'renders/9x16.mp4', sha256: 'nope' } }));
    await expect(readShortRecord(renders, 'Z1-works')).rejects.toThrow();
  });
});

describe('a Short and the Short openers', () => {
  const shot = (id: string, seconds: number, opener: boolean, line?: string) => ({
    id,
    section: 'chorus_1',
    start: line ? { type: 'line', id: line, edge: 'start' } : { type: 'time', seconds },
    end: { type: 'time', seconds: seconds + 5 },
    source: 'motion',
    description: id,
    motion: { component: 'TitleCard' },
    ...(opener ? { shortOpener: true } : {}),
  });
  const withStoryboard = async (dir: string, shots: ReturnType<typeof shot>[]) => {
    const path = join(dir, 'storyboard.yaml');
    const storyboard = parse(await readFile(path, 'utf8'));
    await writeFile(path, stringify({ ...storyboard, shots }));
  };

  it('ST-134: A Short on an opener names it', async () => {
    const { dir, root } = await project();
    await withStoryboard(dir, [shot('shot-004', 10, true), shot('shot-012', 61.5, true, 'l24'), shot('shot-020', 80, true)]);

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    expect(await recordOf(dir)).toMatchObject({ opener: 'shot-012' });
    expect(warnings().filter((text) => text.includes('Short opener'))).toEqual([]);
  });

  it('ST-134: A Short beside the openers warns', async () => {
    const { dir, root } = await project();
    const timing = JSON.parse(await readFile(join(dir, 'timing.json'), 'utf8'));
    timing.lines.push({ id: 'l30', section: 'chorus_1', start: 66, end: 68, text: 'Blue sky', words: [{ text: 'Blue', start: 66, end: 67 }, { text: 'sky', start: 67, end: 68 }] });
    await writeFile(join(dir, 'timing.json'), JSON.stringify(timing));
    await withStoryboard(dir, [shot('shot-004', 10, true), shot('shot-012', 61.5, true, 'l24'), shot('shot-015', 64, false), shot('shot-020', 80, true)]);

    await cutShort({ projectDir: dir, root, from: 'line:l30', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    expect(await recordOf(dir)).not.toHaveProperty('opener');
    expect((await readdir(join(dir, 'renders', 'shorts'))).includes('Z1-works-9x16.mp4')).toBe(true);
    expect(warnings()).toContain('The Short does not start on a Short opener; the storyboard marks shot-004, shot-012, shot-020.');
  });

  it('ST-134: A Short beside an opener whose start does not resolve warns and names it', async () => {
    const { dir, root } = await project();
    await withStoryboard(dir, [shot('shot-004', 10, true, 'l99')]);

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    expect(await recordOf(dir)).not.toHaveProperty('opener');
    expect(warnings()).toContain('The Short does not start on a Short opener; the storyboard marks shot-004 (start not resolvable).');
  });

  it('ST-134: A storyboard without openers gives no warning', async () => {
    const { dir, root } = await project();
    await withStoryboard(dir, [shot('shot-004', 10, false), shot('shot-012', 61.5, false)]);

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works', deps: deps() });

    expect(await recordOf(dir)).not.toHaveProperty('opener');
    expect(warnings().filter((text) => text.includes('Short opener'))).toEqual([]);
  });
});
