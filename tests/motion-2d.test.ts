// The motion toolkit's 2D components (ST-090): LottieLayer and KineticLyrics props checked by resolveStoryboard,
// the Lottie file and its provenance sidecar checked by validateProject, the sidecar's credit in the release, and
// the renderer's pure helpers (the Lottie clock, the tint, the paused GSAP timeline, the scramble).
import { afterEach, describe, expect, it } from 'vitest';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import {
  LottieSourceSchema,
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  barSeconds,
  loadProject,
  resolveStoryboard,
  type Timing,
} from '@coreslopper/core';
import { lottieBox, lottieFrameAt, tintLottie } from '../packages/remotion/src/lib/lottie.ts';
import { buildKineticTimeline, kineticUnits, scrambleText } from '../packages/remotion/src/lib/kinetic.ts';
import { timedLyricWords } from '../packages/remotion/src/lib/timing.ts';
import { validateProject } from '../packages/cli/src/validate.ts';
import { releaseMediaCredits } from '../packages/cli/src/release.ts';
import { validateChangedFile } from '../packages/cli/src/validate-file.ts';
import { cleanupFixtures, fixture } from './helpers/release-fixture.ts';

afterEach(cleanupFixtures);

const pulse = JSON.parse(await readFile(join(process.cwd(), 'tests', 'fixtures', 'lottie', 'pulse.json'), 'utf8')) as {
  fr: number;
  ip: number;
  op: number;
  w: number;
  h: number;
  layers: { shapes: { it: { ty: string; c?: { k: number[] } }[] }[] }[];
};

function timingOf(seconds: number, bpm = 120): Timing {
  return {
    version: 1,
    audio: { path: '', duration: seconds, sampleRate: 48_000 },
    ...(bpm ? { bpm } : {}),
    beats: [0, 0.5, 1],
    downbeats: [0, 2],
    onsets: [0],
    energy: { hop: 512, fps: 10, values: [0.1, 0.9] },
    sections: [{ id: 'intro', label: 'Intro', start: 0, end: seconds, confidence: 1, sources: ['fixture'] }],
    lines: [{ id: 'l1', section: 'intro', start: 0.5, end: 2, text: 'City lights are calling', words: [
      { text: 'City', start: 0.5, end: 0.9 },
      { text: 'lights', start: 1, end: 1.4 },
      { text: 'are', start: 1.5, end: 1.9 },
      { text: 'calling', start: 2, end: 2.6 },
    ] }],
    meta: { fixture: true },
  };
}

const style = StyleBibleSchema.parse({
  name: 'Fixture',
  palette: { background: '#050510', primary: '#ff2a6d', accent: '#f9f002', text: '#f8f8ff' },
  typography: { display: { family: 'Orbitron' }, body: { family: 'Space Grotesk' } },
});

function resolveShot(motion: Record<string, unknown>, options: { text?: string; bpm?: number | null } = {}) {
  const storyboard = StoryboardSchema.parse({
    version: 1,
    shots: [
      {
        id: 'shot-007',
        section: 'intro',
        start: { type: 'section', id: 'intro' },
        end: { type: 'section', id: 'intro', edge: 'end' },
        source: 'motion',
        description: 'fixture',
        ...(options.text ? { text: options.text } : {}),
        motion,
      },
    ],
  });
  return resolveStoryboard(storyboard, timingOf(4, options.bpm === null ? 0 : (options.bpm ?? 120)), style, { version: 1, characters: [] }, 30);
}

function problem(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ValidationError);
    return (error as Error).message;
  }
  throw new Error('expected a validation error');
}

