import type { VfxReaction } from '@coreslopper/core';

/** mulberry32: a small seeded generator with values in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Run `work` with `Math.random` replaced by `random`. three.quarks draws its randomness from `Math.random`; this is
 * how a particle system becomes a pure function of its seed. The original is restored even when `work` throws.
 */
export function withSeededRandom<T>(random: () => number, work: () => T): T {
  const original = Math.random;
  Math.random = random;
  try {
    return work();
  } finally {
    Math.random = original;
  }
}

/**
 * Particles per second at one simulation step: the base rate, scaled by the energy (`energy`), raised right after
 * each beat (`beat`), or constant (`none`).
 */
export function particleRate(rate: number, react: VfxReaction, at: { energy: number; beatProgress: number }): number {
  if (react === 'energy') return rate * (0.25 + 1.5 * Math.max(0, Math.min(1, at.energy)));
  if (react === 'beat') return rate * (0.3 + 2.2 * (1 - Math.max(0, Math.min(1, at.beatProgress))) ** 3);
  return rate;
}
