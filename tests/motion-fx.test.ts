// The motion toolkit's 3D effects (ST-088): the postfx list of style.yaml and of a shot, the VfxParticles props,
// and the 30 s limit, checked by resolveStoryboard; the renderer's pure helpers for the glitch and the particles.
import { describe, expect, it } from 'vitest';
import {
  StoryboardSchema,
  StyleBibleSchema,
  ValidationError,
  normalizePostFx,
  resolveStoryboard,
  shotPostFx,
  usesThreeD,
  type Timing,
} from '@coreslopper/core';
import { glitchAmount, postFxSeed } from '../packages/remotion/src/lib/postfx.ts';
import { particleRate, seededRandom, withSeededRandom } from '../packages/remotion/src/lib/particles.ts';

function timingOf(seconds: number): Timing {
  return {
    version: 1,
    audio: { path: '', duration: seconds, sampleRate: 48_000 },
    bpm: 120,
    beats: Array.from({ length: Math.floor(seconds * 2) + 1 }, (_, index) => index * 0.5),
    downbeats: Array.from({ length: Math.floor(seconds / 2) + 1 }, (_, index) => index * 2),
    onsets: [0, 1.25, 2.5],
    energy: { hop: 512, fps: 10, values: [0.1, 0.9] },
    sections: [{ id: 'intro', label: 'Intro', start: 0, end: seconds, confidence: 1, sources: ['fixture'] }],
    lines: [],
    meta: { fixture: true },
  };
}

const style = StyleBibleSchema.parse({
  name: 'Fixture',
  palette: { background: '#050510', primary: '#ff2a6d', accent: '#f9f002' },
  typography: { display: { family: 'Orbitron' } },
  motion: { postfx: ['bloom', { effect: 'vignette', darkness: 0.7 }] },
});

