import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { imageSize } from '../packages/cli/src/clip-options.ts';
import { checkShortOpening, openingExitCode, parseOpeningAnswer, type ShortOpeningDeps } from '../packages/cli/src/short-opening.ts';
import { cleanupFixtures, fixture, jpeg } from './helpers/release-fixture.ts';

// The check runs against fake media tools and a fake judge: no ffmpeg, no `claude`.

const NOW = new Date('2026-12-06T10:00:00.000Z');
const SHARES = [0.97, 0.4, 0.05, 0];

const STAY = [
  'VERDICT: STAY',
  'SEES: a laptop on fire in a dark room',
  'STOPPER: a burning laptop',
  'WITHOUT_SOUND: yes',
  'FIRST_LINE: hook',
  'TEXT_READABLE: no text',
  'SUBJECT_HEIGHT: 60%',
  'EMPTY_OR_DARK: 30%',
  'BOTTOM_15: floor and a cable',
  'REASON: something happens at once',
].join('\n');
const SWIPE = STAY.replace('VERDICT: STAY', 'VERDICT: SWIPE').replace('something happens at once', 'a calm room, nothing happens');

interface Rig {
  deps: ShortOpeningDeps;
  extracted: { seconds: number; output: string }[];
  prompts: string[];
  dirs: { dir: string; files: string[] }[];
}

function rig(answer: string, duration = 14.5): Rig {
  const extracted: Rig['extracted'] = [];
  const prompts: string[] = [];
  const dirs: Rig['dirs'] = [];
  const shares = [...SHARES];
  return {
    extracted,
    prompts,
    dirs,
    deps: {
      now: () => NOW,
      probe: () => ({ width: 1080, height: 1920, duration }),
      extractFrame: (_video, seconds, output) => {
        extracted.push({ seconds, output });
        writeFileSync(output, jpeg(360, 640));
      },
      nearBlack: () => shares.shift() ?? 0,
      judge: async (prompt, dir) => {
        prompts.push(prompt);
        dirs.push({ dir, files: readdirSync(dir).sort() });
        return answer;
      },
    },
  };
}

async function withShort(name: string, record?: object): Promise<string> {
  const dir = await fixture();
  const shorts = join(dir, 'renders', 'shorts');
  await mkdir(shorts, { recursive: true });
  await writeFile(join(shorts, `${name}-9x16.mp4`), `short ${name}`);
  if (record) await writeFile(join(shorts, `${name}.short.json`), JSON.stringify(record));
  return dir;
}

