// ST-245: the ripple command changes one detail of a filed clip from one edited frame and files the next attempt.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { resolveBinary } from '../packages/cli/src/media.ts';
import { rippleClip } from '../packages/cli/src/ripple.ts';
import { MockProvider, type Operation, type Provider, type ProviderInput } from '../packages/providers/src/index.ts';

const temporary: string[] = [];
afterEach(() => {
  for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true });
});
const media = mkdtempSync(join(tmpdir(), 'cs-ripple-clip-media-'));
afterAll(() => rmSync(media, { recursive: true, force: true }));

/** A 5 s clip at 24 fps with sound. */
let source: Buffer;
beforeAll(() => {
  const path = join(media, 'clip.mp4');
  execFileSync(resolveBinary('ffmpeg'), [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc2=s=128x72:r=24:d=5',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:d=5',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path,
  ]);
  source = readFileSync(path);
}, 60_000);

/** A copy of the demo project on the mock provider with shot-004's filed clip, whose last reviewed attempt is 2. */
function project(): string {
  const directory = mkdtempSync(join(tmpdir(), 'cs-ripple-clip-'));
  temporary.push(directory);
  const root = join(directory, 'demo');
  cpSync(join(process.cwd(), 'projects/demo'), root, {
    recursive: true,
    filter: (path) => !/\/(assets|renders|\.cache)(\/|$)/.test(path),
  });
  mkdirSync(join(root, 'assets/clips'), { recursive: true });
  writeFileSync(join(root, 'assets/clips/shot-004.mp4'), source);
  mkdirSync(join(root, 'assets/review'), { recursive: true });
  const verdict = { image: 'assets/review/frames/shot-004.png', subject: 'shot-004', attempt: 2, verdict: 'fail', score: 0.4, issues: ['raincoat'], fix_prompt: '', reviewedAt: '2026-12-19T09:00:00.000Z', clip: 'assets/clips/shot-004.mp4' };
  writeFileSync(join(root, 'assets/review/verdicts.jsonl'), `${JSON.stringify(verdict)}\n`);
  return root;
}

/** The mock provider, recording what each operation is asked. */
function recorder() {
  const calls: { operation: Operation; input: ProviderInput }[] = [];
  const mock = new MockProvider();
  const factory = (): Provider =>
    new Proxy(mock, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (typeof value !== 'function' || key === 'fingerprint') return value;
        return (input: ProviderInput) => {
          calls.push({ operation: key as Operation, input });
          return value.call(target, input);
        };
      },
    });
  return { calls, factory };
}

const CHANGE = 'her raincoat is red';

/** The clip's frame `n` as PNG, taken the way the command takes it. */
function frameOf(clip: string, n: number): Buffer {
  const path = join(media, `${randomUUID()}.png`);
  execFileSync(resolveBinary('ffmpeg'), ['-y', '-v', 'error', '-i', clip, '-vf', `select=eq(n\\,${n})`, '-frames:v', '1', path]);
  return readFileSync(path);
}

/** Options every test passes: the recorder's provider and a cache key of its own. */
const isolated = (factory: () => Provider) => ({ providerFactory: factory, cacheKey: { test: randomUUID() } });

