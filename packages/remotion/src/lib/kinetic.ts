import type { KineticPreset, KineticSplit } from '@coreslopper/core/browser';
import { gsap } from 'gsap';
import { random } from 'remotion';
import type { TimedWord } from './timing';

/** One animated piece of a KineticLyrics line: a word, or a character of a word. */
export interface KineticUnit {
  /** The word it belongs to (index into the line's words). */
  word: number;
  /** The shot-local frame its animation starts on: the word's sung start, later characters a little after. */
  startFrame: number;
}

/** Seconds between two characters of a word in `split: chars` (the typewriter spreads them over the word instead). */
const CHAR_STAGGER = 0.03;
const TYPEWRITER_STEP = 0.05;

/**
 * The units of a line and the frame each starts on. A word starts on its sung start frame; with `split: chars` its
 * characters follow in a short stagger, and the typewriter types them out within the word's sung length.
 * `charsPerWord` is the number of characters SplitText made of each word.
 */
export function kineticUnits(
  words: TimedWord[],
  options: { split: KineticSplit; preset: KineticPreset; shotStartSeconds: number; fps: number; charsPerWord?: number[] },
): KineticUnit[] {
  const { split, preset, shotStartSeconds, fps } = options;
  const units: KineticUnit[] = [];
  for (const [index, word] of words.entries()) {
    const start = word.start - shotStartSeconds;
    if (split === 'words') {
      units.push({ word: index, startFrame: Math.round(start * fps) });
      continue;
    }
    const count = options.charsPerWord?.[index] ?? Array.from(word.text).length;
    const step = preset === 'typewriter' ? Math.min(TYPEWRITER_STEP, Math.max(0, word.end - word.start) / Math.max(1, count)) : CHAR_STAGGER;
    for (let char = 0; char < count; char += 1) units.push({ word: index, startFrame: Math.round((start + char * step) * fps) });
  }
  return units;
}

/** The proxy a scramble tweens per unit: 0 = every character scrambled, 1 = the text resolved. */
export interface Reveal {
  reveal: number;
}

/**
 * The paused GSAP timeline of a KineticLyrics line. A unit's tween starts one frame before its start frame, so the
 * frame before shows it hidden and its start frame is its first visible frame. Every tween is `fromTo` with
 * `lazy: false`, so `seek(frame / fps)` writes the values at once; GSAP's ticker never plays the timeline.
 * `targets` are the SplitText elements (or any objects in a test), `reveals` one proxy per unit for `scramble`.
 */
export function buildKineticTimeline(
  preset: KineticPreset,
  units: KineticUnit[],
  targets: object[],
  reveals: Reveal[],
  fps: number,
  shotSeconds: number,
): gsap.core.Timeline {
  const timeline = gsap.timeline({ paused: true });
  const frame = 1 / fps;
  for (const [index, unit] of units.entries()) {
    const target = targets[index];
    if (!target) continue;
    const at = Math.max(0, (unit.startFrame - 1) / fps);
    const common = { lazy: false, immediateRender: true };
    switch (preset) {
      case 'rise':
        timeline.fromTo(target, { opacity: 0, yPercent: 60 }, { opacity: 1, yPercent: 0, duration: 0.4, ease: 'power3.out', ...common }, at);
        break;
      case 'typewriter':
        timeline.fromTo(target, { opacity: 0 }, { opacity: 1, duration: frame, ease: 'none', ...common }, at);
        break;
      case 'scramble':
        timeline.fromTo(target, { opacity: 0 }, { opacity: 1, duration: frame, ease: 'none', ...common }, at);
        timeline.fromTo(reveals[index]!, { reveal: 0 }, { reveal: 1, duration: 0.35, ease: 'none', ...common }, at);
        break;
      case 'wave': {
        timeline.fromTo(target, { opacity: 0, yPercent: 40 }, { opacity: 1, yPercent: 0, duration: 0.3, ease: 'sine.out', ...common }, at);
        const period = 0.5;
        const rest = Math.max(0, shotSeconds - at - 0.3);
        const repeat = Math.max(0, Math.ceil(rest / period) - 1);
        timeline.fromTo(
          target,
          { yPercent: 0 },
          { yPercent: -12, duration: period, ease: 'sine.inOut', yoyo: true, repeat, lazy: false, immediateRender: false },
          at + 0.3,
        );
        break;
      }
      case 'punch':
        timeline.fromTo(target, { opacity: 0, scale: 1.8 }, { opacity: 1, scale: 1, duration: 0.25, ease: 'back.out(2.5)', ...common }, at);
        break;
    }
  }
  return timeline;
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#%&*+=?';
const LOWER = 'abcdefghijklmnopqrstuvwxyz#%&*+=?';

/** Glyphs in the case of the character they stand in for, so a scrambling line keeps roughly its width. */
function glyphsFor(char: string): string {
  return char !== char.toUpperCase() ? LOWER : UPPER;
}

/**
 * A unit's text while it scrambles: the first `reveal` share of its characters resolved, the rest glyphs drawn with
 * Remotion's `random` from `seed` (the shot id, the unit and the frame), so two renders of a frame are identical.
 */
export function scrambleText(text: string, reveal: number, seed: string): string {
  const chars = Array.from(text);
  if (reveal >= 1) return text;
  const resolved = Math.floor(Math.max(0, reveal) * chars.length);
  return chars
    .map((char, index) =>
      index < resolved || /\s/.test(char) ? char : glyphsFor(char)[Math.floor(random(`${seed}:${index}`) * glyphsFor(char).length)]!,
    )
    .join('');
}
