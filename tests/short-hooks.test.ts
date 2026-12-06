import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { DefaultsSchema } from '../packages/core/src/index.ts';
import { cutShort } from '../packages/cli/src/short.ts';
import { cleanupFixtures, fixture } from './helpers/release-fixture.ts';

// The cut runs against a fake ffmpeg: it records its arguments and writes the output file, and ffprobe
// answers for the 9:16 render and for the Short that was cut (the length ffmpeg was asked for).
const ffmpegCalls: string[][] = [];
vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>();
  return {
    ...real,
    execFileSync: (command: string, args: string[] = []) => {
      if (command === 'which') return '';
      if (command.endsWith('ffprobe')) {
        const file = args.at(-1) ?? '';
        const asked = ffmpegCalls.at(-1);
        const duration = file.endsWith('-9x16.mp4') && asked ? Number(asked[asked.indexOf('-t') + 1]) : 100;
        return JSON.stringify({ streams: [{ width: 1080, height: 1920 }], format: { duration: String(duration) } });
      }
      ffmpegCalls.push(args);
      writeFileSync(args.at(-1)!, 'short');
      return '';
    },
  };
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

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works' });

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
    });
    const audio = call[call.indexOf('-af') + 1]!;
    expect(audio).toContain('min(1,t/0.02)');
    expect(audio).toContain('/0.4))');
  });

  it('ST-125: A cut outside the Short target warns with the configured range', async () => {
    const { dir, root } = await project({ min: 12, max: 18 });

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '86.5', name: 'Z1-works' });

    expect((await recordOf(dir)).duration).toBe(25);
    expect(warnings()).toContain('25.0 s is outside the 12–18 s target.');
  });

  it('ST-125: A start that is no line or word names no hook line', async () => {
    const { dir, root } = await project();

    await cutShort({ projectDir: dir, root, from: 'section:chorus_1', to: 'downbeat:40', name: 'Z1-works' });

    expect(warnings()).toEqual(['The Short does not start on a line or word: "section:chorus_1" names no hook line.']);
    expect(await recordOf(dir)).not.toHaveProperty('start_line');
  });

  it('ST-125: An end off the bar boundary warns', async () => {
    const { dir, root } = await project();

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: '75.30', name: 'Z1-works' });

    expect(warnings()).toEqual([
      'The Short does not end on a bar boundary (75.30 s); the nearest downbeats are downbeat:39 (74.00 s) and downbeat:40 (76.00 s).',
    ]);
    expect((await readdir(join(dir, 'renders', 'shorts'))).includes('Z1-works-9x16.mp4')).toBe(true);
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
    await writeFile(join(shorts, 'Z1-works-opening-0.jpg'), 'x');
    await writeFile(join(shorts, 'Z2-other-opening-0.jpg'), 'x');

    await cutShort({ projectDir: dir, root, from: 'line:l24', to: 'downbeat:40', name: 'Z1-works' });

    expect((await readdir(shorts)).filter((file) => file.includes('opening'))).toEqual(['Z2-other-opening-0.jpg']);
  });
});
