import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { parse, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { BLOCKING_DEFECTS, LOOK_DEFECTS, buildReviewPrompt, parseVerdict, reviewImage } from '../packages/cli/src/review-image.ts';

describe('parseVerdict', () => {
  it('reads structured output from claude -p --output-format json', () => {
    const raw = JSON.stringify({
      type: 'result',
      is_error: false,
      result: '',
      structured_output: { verdict: 'fail', score: 4, issues: ['third arm -> remove it'], fix_prompt: 'exactly two arms' },
    });
    expect(parseVerdict(raw)).toEqual({
      verdict: 'fail',
      score: 4,
      issues: ['third arm -> remove it'],
      fix_prompt: 'exactly two arms',
    });
  });

  it('falls back to the art-director text format', () => {
    const raw = JSON.stringify({
      result: 'VERDICT: pass\nSCORE: 8\nISSUES:\n- faint glyph on cuff -> ignore\nFIX_PROMPT: none',
    });
    expect(parseVerdict(raw)).toEqual({ verdict: 'pass', score: 8, issues: ['faint glyph on cuff -> ignore'], fix_prompt: 'none' });
  });

  it('reads JSON embedded in the result text', () => {
    const raw = JSON.stringify({ result: 'Done.\n{"verdict":"pass","score":9,"issues":[],"fix_prompt":"none"}' });
    expect(parseVerdict(raw).verdict).toBe('pass');
  });

  it('throws on an error result or a missing verdict', () => {
    expect(() => parseVerdict(JSON.stringify({ is_error: true, result: 'rate limited' }))).toThrow(/rate limited/);
    expect(() => parseVerdict('no idea')).toThrow(/No verdict/);
  });
});

describe('buildReviewPrompt', () => {
  it('judges an end keyframe against prompts.endKeyframe and the keyframe, and a clip by its last frame against it', () => {
    const still = buildReviewPrompt({ projectDir: 'p', images: ['e.png'], shot: 'shot-002', neighbours: [], endKeyframe: { keyframe: 'k.png' } });
    expect(still).toContain('prompts.endKeyframe');
    expect(still).toContain('k.png');
    const clip = buildReviewPrompt({
      projectDir: 'p',
      images: ['f.png', 'm.png', 'l.png'],
      shot: 'shot-002',
      neighbours: [],
      clip: { path: 'c.mp4' },
      endCheck: { frame: 'l.png', image: 'e.png' },
    });
    expect(clip).toContain('compare its last frame l.png with it');
  });

  it('names the shot, neighbours, and focus', () => {
    const prompt = buildReviewPrompt({
      projectDir: 'projects/x',
      images: ['projects/x/assets/keyframes/shot-002.png'],
      shot: 'shot-002',
      neighbours: ['projects/x/assets/keyframes/shot-001.png'],
      focus: 'hatch lid present',
    });
    expect(prompt).toContain('storyboard shot shot-002');
    expect(prompt).toContain('shot-001.png');
    expect(prompt).toContain('hatch lid present');
  });

  it("tells the art director to read a shot's cameraShot and that a move that did not happen is a blocking defect", () => {
    const prompt = buildReviewPrompt({ projectDir: 'p', images: ['a.png'], shot: 'shot-002', neighbours: [] });
    expect(prompt).toContain('cameraShot');
    expect(prompt).toMatch(/a camera shot whose move did not happen/i);
  });
});

describe('reviewImage', () => {
  it('appends the verdict to assets/review/verdicts.jsonl', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-image-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    mkdirSync(join(project, 'assets', 'keyframes'), { recursive: true });
    const image = join(project, 'assets', 'keyframes', 'still.png');
    writeFileSync(image, 'png');
    let seen = '';
    const verdict = await reviewImage(project, {
      images: [image],
      ref: 'prop:walkman',
      attempt: 2,
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(seen).toContain('continuity reference prop:walkman');
    expect(verdict).toMatchObject({ verdict: 'pass', subject: 'prop:walkman', attempt: 2 });
    const log = join(project, 'assets', 'review', 'verdicts.jsonl');
    expect(existsSync(log)).toBe(true);
    expect(JSON.parse(readFileSync(log, 'utf8').trim()).verdict).toBe('pass');
  });

  it('reruns the review once when the answer has no verdict', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-retry-'));
    writeFileSync(join(dir, 'series.yaml'), 'version: 1\n');
    const image = join(dir, 'plate.png');
    writeFileSync(image, 'png');
    const answers = [
      JSON.stringify({ result: 'The plate looks fine overall.' }),
      JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } }),
    ];
    let calls = 0;
    const verdict = await reviewImage(dir, { images: [image], ref: 'plate:yard/wide', runner: async () => answers[calls++] ?? '' });
    expect(calls).toBe(2);
    expect(verdict.verdict).toBe('pass');
    calls = 0;
    await expect(
      reviewImage(dir, { images: [image], ref: 'plate:yard/wide', runner: async () => (calls++, 'prose only') }),
    ).rejects.toThrow(/No verdict/);
    expect(calls).toBe(2);
  });

  it('judges a camera-shot clip from its keyframe against the recipe and the keyframe it starts from', () => {
    const prompt = buildReviewPrompt({
      projectDir: 'p',
      images: ['f.png', 'm.png', 'l.png'],
      shot: 'shot-001',
      cameraShot: 'dolly-zoom',
      neighbours: [],
      clip: { path: 'c.mp4', startFrame: 'k.png', psnr: 30 },
    });
    expect(prompt).toContain('.claude/skills/h3-camera-shots/shots/dolly-zoom.md');
    expect(prompt).toContain('The clip starts from the approved keyframe k.png');
    expect(prompt).not.toMatch(/without a keyframe or plate/i);
  });

  it("reviews a camera-shot clip on the reference route against its recipe without a keyframe or plate", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-camera-shot-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[0]!.cameraShot = 'dolly-zoom';
    storyboard.shots[0]!.cameraRoute = 'reference';
    writeFileSync(storyboardPath, stringify(storyboard));
    mkdirSync(join(project, 'assets', 'keyframes'), { recursive: true });
    writeFileSync(join(project, 'assets', 'keyframes', 'shot-001.png'), 'keyframe');
    const clip = join(project, 'assets', 'clips', 'shot-001.mp4');
    mkdirSync(join(project, 'assets', 'clips'), { recursive: true });
    writeFileSync(clip, 'clip');
    const frameDir = join(project, 'assets', 'review', 'frames');
    mkdirSync(frameDir, { recursive: true });
    const frames = ['first', 'middle', 'last'].map((name) => {
      const path = join(frameDir, `shot-001-${name}.png`);
      writeFileSync(path, 'frame');
      return path;
    });
    let seen = '';
    const verdict = await reviewImage(project, {
      clip,
      shot: 'shot-001',
      frames: async () => frames,
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(seen).toContain('.claude/skills/h3-camera-shots/shots/dolly-zoom.md');
    expect(seen).toMatch(/without a keyframe or plate/i);
    expect(seen).toMatch(/background and framing may differ/i);
    expect(seen).not.toContain('clip starts from the keyframe');
    expect(seen).not.toContain('approved keyframe');
    expect(seen).not.toContain('refs.plate');
    expect(verdict).not.toHaveProperty('startFramePsnr');
  });

  it("reviews a camera-shot shot's keyframe image against its prompt and plate", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-camera-shot-keyframe-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[0]!.cameraShot = 'dolly-zoom';
    writeFileSync(storyboardPath, stringify(storyboard));
    const image = join(project, 'assets', 'keyframes', 'shot-001.png');
    mkdirSync(join(project, 'assets', 'keyframes'), { recursive: true });
    writeFileSync(image, 'keyframe');
    let seen = '';
    await reviewImage(project, {
      images: [image],
      shot: 'shot-001',
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(seen).toContain('refs.plate');
    expect(seen).not.toMatch(/without a keyframe or plate/i);
  });

  it('reviews a blockout preview with subject blockout:<shot> against the shot', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-blockout-preview-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[0]!.blockout = true;
    writeFileSync(storyboardPath, stringify(storyboard));
    const preview = join(project, 'assets', 'blockouts', 'shot-001.preview.mp4');
    mkdirSync(join(project, 'assets', 'blockouts'), { recursive: true });
    writeFileSync(preview, 'preview');
    const frameDir = join(project, 'assets', 'review', 'frames');
    mkdirSync(frameDir, { recursive: true });
    const previewFrames = ['first', 'middle', 'last'].map((name) => {
      const path = join(frameDir, `shot-001.preview-${name}.png`);
      writeFileSync(path, 'frame');
      return path;
    });
    const calls: string[] = [];
    let seen = '';
    const verdict = await reviewImage(project, {
      blockout: 'shot-001',
      frames: async (file) => {
        calls.push(file);
        return previewFrames;
      },
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(calls).toEqual([preview]);
    expect(seen).toContain('blockout preview');
    expect(seen).toContain('shot-001.preview.mp4');
    expect(seen).toContain(`${relative(process.cwd(), project)}/assets/blockouts/shot-001.json`);
    expect(seen).toMatch(/missing a character or putting a character out of frame/i);
    expect(seen).toMatch(/camera that does not show the action/i);
    expect(verdict).toMatchObject({ verdict: 'pass', subject: 'blockout:shot-001' });
    expect(verdict).not.toHaveProperty('clip');
    expect(verdict).not.toHaveProperty('startFramePsnr');
  });

  it("keeps a blockout shot's keyframe review against its approved neighbouring frames", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-blockout-keyframe-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[0]!.blockout = true;
    writeFileSync(storyboardPath, stringify(storyboard));
    const keyframesDir = join(project, 'assets', 'keyframes');
    mkdirSync(keyframesDir, { recursive: true });
    const keyframe = join(keyframesDir, 'shot-001.png');
    writeFileSync(keyframe, 'keyframe');
    const neighbour = join(keyframesDir, 'shot-002.png');
    writeFileSync(neighbour, 'neighbour');
    let seen = '';
    await reviewImage(project, {
      images: [keyframe],
      shot: 'shot-001',
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(seen).toMatch(/Neighbouring frames already approved/);
    expect(seen).toContain(`${relative(process.cwd(), neighbour)}`);
  });

  it('judges a clip with a control video against its blockout preview at the same frames', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-blockout-clip-'));
    const project = join(dir, 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    storyboard.shots[0]!.blockout = true;
    writeFileSync(storyboardPath, stringify(storyboard));
    mkdirSync(join(project, 'assets', 'blockouts'), { recursive: true });
    const preview = join(project, 'assets', 'blockouts', 'shot-001.preview.mp4');
    writeFileSync(preview, 'preview');
    writeFileSync(
      join(project, 'assets', 'blockouts', 'shot-001.render.json'),
      JSON.stringify({
        version: 1,
        shot: 'shot-001',
        blockoutHash: 'a'.repeat(64),
        characters: [],
        preview: 'assets/blockouts/shot-001.preview.mp4',
        depth: 'assets/blockouts/shot-001.depth.mp4',
        frames: 73,
        width: 864,
        height: 480,
      }),
    );
    const clip = join(project, 'assets', 'clips', 'shot-001-a1.mp4');
    mkdirSync(join(project, 'assets', 'clips'), { recursive: true });
    writeFileSync(clip, 'clip');
    const frameDir = join(project, 'assets', 'review', 'frames');
    mkdirSync(frameDir, { recursive: true });
    const clipFrames = ['first', 'middle', 'last'].map((name) => {
      const path = join(frameDir, `shot-001-a1-${name}.png`);
      writeFileSync(path, 'frame');
      return path;
    });
    const previewFrames = ['first', 'middle', 'last'].map((name) => {
      const path = join(frameDir, `shot-001.preview-${name}.png`);
      writeFileSync(path, 'frame');
      return path;
    });
    const calls: string[] = [];
    let seen = '';
    const verdict = await reviewImage(project, {
      clip,
      shot: 'shot-001',
      frames: async (file) => {
        calls.push(file);
        return file.includes('.preview') ? previewFrames : clipFrames;
      },
      runner: async (prompt) => {
        seen = prompt;
        return JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });
      },
    });
    expect(calls).toEqual([clip, preview]);
    for (const frame of [...clipFrames, ...previewFrames]) expect(seen).toContain(frame.split('/').pop()!);
    expect(seen).toContain(`${relative(process.cwd(), project)}/assets/blockouts/shot-001.json`);
    expect(seen).toMatch(/control type and strength/i);
    expect(seen).toMatch(/clip with a control video against its blockout preview/i);
    expect(seen).toMatch(/at the same frames/i);
    expect(seen).toMatch(/mannequin's place, a move or a camera move the clip does not follow is a blocking defect/i);
    expect(seen).toMatch(/new prompt, a changed blockout, or a higher control strength \(up to 1\.5\)/i);
    expect(seen).toContain('queue add --replace');
    expect(seen).not.toMatch(/clip starts from the keyframe/i);
    expect(seen).not.toMatch(/approved keyframe/i);
    expect(verdict).toMatchObject({ verdict: 'pass', subject: 'shot-001', clip: expect.stringContaining('shot-001-a1.mp4') });
    expect(verdict).not.toHaveProperty('startFramePsnr');
  });

  it('refuses a blockout preview review for a shot that plans no blockout', async () => {
    await expect(
      reviewImage(join(process.cwd(), 'projects/demo'), {
        blockout: 'shot-001',
        frames: async () => [],
        runner: async () => '',
      }),
    ).rejects.toThrow(/plans no blockout/);
  });

  it('refuses --blockout with --start-frame or a conflicting --shot', async () => {
    const project = join(process.cwd(), 'projects/demo');
    await expect(
      reviewImage(project, {
        blockout: 'shot-001',
        shot: 'shot-002',
        frames: async () => [],
        runner: async () => '',
      }),
    ).rejects.toThrow(/--blockout.*--shot/);
    await expect(
      reviewImage(project, {
        blockout: 'shot-001',
        startFrame: 'x.png',
        frames: async () => [],
        runner: async () => '',
      }),
    ).rejects.toThrow(/--blockout.*--start-frame/);
  });

  it('rejects an unknown shot', async () => {
    await expect(
      reviewImage(join(process.cwd(), 'projects/demo'), {
        images: [join(process.cwd(), 'package.json')],
        shot: 'shot-999',
        runner: async () => '',
      }),
    ).rejects.toThrow(/not in storyboard/);
  });
});

describe('reviewImage and guide frames', () => {
  const pass = JSON.stringify({ structured_output: { verdict: 'pass', score: 8, issues: [], fix_prompt: 'none' } });

  /** The demo project whose "shot-001" is an AI clip with guide frames 2 s and 4 s after its start. */
  function guideProject(extra: Record<string, unknown> = {}) {
    const project = join(mkdtempSync(join(tmpdir(), 'review-guide-')), 'demo');
    cpSync(join(process.cwd(), 'projects/demo'), project, {
      recursive: true,
      filter: (source) => !/\/(assets|renders|\.cache)(\/|$)/.test(source),
    });
    const storyboardPath = join(project, 'storyboard.yaml');
    const storyboard = parse(readFileSync(storyboardPath, 'utf8')) as { shots: Array<Record<string, unknown>> };
    const { motion: _motion, ...shot } = storyboard.shots[0]!;
    const at = (seconds: number) => ({ at: { type: 'time', seconds }, prompt: `at ${seconds} s` });
    const end = { type: 'time', seconds: 5 };
    const guided = {
      ...shot,
      source: 'ai-clip',
      start: { type: 'time', seconds: 0 },
      end,
      prompts: { keyframe: 'A yard.', video: 'A slow move.' },
      guideFrames: [at(2), at(4)],
      ...extra,
    };
    // The song's other shot: the rest of it, from 5 s to its end.
    const rest = { ...storyboard.shots[1]!, start: end, end: { type: 'section', id: 'outro', edge: 'end' } };
    writeFileSync(storyboardPath, stringify({ ...storyboard, shots: [guided, rest] }));
    const file = (name: string) => {
      const path = join(project, 'assets', name);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, 'png');
      return path;
    };
    return { project, file, rel: (path: string) => relative(process.cwd(), path) };
  }

  async function promptFor(project: string, options: Parameters<typeof reviewImage>[1]): Promise<string> {
    let seen = '';
    await reviewImage(project, { ...options, runner: async (text) => ((seen = text), pass) });
    return seen;
  }

  it("judges a guide frame like a keyframe and against the shot's keyframe", async () => {
    const { project, file, rel } = guideProject();
    const keyframe = file('keyframes/shot-001.png');
    const attempt = file('keyframes/attempts/shot-001.guide-2-a1.png');
    const seen = await promptFor(project, { images: [attempt], shot: 'shot-001' });
    expect(seen).toContain('guide frame 2 of storyboard shot shot-001');
    expect(seen).toContain('guideFrames[1].prompt');
    expect(seen).toContain(rel(keyframe));
    expect(seen).toContain("changes the character, the set, the light or the framing of the shot's keyframe is a blocking defect");
  });

  it('refuses a guide frame review without the shot keyframe', async () => {
    const { project, file } = guideProject();
    const attempt = file('keyframes/attempts/shot-001.guide-1-a1.png');
    await expect(promptFor(project, { images: [attempt], shot: 'shot-001' })).rejects.toThrow(/Missing image: .*shot-001\.png/);
  });

  it("judges a clip at each guide frame's second against that guide frame", async () => {
    const { project, file, rel } = guideProject({ clipIn: 0.5 });
    const clip = file('clips/attempts/shot-001-a1.mp4');
    file('keyframes/shot-001.png');
    const guides = [file('keyframes/shot-001.guide-1.png'), file('keyframes/shot-001.guide-2.png')];
    const frames = ['first', 'middle', 'last'].map((name) => file(`review/frames/shot-001-a1-${name}.png`));
    const taken: number[] = [];
    const seen = await promptFor(project, {
      clip,
      shot: 'shot-001',
      frames: async () => frames,
      frameAt: async (_clip, seconds, output) => {
        taken.push(seconds);
        writeFileSync(output, 'png');
        return output;
      },
    });
    expect(taken).toEqual([2.5, 4.5]);
    const captured = (n: number) => rel(join(project, `assets/review/frames/shot-001-a1-guide-${n}.png`));
    expect(seen).toContain(`at 2.5 s ${captured(1)} against ${rel(guides[0]!)}`);
    expect(seen).toContain(`at 4.5 s ${captured(2)} against ${rel(guides[1]!)}`);
    expect(seen).toContain('A guide frame the clip does not reach at its second is a blocking defect');
  });

  it("judges a continued clip's first frame against the last frame of its predecessor", async () => {
    const { project, file, rel } = guideProject({ guideFrames: undefined, chaining: { enabled: true, from: 'shot-002' } });
    const clip = file('clips/attempts/shot-001-a1.mp4');
    const last = file('keyframes/chain/shot-001-start.png');
    const frames = ['first', 'middle', 'last'].map((name) => file(`review/frames/shot-001-a1-${name}.png`));
    const seen = await promptFor(project, { clip, shot: 'shot-001', frames: async () => frames });
    expect(seen).toContain(`continues the clip of shot shot-002: ${rel(last)} is that clip's last frame`);
    expect(seen).toContain('A visible jump is a blocking defect');
    expect(seen).not.toContain('approved keyframe');
  });
});