describe('LottieLayer props', () => {
  it('accepts a file under assets/lottie/ with the documented props', () => {
    const resolved = resolveShot({ component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', sync: 'beat', fit: 'cover', position: [0.8, 0.2], scale: 0.5, tint: 'accent' } });
    expect(resolved.shots[0]!.motion?.component).toBe('LottieLayer');
  });

  it('refuses a src outside assets/lottie/, an unknown key, a tint that is no role, and sync: beat without a tempo', () => {
    expect(problem(() => resolveShot({ component: 'LottieLayer', props: { src: 'assets/image/heart.json' } }))).toContain('motion.props.src: src must be a file assets/lottie/<name>.json');
    expect(problem(() => resolveShot({ component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', speed: 2 } }))).toContain('unknown key "speed"');
    expect(problem(() => resolveShot({ component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', tint: 'teal' } }))).toContain('tint "teal"');
    expect(problem(() => resolveShot({ component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', sync: 'beat' } }, { bpm: null }))).toContain('no bpm');
  });

  it('warns that playbackRate is ignored with sync: beat', () => {
    const resolved = resolveShot({ component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', sync: 'beat', playbackRate: 2 } });
    expect(resolved.warnings.some((warning) => warning.includes('playbackRate is ignored'))).toBe(true);
  });
});

describe('KineticLyrics props', () => {
  it('refuses a KineticLyrics shot without lyric text, naming its id', () => {
    expect(problem(() => resolveShot({ component: 'KineticLyrics', props: { preset: 'rise' } }))).toBe(
      'KineticLyrics shot "shot-007" has no lyric text; set text to the line it animates.',
    );
  });

  it('refuses an unknown preset and a typography key the style bible lacks; defaults to the lyric style', () => {
    expect(problem(() => resolveShot({ component: 'KineticLyrics', props: { preset: 'spin' } }, { text: 'City lights' }))).toContain('preset must be one of rise, typewriter, scramble, wave, punch');
    expect(problem(() => resolveShot({ component: 'KineticLyrics', props: { preset: 'rise', typography: 'lyric' } }, { text: 'City lights' }))).toContain('typography "lyric"');
    expect(resolveShot({ component: 'KineticLyrics', props: { preset: 'scramble', split: 'chars' } }, { text: 'City lights' }).shots).toHaveLength(1);
  });

  it('lets a mixed shot share motion.props between a LottieLayer and a KineticLyrics layer', () => {
    const storyboard = StoryboardSchema.parse({
      version: 1,
      shots: [
        {
          id: 'shot-008',
          section: 'intro',
          start: { type: 'section', id: 'intro' },
          end: { type: 'section', id: 'intro', edge: 'end' },
          source: 'mixed',
          description: 'fixture',
          text: 'City lights are calling',
          layers: [
            { type: 'motion', component: 'LottieLayer', zIndex: 0 },
            { type: 'motion', component: 'KineticLyrics', zIndex: 1 },
          ],
          motion: { props: { src: 'assets/lottie/heart.json', preset: 'punch' } },
        },
      ],
    });
    expect(resolveStoryboard(storyboard, timingOf(4), style, { version: 1, characters: [] }, 30).shots).toHaveLength(1);
  });
});

describe('the Lottie clock', () => {
  const data = { fr: 30, ip: 0, op: 30, w: 200, h: 200 };

  it('plays at the animation frame rate times playbackRate, loops, or holds the last frame', () => {
    expect(lottieFrameAt({ frame: 15, fps: 30, data, loop: true, playbackRate: 1, sync: 'free' })).toBe(15);
    expect(lottieFrameAt({ frame: 15, fps: 30, data: { ...data, fr: 60, op: 60 }, loop: true, playbackRate: 1, sync: 'free' })).toBe(30);
    expect(lottieFrameAt({ frame: 45, fps: 30, data, loop: true, playbackRate: 1, sync: 'free' })).toBe(15);
    expect(lottieFrameAt({ frame: 45, fps: 30, data, loop: false, playbackRate: 1, sync: 'free' })).toBe(29);
    expect(lottieFrameAt({ frame: 10, fps: 30, data, loop: true, playbackRate: 2, sync: 'free' })).toBe(20);
  });

  it('with sync: beat, one cycle lasts one bar at the song tempo', () => {
    // 120 BPM: a bar is 2 s, 60 frames at 30 fps; the 30-frame animation runs at half speed.
    expect(barSeconds(120)).toBe(2);
    const at = (frame: number) => lottieFrameAt({ frame, fps: 30, data, loop: true, playbackRate: 3, sync: 'beat', bpm: 120 });
    expect(at(0)).toBe(0);
    expect(at(30)).toBe(15);
    expect(at(59)).toBeCloseTo(29.5);
    expect(at(60)).toBe(0);
    expect(at(90)).toBe(15);
  });

  it('contain fits the animation inside the frame, cover fills it, scale and position place it', () => {
    expect(lottieBox(data, { fit: 'contain', scale: 1, position: 'center' }, 1920, 1080)).toEqual({ left: 420, top: 0, width: 1080, height: 1080 });
    expect(lottieBox(data, { fit: 'cover', scale: 1, position: 'center' }, 1920, 1080)).toEqual({ left: 0, top: -420, width: 1920, height: 1920 });
    expect(lottieBox(data, { fit: 'contain', scale: 0.5, position: 'bottom' }, 1920, 1080)).toEqual({ left: 690, top: 540, width: 540, height: 540 });
    expect(lottieBox(data, { fit: 'contain', scale: 0.2, position: [0.9, 0.1] }, 1000, 1000)).toEqual({ left: 800, top: 0, width: 200, height: 200 });
  });

  it('tint recolours every solid fill and keeps its alpha, without changing the input', () => {
    const tinted = tintLottie(pulse, '#f9f002');
    const fill = (value: typeof pulse) => value.layers[0]!.shapes[0]!.it.find((item) => item.ty === 'fl')!.c!.k;
    expect(fill(tinted)).toEqual([249 / 255, 240 / 255, 2 / 255, 1]);
    expect(fill(pulse)).toEqual([1, 0, 0, 1]);
  });
});

describe('the KineticLyrics timeline', () => {
  const timing = timingOf(4);
  const words = timedLyricWords('City lights are calling', [], 'intro', timing, 0, 4);

  it("rise: each word's first visible frame is its sung start frame", () => {
    const units = kineticUnits(words, { split: 'words', preset: 'rise', shotStartSeconds: 0, fps: 30 });
    expect(units.map((unit) => unit.startFrame)).toEqual([15, 30, 45, 60]);
    const targets = units.map(() => ({ opacity: 1, yPercent: 0 }));
    const timeline = buildKineticTimeline('rise', units, targets, units.map(() => ({ reveal: 0 })), 30, 4);
    for (const [index, unit] of units.entries()) {
      timeline.seek((unit.startFrame - 1) / 30, false);
      expect(targets[index]!.opacity).toBe(0);
      timeline.seek(unit.startFrame / 30, false);
      expect(targets[index]!.opacity).toBeGreaterThan(0);
    }
    // Seeking back hides the words again: the timeline is a function of the frame, not of the order of seeks.
    timeline.seek(0, false);
    expect(targets.every((target) => target.opacity === 0)).toBe(true);
    timeline.kill();
  });

  it('a word sung before the shot starts shows from the first frames, relative to the shot start', () => {
    const units = kineticUnits(words, { split: 'words', preset: 'rise', shotStartSeconds: 1, fps: 30 });
    expect(units.map((unit) => unit.startFrame)).toEqual([-15, 0, 15, 30]);
  });

  it('chars: the characters of a word follow its sung start', () => {
    const units = kineticUnits(words.slice(0, 1), { split: 'chars', preset: 'punch', shotStartSeconds: 0, fps: 30 });
    expect(units).toEqual([
      { word: 0, startFrame: 15 },
      { word: 0, startFrame: 16 },
      { word: 0, startFrame: 17 },
      { word: 0, startFrame: 18 },
    ]);
  });

  it('scramble: the glyphs are a function of the seed, and the text resolves', () => {
    expect(scrambleText('calling', 0.5, 'shot-007:3:70')).toBe(scrambleText('calling', 0.5, 'shot-007:3:70'));
    expect(scrambleText('calling', 0.5, 'shot-007:3:70').slice(0, 3)).toBe('cal');
    expect(scrambleText('calling', 0, 'shot-007:3:70')).not.toBe(scrambleText('calling', 0, 'shot-007:3:71'));
    expect(scrambleText('calling', 1, 'shot-007:3:70')).toBe('calling');
  });
});

describe('the Lottie file and its provenance sidecar', () => {
  async function projectWithLottie(sidecar?: Record<string, unknown>): Promise<string> {
    const dir = await fixture();
    await mkdir(join(dir, 'assets', 'lottie'), { recursive: true });
    await cp(join(process.cwd(), 'tests', 'fixtures', 'lottie', 'pulse.json'), join(dir, 'assets', 'lottie', 'heart.json'));
    if (sidecar) await writeFile(join(dir, 'assets', 'lottie', 'heart.source.yaml'), stringify(sidecar));
    const storyboard = parse(await readFile(join(dir, 'storyboard.yaml'), 'utf8')) as { shots: Record<string, unknown>[] };
    storyboard.shots[1]!.motion = { component: 'LottieLayer', props: { src: 'assets/lottie/heart.json', sync: 'beat' } };
    await writeFile(join(dir, 'storyboard.yaml'), stringify(storyboard));
    return dir;
  }

  const sidecar = {
    version: 1,
    source: 'lottiefiles',
    title: 'Heart',
    landing_url: 'https://lottiefiles.com/free-animation/heart-example',
    creator: 'Example Creator',
    licence: 'CC BY 4.0',
    credit: '"Heart" by Example Creator, CC BY 4.0, via LottieFiles',
    retrieved: '2026-11-29T10:00:00.000Z',
  };

  it('fails validation for a LottieLayer whose file has no sidecar, naming the file', async () => {
    const dir = await projectWithLottie();
    await expect(validateProject(dir, { write: false })).rejects.toThrow(
      'LottieLayer shot "shot-002" plays assets/lottie/heart.json, which has no provenance sidecar assets/lottie/heart.source.yaml',
    );
  });

  it('passes with its sidecar, and the release credits carry the sidecar credit', async () => {
    const dir = await projectWithLottie(sidecar);
    await validateProject(dir, { write: false });
    const media = await releaseMediaCredits(await loadProject(dir), dir);
    expect(media.credits).toEqual([sidecar.credit]);
    expect(media.todos).toEqual([]);
    // The sidecar is not read as an Openverse image.
    expect(media.images).toEqual([]);
  });

  it('flags a CC BY animation without its credit as a TODO', async () => {
    const { credit: _credit, ...withoutCredit } = sidecar;
    const dir = await projectWithLottie(withoutCredit);
    const media = await releaseMediaCredits(await loadProject(dir), dir);
    expect(media.credits).toEqual([]);
    expect(media.todos).toEqual([
      'animation assets/lottie/heart.json: the licence "CC BY 4.0" asks for a credit that is missing (assets/lottie/heart.source.yaml credit)',
    ]);
  });

  it('the sidecar schema needs a licence and, for LottieFiles, the page; the hook validates the sidecar', async () => {
    expect(LottieSourceSchema.safeParse({ source: 'user', licence: 'own work' }).success).toBe(true);
    expect(LottieSourceSchema.safeParse({ source: 'lottiefiles', licence: 'Lottie Simple License' }).success).toBe(false);
    expect(LottieSourceSchema.safeParse({ source: 'user' }).success).toBe(false);
    const dir = await projectWithLottie(sidecar);
    expect(await validateChangedFile(join(dir, 'assets', 'lottie', 'heart.source.yaml'))).toBe('lottie source');
  });
});