describe('ripple', () => {
  it("ST-245: Ripple makes the next attempt of the shot's clip", async () => {
    const dir = project();
    const { calls, factory } = recorder();
    const result = await rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 2, prompt: CHANGE, subject: 'shot-004', ...isolated(factory) });

    const edit = calls.find((call) => call.operation === 'editImage')!;
    expect(edit.input.prompt).toBe(CHANGE);
    expect(edit.input.references![0]).toBe(join(dir, result.frame));
    // The frame at second 2 is frame 48 at 24 fps.
    expect(readFileSync(join(dir, result.frame))).toEqual(frameOf(join(dir, 'assets/clips/shot-004.mp4'), 48));
    const ripple = calls.find((call) => call.operation === 'rippleVideo')!;
    // The 120-frame clip goes as its copy filled to the Ripple's 17n+5 grid (ST-244).
    expect(ripple.input.rippleAtSeconds).toBe(2);
    expect(ripple.input.rippleClip).toMatch(/shot-004-124f\.mp4$/);
    expect(ripple.input.references).toEqual([join(dir, result.edited)]);
    expect(result).toMatchObject({ out: 'assets/clips/attempts/shot-004-a3.mp4', attempt: 3, replaced: false });
    expect(existsSync(join(dir, 'assets/clips/attempts/shot-004-a3.mp4'))).toBe(true);
    const records = readFileSync(join(dir, 'assets/review/ripples.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
    expect(records).toEqual([
      expect.objectContaining({ clip: 'assets/clips/shot-004.mp4', second: 2, change: CHANGE, edited: result.edited, attempt: 3, out: 'assets/clips/attempts/shot-004-a3.mp4', subject: 'shot-004' }),
    ]);
  });

  it('ST-245: A replaced clip keeps the old one as the previous attempt', async () => {
    const dir = project();
    const { factory } = recorder();
    await rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 2, prompt: CHANGE, subject: 'shot-004', replace: true, ...isolated(factory) });

    const attempt = readFileSync(join(dir, 'assets/clips/attempts/shot-004-a3.mp4'));
    expect(attempt).not.toEqual(source);
    expect(readFileSync(join(dir, 'assets/clips/shot-004.mp4'))).toEqual(attempt);
    expect(readFileSync(join(dir, 'assets/clips/attempts/shot-004-a2.mp4'))).toEqual(source);
  });

  it("a replaced clip is what the storyboard names as its shot's asset", async () => {
    const dir = project();
    // shot-004 as an AI clip that plays its restored clip; the Ripple replaces the clip beside it.
    const storyboard = join(dir, 'storyboard.yaml');
    const shots = readFileSync(storyboard, 'utf8').split(/(?=^  - id: )/m);
    const index = shots.findIndex((block) => block.startsWith('  - id: shot-004'));
    shots[index] = shots[index]!
      .replace('source: motion', 'source: ai-clip')
      .replace('    motion:\n      component: LyricCard\n      props: {}\n', "    prompts: { keyframe: 'rain', video: 'rain falls' }\n    asset: assets/clips/shot-004_upscaled.mp4\n");
    writeFileSync(storyboard, shots.join(''));
    const { factory } = recorder();

    const result = await rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 2, prompt: CHANGE, subject: 'shot-004', replace: true, ...isolated(factory) });

    expect(result.asset).toEqual({ status: 'written', field: 'asset', previous: 'assets/clips/shot-004_upscaled.mp4' });
    expect(readFileSync(storyboard, 'utf8')).toBe(shots.join('').replace('shot-004_upscaled.mp4', 'shot-004.mp4'));
    // Without --replace the attempt is only filed beside the clip, and the storyboard stays.
    const second = await rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 2, prompt: CHANGE, subject: 'shot-004', attempt: 4, ...isolated(factory) });
    expect(second.asset).toBeUndefined();
  });

  it('ST-245: A ripple without a change is refused', async () => {
    const dir = project();
    const { calls, factory } = recorder();
    await expect(rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 2, prompt: '  ', ...isolated(factory) })).rejects.toThrow(
      'Pass --prompt: what the edit changes in the frame.',
    );
    expect(calls).toEqual([]);
  });

  it('ST-245: A second outside the clip is refused before the edit', async () => {
    const dir = project();
    const { calls, factory } = recorder();
    await expect(rippleClip(dir, { clip: join(dir, 'assets/clips/shot-004.mp4'), at: 6, prompt: CHANGE, ...isolated(factory) })).rejects.toThrow(
      'ripple: the edited frame at 6.0 s lies outside the 5.0 s clip',
    );
    expect(calls).toEqual([]);
    expect(existsSync(join(dir, 'assets/ripples'))).toBe(false);
  });

  it('never takes the file of another attempt, and refuses an attempt number that is not one', async () => {
    const dir = project();
    const { calls, factory } = recorder();
    mkdirSync(join(dir, 'assets/clips/attempts'), { recursive: true });
    writeFileSync(join(dir, 'assets/clips/attempts/shot-004-a2.mp4'), source);
    const clip = join(dir, 'assets/clips/shot-004.mp4');
    // Without --shot the Ripple would be attempt 2, which the queue filed.
    await expect(rippleClip(dir, { clip, at: 2, prompt: CHANGE, ...isolated(factory) })).rejects.toThrow(
      'ripple: assets/clips/attempts/shot-004-a2.mp4 already exists',
    );
    for (const attempt of [Number.NaN, 0, 1, 2.5]) {
      await expect(rippleClip(dir, { clip, at: 2, prompt: CHANGE, attempt, ...isolated(factory) })).rejects.toThrow('--attempt must be a whole number of 2 or more');
    }
    expect(calls).toEqual([]);
  });
});