function resolveShot(motion: Record<string, unknown>, seconds = 4) {
  const storyboard = StoryboardSchema.parse({
    version: 1,
    shots: [
      {
        id: 'shot-001',
        section: 'intro',
        start: { type: 'section', id: 'intro' },
        end: { type: 'section', id: 'intro', edge: 'end' },
        source: 'motion',
        description: 'fixture',
        motion,
      },
    ],
  });
  return resolveStoryboard(storyboard, timingOf(seconds), style, { version: 1, characters: [] }, 30);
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

describe('postfx', () => {
  it('fills in each effect of style.yaml in order, by name or with parameters', () => {
    expect(normalizePostFx(style.motion.postfx!)).toEqual([
      { effect: 'bloom', intensity: 1, threshold: 0.6 },
      { effect: 'vignette', darkness: 0.7 },
    ]);
  });

  it("a shot's motion.props.postfx wins over style.yaml, and [] renders without effects", () => {
    const shot = (props: Record<string, unknown>) => ({ motion: { component: 'NeonTorus', props } });
    expect(shotPostFx(shot({}), style).map((effect) => effect.effect)).toEqual(['bloom', 'vignette']);
    expect(shotPostFx(shot({ postfx: [] }), style)).toEqual([]);
    expect(shotPostFx(shot({ postfx: [{ effect: 'glitch', on: 'onset' }] }), style)).toEqual([
      { effect: 'glitch', strength: 0.5, on: 'onset' },
    ]);
    expect(resolveShot({ component: 'NeonTorus', props: { postfx: [] } }).shots).toHaveLength(1);
  });

  it('an unknown effect fails validation in style.yaml and in a shot, and names the valid effects', () => {
    const parsed = StyleBibleSchema.safeParse({ ...style, motion: { postfx: ['blom'] } });
    expect(parsed.success).toBe(false);
    expect(parsed.error!.issues[0]!.message).toContain('bloom, chromatic-aberration, glitch, noise, vignette, scanline');
    const message = problem(() => resolveShot({ component: 'NeonTorus', props: { postfx: [{ effect: 'bokeh' }] } }));
    expect(message).toContain('unknown postfx effect "bokeh"');
    expect(message).toContain('valid effects: bloom, chromatic-aberration, glitch, noise, vignette, scanline');
  });

  it("an unknown glitch trigger names the valid triggers", () => {
    const message = problem(() =>
      resolveShot({ component: 'NeonTorus', props: { postfx: [{ effect: 'glitch', on: 'kick' }] } }),
    );
    expect(message).toContain('glitch.on');
    expect(message).toMatch(/downbeat.*onset.*never/);
  });

  it('the glitch fires on a downbeat and not between beats, and never with on: never', () => {
    const glitch = { effect: 'glitch', strength: 0.8, on: 'downbeat' } as const;
    const onset = { index: -1, progress: 0 };
    expect(glitchAmount(glitch, { downbeat: true, progress: 0.05, index: 4 }, onset)).toBe(0.8);
    expect(glitchAmount(glitch, { downbeat: true, progress: 0.6, index: 4 }, onset)).toBe(0);
    expect(glitchAmount(glitch, { downbeat: false, progress: 0.05, index: 5 }, onset)).toBe(0);
    expect(glitchAmount({ ...glitch, on: 'onset' }, { downbeat: false, progress: 0.5, index: 5 }, { index: 2, progress: 0.1 })).toBe(0.8);
    expect(glitchAmount({ ...glitch, on: 'never' }, { downbeat: true, progress: 0, index: 4 }, { index: 2, progress: 0 })).toBe(0);
    expect(postFxSeed('shot-001', 12)).toBe(postFxSeed('shot-001', 12));
    expect(postFxSeed('shot-001', 12)).not.toBe(postFxSeed('shot-002', 12));
  });
});

describe('VfxParticles', () => {
  it('validates with its preset, and a 3D shot is detected for software GL', () => {
    const resolved = resolveShot({ component: 'VfxParticles', props: { preset: 'sparks' } });
    expect(usesThreeD(resolved.shots)).toBe(true);
    expect(usesThreeD([{ motion: { component: 'Grid' }, layers: [{ component: 'VfxParticles' }] }])).toBe(true);
    expect(usesThreeD([{ motion: { component: 'Grid' } }])).toBe(false);
  });

  it('a shot of 31 s fails validation with the limit in the message', () => {
    expect(resolveShot({ component: 'VfxParticles', props: { preset: 'snow' } }, 30).shots).toHaveLength(1);
    const message = problem(() => resolveShot({ component: 'VfxParticles', props: { preset: 'snow' } }, 31));
    expect(message).toContain('the limit is 30 s');
  });

  it('an unknown preset or react value fails validation and names the valid values', () => {
    expect(problem(() => resolveShot({ component: 'VfxParticles', props: { preset: 'rain' } }))).toContain(
      'sparks, embers, smoke, dust, confetti, snow',
    );
    expect(problem(() => resolveShot({ component: 'VfxParticles', props: { preset: 'dust', react: 'loud' } }))).toContain(
      'energy, beat, none',
    );
    expect(problem(() => resolveShot({ component: 'VfxParticles', props: {} }))).toContain('motion.props.preset');
    expect(problem(() => resolveShot({ component: 'VfxParticles', props: { preset: 'dust', colors: ['nope'] } }))).toContain(
      '"nope"',
    );
  });

  it('the seeded random and the emission rate are pure functions of the seed and the step', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const original = Math.random;
    const drawn = withSeededRandom(seededRandom(7), () => [Math.random(), Math.random()]);
    expect(Math.random).toBe(original);
    expect(drawn).toEqual(withSeededRandom(seededRandom(7), () => [Math.random(), Math.random()]));
    expect(particleRate(40, 'none', { energy: 0.9, beatProgress: 0.1 })).toBe(40);
    expect(particleRate(40, 'energy', { energy: 1, beatProgress: 0.5 })).toBeGreaterThan(
      particleRate(40, 'energy', { energy: 0, beatProgress: 0.5 }),
    );
    expect(particleRate(40, 'beat', { energy: 0.5, beatProgress: 0 })).toBeGreaterThan(
      particleRate(40, 'beat', { energy: 0.5, beatProgress: 0.9 }),
    );
  });
});