describe('reviewImage on a series canon', () => {
  it('logs to the series review folder and refuses shots', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'review-series-'));
    writeFileSync(join(dir, 'series.yaml'), 'version: 1\n');
    const image = join(dir, 'plate.png');
    writeFileSync(image, 'png');
    const runner = async () => JSON.stringify({ structured_output: { verdict: 'fail', score: 3, issues: ['x -> y'], fix_prompt: 'p' } });
    const verdict = await reviewImage(dir, { images: [image], ref: 'plate:yard/wide', runner });
    expect(verdict.verdict).toBe('fail');
    expect(existsSync(join(dir, 'review', 'verdicts.jsonl'))).toBe(true);
    await expect(reviewImage(dir, { images: [image], shot: 'shot-001', runner })).rejects.toThrow(/no shots/);
  });
});

describe('review-image CLI conflicts', () => {
  it('refuses --component together with --blockout', () => {
    const result = spawnSync(
      join(process.cwd(), 'node_modules', '.bin', 'tsx'),
      [join(process.cwd(), 'packages', 'cli', 'src', 'index.ts'), 'review-image', 'projects/demo', '--component', 'NoSuchComponent', '--blockout', 'shot-001'],
      { cwd: process.cwd(), encoding: 'utf8' },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr + result.stdout).toMatch(/Pass --component alone.*--blockout/);
  });
});

