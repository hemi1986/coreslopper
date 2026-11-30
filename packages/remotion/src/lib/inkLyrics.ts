import type { InkLyricsConfig, ResolvedShot, Timing } from '@coreslopper/core';
import { isRec, rec, stripParens, worldOf, type Rec, type World } from './prodkit';

/**
 * The cues of InkLyrics (the prod kit's running lyrics): one cue per shown lyric line, with its words on their sung
 * times, the look of the shot it starts in, and the gags the shots set for it. Pure, so tests can check the timing.
 */

export interface InkWord {
  text: string;
  start: number;
  end: number;
}

export interface InkCue {
  line: string;
  /** Song seconds the line shows from (its first word less `lead`). */
  start: number;
  /** Song seconds the line shows until. */
  end: number;
  world: World;
  shotId: string;
  words: InkWord[];
  gags: Rec[];
}

/** The lead vocal's words: a parenthesized run of backing words is dropped. */
export function leadWords(words: InkWord[]): InkWord[] {
  const out: InkWord[] = [];
  let depth = 0;
  for (const word of words) {
    const backing = word.text.startsWith('(') || depth > 0;
    if (word.text.startsWith('(')) depth = 1;
    if (!backing) out.push(word);
    if (depth > 0 && word.text.includes(')')) depth = 0;
  }
  return out;
}

/** A word for matching: lower case, letters, digits and hyphens only. */
export const normWord = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, '');

/** The shot playing at a song second (the last shot after the end). */
export function shotAt(shots: ResolvedShot[], seconds: number): ResolvedShot | undefined {
  return shots.find((shot) => seconds >= shot.startSeconds - 1e-6 && seconds < shot.endSeconds) ?? shots[shots.length - 1];
}

/** The lyric gags of a shot: `motion.props.lyrics.gags`. */
export function gagsOf(shot: ResolvedShot): Rec[] {
  const lyrics = rec(rec(shot.motion?.props).lyrics);
  return Array.isArray(lyrics.gags) ? lyrics.gags.filter(isRec) : [];
}

/**
 * The cues of the whole song: each lyric line not hidden and not typed by a TicketType (`ticket-type` gag), with
 * `replace` applied and backing words dropped. Words take the line's word timing when it matches the shown tokens,
 * else they are spread over the line. A cue ends `hold` after its last word, but before the next cue's lead; a line
 * with `stays-and-becomes-banner` stays until the next shot that names that gag for it starts. A line from `songEnd`
 * on belongs to the music video's post-credits scene, which has no lyric text (ADR 0063).
 */
export function inkCues(
  timing: Timing,
  shots: ResolvedShot[],
  config: Pick<InkLyricsConfig, 'replace' | 'hide' | 'lead' | 'hold'>,
  songEnd?: number,
): InkCue[] {
  const replace = Object.entries(config.replace ?? {});
  const hide = new Set(config.hide ?? []);
  const lead = config.lead ?? 0.06;
  const hold = config.hold ?? 0.5;
  const raw: InkCue[] = [];
  for (const line of timing.lines) {
    if (hide.has(line.id)) continue;
    if (songEnd !== undefined && line.start >= songEnd) continue;
    const gags = shots.flatMap((shot) => gagsOf(shot).filter((gag) => gag.line === line.id));
    if (gags.some((gag) => gag.gag === 'ticket-type')) continue;
    let text = stripParens(line.text);
    for (const [from, to] of replace) text = text.split(from).join(to);
    if (!text) continue;
    const tokens = text.split(/\s+/).filter(Boolean);
    const timed = leadWords((line.words ?? []) as InkWord[]);
    let words: InkWord[];
    if (timed.length === tokens.length) {
      words = tokens.map((token, i) => ({ text: token, start: timed[i]!.start, end: timed[i]!.end }));
    } else {
      const span = Math.max(0.2, line.end - line.start);
      words = tokens.map((token, i) => ({ text: token, start: line.start + (span * i) / tokens.length, end: line.start + (span * (i + 1)) / tokens.length }));
    }
    const start = words[0]!.start;
    const shot = shotAt(shots, start);
    raw.push({ line: line.id, start, end: words[words.length - 1]!.end, world: worldOf(shot), shotId: shot?.id ?? '', words, gags });
  }
  raw.sort((a, b) => a.start - b.start);
  return raw.map((cue, index) => {
    const next = raw[index + 1];
    let end = Math.min(cue.end + hold, next ? next.start - lead - 0.04 : cue.end + hold);
    if (cue.gags.some((gag) => gag.gag === 'stays-and-becomes-banner')) {
      const owners = shots.filter((shot) => gagsOf(shot).some((gag) => gag.line === cue.line && gag.gag === 'stays-and-becomes-banner'));
      const handover = owners.find((shot) => shot.startSeconds > cue.start + 0.1);
      if (handover) end = handover.startSeconds;
    }
    return { ...cue, start: cue.start - lead, end: Math.max(cue.end, end) };
  });
}

/** Indices of the words that are key words or belong to a key phrase (a key word also matches as a prefix). */
export function keyTokens(words: InkWord[], keyWords: string[]): Set<number> {
  const tokens = words.map((word) => normWord(word.text));
  const out = new Set<number>();
  for (const phrase of keyWords) {
    const parts = phrase.toLowerCase().split(/\s+/).map(normWord).filter(Boolean);
    if (parts.length === 0) continue;
    for (let i = 0; i + parts.length <= tokens.length; i += 1) {
      if (parts.every((part, k) => tokens[i + k] === part || tokens[i + k]!.startsWith(part))) for (let k = 0; k < parts.length; k += 1) out.add(i + k);
    }
  }
  return out;
}

/** Indices of the first exact occurrence of a phrase in the words, or none. */
export function findPhrase(words: InkWord[], phrase: string): number[] {
  const parts = phrase.toLowerCase().split(/\s+/).map(normWord).filter(Boolean);
  if (parts.length === 0) return [];
  const tokens = words.map((word) => normWord(word.text));
  for (let i = 0; i + parts.length <= tokens.length; i += 1) {
    if (parts.every((part, k) => tokens[i + k] === part)) return parts.map((_, k) => i + k);
  }
  return [];
}