const CUT = {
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
  source: { file: 'renders/9x16.mp4', sha256: 'a'.repeat(64) },
  cut_at: '2026-12-06T09:00:00.000Z',
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(cleanupFixtures);

describe('the opening check', () => {
  it('ST-127: A Short judged STAY keeps its opening check', async () => {
    const dir = await withShort('Z1-works', CUT);
    const { deps, extracted, prompts, dirs } = rig(STAY);

    const opening = await checkShortOpening({ projectDir: dir, name: 'Z1-works', deps });

    const shorts = join(dir, 'renders', 'shorts');
    const names = ['0000', '0500', '1000', '2000'].map((time) => `Z1-works-opening-${time}.jpg`);
    expect((await readdir(shorts)).filter((file) => file.includes('-opening-')).sort()).toEqual(names);
    expect(extracted.map((frame) => frame.seconds)).toEqual([0, 0.5, 1, 2]);
    // The judge got the four frames as copies under neutral names in a temp dir, and no other path.
    expect(prompts).toHaveLength(1);
    const prompt = prompts[0]!;
    const { dir: frameDir, files } = dirs[0]!;
    expect(files).toEqual(['frame-1.jpg', 'frame-2.jpg', 'frame-3.jpg', 'frame-4.jpg']);
    const rest = files.reduce((text, file) => text.replaceAll(join(frameDir, file), ''), prompt);
    for (const file of files) expect(prompt).toContain(join(frameDir, file));
    for (const secret of [dir, basename(dir), 'Z1-works', 'renders', 'projects']) {
      expect(prompt).not.toContain(secret);
      expect(frameDir).not.toContain(secret);
    }
    expect(rest).not.toContain('/');
    expect(rest).not.toMatch(/storyboard|treatment|brief|lyrics|\.yaml/i);
    expect(existsSync(frameDir)).toBe(false);
    for (const share of ['0.97', '0.40', '0.05', '0.00']) expect(prompt).toContain(share);
    // The record keeps the cut and gains the opening check.
    const record = JSON.parse(await readFile(join(shorts, 'Z1-works.short.json'), 'utf8'));
    expect(record).toMatchObject({ ...CUT, opening: { verdict: 'STAY', stopper: 'a burning laptop', without_sound: true, first_line: 'hook', text_readable: 'no text', subject_height: 60, empty_or_dark: 30, near_black: SHARES, judged_at: NOW.toISOString() } });
    expect(record.opening.frames).toEqual(names.map((name) => `renders/shorts/${name}`));
    expect(opening.verdict).toBe('STAY');
    expect(JSON.parse(vi.mocked(console.log).mock.calls.at(-1)![0] as string)).toEqual(record.opening);
    expect(openingExitCode(opening)).toBe(0);
  });

  it('ST-127: A Short judged SWIPE ends with exit code 2', async () => {
    const dir = await withShort('Z1-intro');
    const { deps } = rig(SWIPE);

    const opening = await checkShortOpening({ projectDir: dir, name: 'Z1-intro', deps });

    const record = JSON.parse(await readFile(join(dir, 'renders', 'shorts', 'Z1-intro.short.json'), 'utf8'));
    expect(Object.keys(record).sort()).toEqual(['name', 'opening', 'version']);
    expect(record).toMatchObject({ name: 'Z1-intro', opening: { verdict: 'SWIPE', reason: 'a calm room, nothing happens' } });
    expect(opening.verdict).toBe('SWIPE');
    expect(openingExitCode(opening)).toBe(2);
    expect(openingExitCode({ ...opening, verdict: 'STAY' })).toBe(0);
  });

  it('ST-127: An answer without a verdict records nothing', async () => {
    const dir = await withShort('Z1-works', CUT);
    const { deps } = rig('Looks fine to me.');

    await expect(checkShortOpening({ projectDir: dir, name: 'Z1-works', deps })).rejects.toThrow("No opening verdict in the judge's answer: Looks fine to me.");

    const record = JSON.parse(await readFile(join(dir, 'renders', 'shorts', 'Z1-works.short.json'), 'utf8'));
    expect(record).toEqual(CUT);
    expect(record.opening).toBeUndefined();
  });

  it('ST-127: A Short that does not exist is refused', async () => {
    const dir = await fixture();
    const { deps, prompts, extracted } = rig(STAY);

    await expect(checkShortOpening({ projectDir: dir, name: 'Z9-none', deps })).rejects.toThrow(
      'renders/shorts/Z9-none-9x16.mp4 is missing; cut it with short first.',
    );

    expect(prompts).toEqual([]);
    expect(extracted).toEqual([]);
  });
});

describe('the judge answer and the frames', () => {
  it('a time past the Short end gives its last frame', async () => {
    const dir = await withShort('Z1-works', CUT);
    const { deps, extracted } = rig(STAY, 1.5);

    await checkShortOpening({ projectDir: dir, name: 'Z1-works', deps });

    expect(extracted.map((frame) => frame.seconds)).toEqual([0, 0.5, 1, 1.45]);
  });

  it('an answer that lacks a field or has a non-number is refused and records nothing', async () => {
    const dir = await withShort('Z1-works', CUT);
    for (const answer of [STAY.replace(/^SUBJECT_HEIGHT.*$/m, ''), STAY.replace('SUBJECT_HEIGHT: 60%', 'SUBJECT_HEIGHT: big')]) {
      await expect(checkShortOpening({ projectDir: dir, name: 'Z1-works', deps: rig(answer).deps })).rejects.toThrow(/SUBJECT_HEIGHT/);
    }
    expect(JSON.parse(await readFile(join(dir, 'renders', 'shorts', 'Z1-works.short.json'), 'utf8'))).toEqual(CUT);
  });

  it('reads the judge in the text of a claude -p JSON run and through markdown emphasis', () => {
    const wrapped = JSON.stringify({ type: 'result', is_error: false, result: STAY });
    expect(parseOpeningAnswer(wrapped).verdict).toBe('STAY');
    expect(() => parseOpeningAnswer(JSON.stringify({ is_error: true, result: 'boom' }))).toThrow(/boom/);
    expect(parseOpeningAnswer(`**VERDICT:** SWIPE\n${STAY.split('\n').slice(1).join('\n')}`).verdict).toBe('SWIPE');
  });

  it('doubt is SWIPE: an answer naming both verdicts or echoing the template is a SWIPE', () => {
    expect(parseOpeningAnswer(STAY.replace('VERDICT: STAY', 'VERDICT: STAY|SWIPE')).verdict).toBe('SWIPE');
    expect(parseOpeningAnswer(`${STAY}\nVERDICT: SWIPE`).verdict).toBe('SWIPE');
    expect(parseOpeningAnswer(STAY).verdict).toBe('STAY');
  });

  it('a Short name with the render suffix names the same Short, and a bad name is refused', async () => {
    const dir = await withShort('Z1-works');
    await checkShortOpening({ projectDir: dir, name: 'Z1-works-9x16.mp4', deps: rig(STAY).deps });
    await expect(checkShortOpening({ projectDir: dir, name: '../x', deps: rig(STAY).deps })).rejects.toThrow(/letters, digits, and dashes/);
  });
});

const ffmpeg = resolveBinary('ffmpeg');
const hasFfmpeg = spawnSync(ffmpeg, ['-version']).status === 0;

describe('the real media tools', () => {
  it.skipIf(!hasFfmpeg)('extracts 360x640 frames and measures their near-black share with ffmpeg', async () => {
    const dir = await withShort('Z1-real');
    const video = join(dir, 'renders', 'shorts', 'Z1-real-9x16.mp4');
    // One black second, then a white one, 1080x1920 at 10 fps.
    execFileSync(
      ffmpeg,
      ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=1080x1920:r=10:d=1', '-f', 'lavfi', '-i', 'color=white:s=1080x1920:r=10:d=1.5', '-filter_complex', 'concat=n=2:v=1:a=0', '-pix_fmt', 'yuv420p', video],
    );
    const { deps } = rig(STAY);
    await checkShortOpening({ projectDir: dir, name: 'Z1-real', deps: { judge: deps.judge, now: deps.now } });

    const record = JSON.parse(await readFile(join(dir, 'renders', 'shorts', 'Z1-real.short.json'), 'utf8'));
    for (const frame of record.opening.frames as string[]) expect(imageSize(join(dir, frame))).toEqual({ width: 360, height: 640 });
    // 0 s and 0.5 s lie in the black second, 1 s and 2 s (past the end, so the last frame) in the white one.
    expect(record.opening.near_black).toEqual([1, 1, 0, 0]);
  });
});