describe('anti-nitpick rules', () => {
  it('turns a fail with only notes into a pass', async () => {
    const { notesOnlyPass } = await import('../packages/cli/src/review-image.ts');
    expect(notesOnlyPass({ verdict: 'fail', issues: ['note: shadow a bit soft'], fix_prompt: 'x' }).verdict).toBe('pass');
    expect(notesOnlyPass({ verdict: 'fail', issues: ['note: soft', 'third arm -> remove'], fix_prompt: 'x' }).verdict).toBe('fail');
  });

  it('limits a retry to the previous blocking defects', () => {
    const prompt = buildReviewPrompt({ projectDir: 'p', images: ['a.png'], shot: 's', neighbours: [], focus: 'third arm', attempt: 2 });
    expect(prompt).toContain('attempt 2');
    expect(prompt).toContain('third arm');
    expect(prompt).toContain('raise no new notes');
    expect(prompt).toContain('Fail only for a blocking defect');
  });
});

describe('the Ripple defect', () => {
  // The art director fails a Ripple attempt for the same defect the review prompt names (ST-246).
  it('is named alike in the review prompt, the art director agent and the glossary', () => {
    const defect = 'a Ripple attempt whose change does not hold from the first frame to the last, or that changes more than the change asks';
    expect(BLOCKING_DEFECTS).toContain(defect);
    expect(readFileSync(join(process.cwd(), 'docs/glossary.md'), 'utf8')).toContain(defect);
    const agent = readFileSync(join(process.cwd(), 'workspace/.claude/agents/art-director.md'), 'utf8');
    expect(agent).toContain('a change that does not hold from the first frame to the last, or a Ripple that changes more than the change asks, is a blocking defect');
    expect(agent).toContain('For a Ripple attempt, its edited frame and the change.');
  });
});

