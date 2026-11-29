import type { Timing } from '@coreslopper/core';
import { highlightedWords } from '@coreslopper/core/browser';

export function seedFromString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function energyAt(timing: Timing, seconds: number): number {
  if (timing.energy.values.length === 0) return 0;
  const index = Math.floor(seconds * timing.energy.fps);
  return timing.energy.values[Math.max(0, Math.min(timing.energy.values.length - 1, index))] ?? 0;
}

export function beatAt(timing: Timing, seconds: number): { index: number; progress: number; downbeat: boolean } {
  if (timing.beats.length === 0) return { index: 0, progress: 0, downbeat: false };
  let index = 0;
  for (let i = 0; i < timing.beats.length; i += 1) {
    if (timing.beats[i]! <= seconds) index = i;
    else break;
  }
  const current = timing.beats[index] ?? 0;
  // Without a tempo the last beat has no length and its progress stays 0.
  const next = timing.beats[index + 1] ?? (timing.bpm ? current + 60 / timing.bpm : current);
  const progress = next > current ? Math.max(0, Math.min(1, (seconds - current) / (next - current))) : 0;
  const downbeat = timing.downbeats.some((value) => Math.abs(value - current) < 0.02);
  return { index, progress, downbeat };
}

export function sectionAt(timing: Timing, seconds: number) {
  return timing.sections.find((section) => seconds >= section.start && seconds <= section.end);
}

/**
 * On-screen form of a lyric. Suno lyrics mark backing vocals in parentheses,
 * as in "My Machine (my machine)"; the words are sung, the parentheses are not.
 */
export function displayLyric(text: string): string {
  return text.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function lineForText(timing: Timing, sectionId: string, text: string) {
  const normalized = displayLyric(text).toLowerCase();
  if (!normalized) return undefined;
  const lineText = (line: Timing['lines'][number]) => displayLyric(line.text).toLowerCase();
  return (
    timing.lines.find((line) => line.section === sectionId && lineText(line).includes(normalized)) ??
    timing.lines.find((line) => lineText(line) === normalized)
  );
}

/** A displayed word of a shot's text with its sung time (seconds on the song's timeline). */
export interface TimedWord {
  text: string;
  start: number;
  end: number;
  highlight: boolean;
}

/**
 * The words of a shot's text with their sung times: the word timing of the line the text matches, word by word, or
 * the shot's span divided evenly when no line matches. TextOverlay and KineticLyrics land the words on this one rule.
 */
export function timedLyricWords(
  text: string,
  highlights: string[],
  section: string,
  timing: Timing,
  shotStart: number,
  shotEnd: number,
): TimedWord[] {
  const words = displayLyric(text).split(/\s+/).filter(Boolean);
  const marked = highlightedWords(words, highlights);
  const line = lineForText(timing, section, text);
  if (line && line.words.length === words.length) {
    return words.map((word, index) => ({
      text: word,
      start: line.words[index]!.start,
      end: line.words[index]!.end,
      highlight: marked[index]!,
    }));
  }
  const span = Math.max(0.2, shotEnd - shotStart);
  const step = span / Math.max(1, words.length);
  return words.map((word, index) => ({
    text: word,
    start: shotStart + index * step,
    end: shotStart + (index + 1) * step,
    highlight: marked[index]!,
  }));
}