describe('the look defects', () => {
  // What cost a film clips: invented figures, wrong sizes, a poorer look, glowing heads, decorative effects (ADR 0079).
  const agent = () => readFileSync(join(process.cwd(), 'workspace/.claude/agents/art-director.md'), 'utf8');

  it('are named alike in the review prompt and the glossary, and block in the art director agent', () => {
    expect(BLOCKING_DEFECTS).toContain(LOOK_DEFECTS);
    expect(readFileSync(join(process.cwd(), 'docs/glossary.md'), 'utf8')).toContain(LOOK_DEFECTS);
    for (const defect of [
      'one that does not match its reference or has none (a white dummy where the film has a robot) is a blocking defect',
      'fail heights that contradict it',
      'A look clearly more reduced',
      "Each is a blocking defect unless the shot's",
      'are a blocking defect unless the shot\'s `description` makes that change of light its point',
    ]) {
      expect(agent()).toContain(defect);
    }
  });

  it('do not fail a blockout preview for its grey form', () => {
    const prompt = buildReviewPrompt({ projectDir: 'p', images: ['a.png'], shot: 'shot-001', blockout: { preview: 'p.mp4' }, neighbours: [] });
    expect(prompt).toContain('a mannequin needs no reference');
    expect(agent()).toContain('axes 3, 5, 19 and 20 do not apply to it');
  });
});
