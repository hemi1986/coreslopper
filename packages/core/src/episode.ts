/**
 * Pure rules for episode projects (no I/O). The script is the authoritative
 * text of an episode; these checks run before any take is generated.
 */
import { ValidationError } from './errors.js';
import { isEnglish, isScriptId, type CharacterBible, type Line, type ProjectKind, type Script, type ScriptLine, type Section, type SetBible, type Timing } from './schema.js';
import { kindProfile } from './kind-profile.js';
import { POST_CREDITS_MAX_SECONDS } from './state.js';

/** Script line kinds that are spoken and therefore follow the TTS text rule. */
export const SPOKEN_LINE_KINDS = ['dialogue', 'voiceover', 'announcement'] as const;
/** Script line kinds that go into the subtitles: the cue as spoken is `text`, the English one `text_en` unless the project speaks English. */
export const SUBTITLED_LINE_KINDS = [...SPOKEN_LINE_KINDS, 'chat'] as const;

type SpokenLine = Extract<ScriptLine, { kind: (typeof SPOKEN_LINE_KINDS)[number] }>;
type SubtitledLine = Extract<ScriptLine, { kind: (typeof SUBTITLED_LINE_KINDS)[number] }>;

export function isSpokenLine(line: ScriptLine): line is SpokenLine {
  return (SPOKEN_LINE_KINDS as readonly string[]).includes(line.kind);
}

export function isSubtitledLine(line: ScriptLine): line is SubtitledLine {
  return (SUBTITLED_LINE_KINDS as readonly string[]).includes(line.kind);
}

/** The spoken part of a line: a leading voice description in brackets is a direction, not spoken. */
function spokenText(text: string): string {
  return text.replace(/^\s*\([^)]*\)/, '').trim();
}

/**
 * TTS reads digits, abbreviations, and symbols unreliably, so speech text must
 * spell them out ("2077" -> "zweitausendsiebenundsiebzig"). A leading voice
 * description in brackets is not spoken and is not checked.
 */
export function checkSpokenText(prompt: string): void {
  const spoken = spokenText(prompt);
  const digits = spoken.match(/\d+/g);
  const symbols = spoken.match(/[%§&€$£@#+=*\/<>~^|_]/g);
  const abbreviations = spoken.match(/\b(?:z\.\s?B|d\.\s?h|u\.\s?a|bzw|usw|ca|evtl|ggf|Nr|Dr|St|etc)\./gi);
  const found = [...(digits ?? []), ...(symbols ?? []), ...(abbreviations ?? [])];
  if (found.length > 0) {
    throw new ValidationError(
      `Speech text contains ${[...new Set(found)].join(', ')}. Spell out numbers, years, times, abbreviations, ` +
        'and symbols in words before TTS, e.g. "2077" -> "zweitausendsiebenundsiebzig", "z. B." -> "zum Beispiel".',
    );
  }
}

/** Every script line in playing order, with the ID of its scene. */
export function scriptLines(script: Script): Array<{ scene: string; line: ScriptLine }> {
  return script.scenes.flatMap((scene) => scene.lines.map((line) => ({ scene: scene.id, line })));
}

export interface ScriptCanon {
  /** The project kind; a missing kind means `episode`. A music video's script is its post-credits scene (ADR 0063). */
  kind?: ProjectKind;
  /**
   * The character and set bible. An episode always has them (its series canon). A meme writes its own
   * after the script, so before style-character its speakers and sets are checked as ids only (HS-262).
   */
  characters?: CharacterBible;
  sets?: SetBible;
  /** Seconds each library sound plays (`librarySoundSeconds`), by id: the sounds a meme's script or a post-credits scene names that the library holds. */
  sounds?: Record<string, number>;
  /** A music video only: the section ids of the song's lyrics, which no scene of its post-credits scene may take. */
  songSections?: string[];
  /** A music video only: the line ids the song's lyrics have or can get, which no line of its post-credits scene may take. */
  songLines?: string[];
  /**
   * The project's language (`release.language`, BCP-47). In an English project the English subtitles are `text`,
   * so a line needs no `text_en`; without a language every subtitled line needs it (ADR 0064).
   */
  language?: string;
}

/**
 * The scripts that are checked like a meme's: a meme's, and a music video's
 * post-credits scene (ADR 0063). They name library sounds, are checked against
 * their own bibles only once style-character wrote them, and fit in 30 seconds.
 */
function boundedScript(kind: ProjectKind | undefined): { what: string; maxSeconds: number; subtitles: boolean } | undefined {
  const { maxSeconds, subtitleDefault } = kindProfile(kind);
  // Open point: `what` is the kind's name in a message, not a profile property.
  if (maxSeconds !== undefined) return { what: 'a meme', maxSeconds, subtitles: subtitleDefault !== 'off' };
  // A post-credits scene has no subtitles (ADR 0063), so its spoken lines need no text_en.
  if (kind === 'music-video') return { what: 'a post-credits scene', maxSeconds: POST_CREDITS_MAX_SECONDS, subtitles: false };
  return undefined;
}

/**
 * The length of a script line that is known before any take exists: a pause, a
 * generated effect's duration, a library sound's (trimmed) length. Spoken and
 * chat lines are measured later, so they give `undefined`, as does an unknown sound.
 */
export function knownLineSeconds(line: ScriptLine, sounds: Record<string, number> = {}): number | undefined {
  if (line.kind === 'pause') return line.duration;
  if (line.kind !== 'sfx') return undefined;
  if (line.sound !== undefined) return line.prompt === undefined ? sounds[line.sound] : undefined;
  return line.duration;
}

/** The pause after a line, which every line but a pause has. */
function pauseAfter(line: ScriptLine): number {
  return line.kind === 'pause' ? 0 : line.pause_after;
}

/** The sound line rules (CMD-WriteMemeScript): a library sound or a prompt, exactly one; only a generated effect has a duration. */
function soundLineIssues(line: Extract<ScriptLine, { kind: 'sfx' }>, label: string, canon: ScriptCanon): string[] {
  const bounded = boundedScript(canon.kind) !== undefined;
  if (line.sound !== undefined && !bounded) {
    return [`${label} names the library sound "${line.sound}"; library sounds belong to memes and post-credits scenes, an episode's effect needs a prompt and a duration`];
  }
  if (line.sound !== undefined && line.prompt !== undefined) return [`${label} names a library sound or a prompt, not both`];
  if (line.sound === undefined && line.prompt === undefined) {
    return [bounded ? `${label} needs a library sound (sound) or a prompt` : `${label} needs a prompt and a duration`];
  }
  if (line.sound !== undefined) {
    const issues: string[] = [];
    if (canon.sounds?.[line.sound] === undefined) issues.push(`${label}: there is no library sound "${line.sound}"`);
    if (line.duration !== undefined) issues.push(`${label} has no duration; its length comes from the sound's trim`);
    return issues;
  }
  // A generated effect without a duration never parses (ScriptLineSchema).
  return [];
}

/**
 * CMD-ValidateScript: check a script against its bibles and, for a meme or a
 * post-credits scene, the sound library. Unique scene and line IDs, known
 * speakers and sets (without bibles yet: valid ids), an English subtitle on
 * every subtitled line (not for a post-credits scene, which has none, nor in
 * an English project, whose English subtitles are `text`), the TTS rule on
 * spoken text in any language, a chat speed when
 * there are chat lines, no overlapping lines yet, the sound line rules, and for
 * a meme or a post-credits scene at most 30 seconds of the lengths already
 * known (HS-264, ADR 0063); a post-credits scene takes no section id of the
 * song's lyrics. Throws one ValidationError that lists every issue.
 */
export function validateScript(script: Script, canon: ScriptCanon): void {
  const issues: string[] = [];
  const bounded = boundedScript(canon.kind);
  // An English project's English subtitles are its spoken text (ADR 0064); a post-credits scene has none (ADR 0063).
  const needsTextEn = bounded?.subtitles !== false && !isEnglish(canon.language);
  // A meme and a post-credits scene write their own bibles after the script (HS-262).
  const ownBibles = bounded !== undefined;
  const characterIds = canon.characters && new Set(canon.characters.characters.map((character) => character.id));
  const setIds = canon.sets && new Set(canon.sets.sets.map((set) => set.id));
  if (!ownBibles && !characterIds) issues.push('the script needs the character bible of its series canon');
  if (!ownBibles && !setIds) issues.push('the script needs the set bible of its series canon');

  const sceneIds = new Set<string>();
  const songSections = new Set(canon.songSections ?? []);
  for (const scene of script.scenes) {
    if (sceneIds.has(scene.id)) issues.push(`duplicate scene id "${scene.id}"`);
    sceneIds.add(scene.id);
    if (songSections.has(scene.id)) {
      issues.push(`scene "${scene.id}" has the id of a section of the song's lyrics; give the post-credits scene its own scene ids`);
    }
    if (setIds && !setIds.has(scene.set)) {
      issues.push(`scene "${scene.id}" plays in unknown set "${scene.set}"; known sets: ${[...setIds].join(', ') || 'none'}`);
    } else if (!setIds && ownBibles && !isScriptId(scene.set)) {
      issues.push(`scene "${scene.id}": set "${scene.set}" is not a valid id (lowercase letters, digits, dashes, underscores)`);
    }
  }

  const lineIds = new Set<string>();
  const songLines = new Set(canon.songLines ?? []);
  let hasChat = false;
  let knownSeconds = 0;
  for (const { scene, line } of scriptLines(script)) {
    const label = `line "${line.id}" (scene "${scene}")`;
    if (lineIds.has(line.id)) issues.push(`duplicate line id "${line.id}"`);
    lineIds.add(line.id);
    if (songLines.has(line.id)) {
      issues.push(`${label} has the id of a line of the song's lyrics; give the post-credits scene its own line ids`);
    }

    if (line.with !== undefined) {
      issues.push(`${label} sets "with: ${line.with}"; overlapping lines are not supported yet, so lines play one after another`);
    }
    if (line.kind === 'chat') hasChat = true;
    if (line.kind === 'sfx') issues.push(...soundLineIssues(line, label, canon));
    knownSeconds += (knownLineSeconds(line, canon.sounds) ?? 0) + pauseAfter(line);

    if (isSubtitledLine(line)) {
      if (characterIds && !characterIds.has(line.speaker)) issues.push(`${label} has unknown speaker "${line.speaker}"`);
      else if (!characterIds && ownBibles && !isScriptId(line.speaker)) {
        issues.push(`${label}: speaker "${line.speaker}" is not a valid id (lowercase letters, digits, dashes, underscores)`);
      }
      if (needsTextEn && !line.text_en?.trim()) issues.push(`${label} needs text_en for the English subtitles`);
    }
    if (isSpokenLine(line)) {
      try {
        checkSpokenText(line.text);
      } catch (error) {
        issues.push(`${label}: ${(error as Error).message}`);
      }
    }
  }

  if (hasChat && !script.chat) {
    issues.push('the script has chat lines but no "chat: { cps, hold }" typing speed');
  }
  if (bounded && knownSeconds > bounded.maxSeconds + 1e-9) {
    issues.push(
      `${bounded.what} lasts at most ${bounded.maxSeconds} seconds; its pauses and sounds alone add up to ${Number(knownSeconds.toFixed(3))} s`,
    );
  }

  if (issues.length > 0) throw new ValidationError('Invalid script', issues);
}

/**
 * Check that a timing file was built from this script: one section per scene
 * and one line per script line, in playing order and in the right scene.
 */
export function assertTimingMatchesScript(script: Script, timing: Timing): void {
  const issues: string[] = [];
  const sceneIds = script.scenes.map((scene) => scene.id);
  const sectionIds = [...timing.sections].sort((a, b) => a.start - b.start).map((section) => section.id);
  if (sceneIds.join('\n') !== sectionIds.join('\n')) {
    issues.push(`timing sections [${sectionIds.join(', ')}] do not match the script scenes [${sceneIds.join(', ')}]`);
  }

  const expected = scriptLines(script);
  const actual = [...timing.lines].sort((a, b) => a.start - b.start);
  if (expected.map(({ line }) => line.id).join('\n') !== actual.map((line) => line.id).join('\n')) {
    issues.push(
      `timing lines [${actual.map((line) => line.id).join(', ')}] do not match the script lines [${expected.map(({ line }) => line.id).join(', ')}]`,
    );
  } else {
    for (const [index, { scene, line }] of expected.entries()) {
      const timed = actual[index]!;
      if (timed.section !== scene) issues.push(`timing line "${line.id}" is in section "${timed.section}", not in scene "${scene}"`);
    }
  }

  if (issues.length > 0) {
    throw new ValidationError('timing.json does not match script.yaml; re-run episode-track', issues);
  }
}

/** Script line kinds that have a take: speech and sound effects. Chat and pause lines are silent. */
export function isAudibleLine(line: ScriptLine): boolean {
  return isSpokenLine(line) || line.kind === 'sfx';
}

/**
 * What a line's take is checked against (AGG-TakeRegistry): an imported take
 * against its line, a sound line's other take against the library sound's file
 * and trim (POL-TakeChosenLibrarySounds). `undefined` means the line's own copy
 * of a library sound that is gone keeps what it was made from: it only warns
 * (HS-260).
 */
export function expectedTakeSource(
  line: ScriptLine,
  take: { source: string } | undefined,
  sounds: Record<string, { hash: string; trim?: { start: number; end: number } }>,
): Record<string, unknown> | undefined {
  if (line.kind !== 'sfx' || line.sound === undefined || take?.source === 'imported') return takeSource(line);
  const sound = sounds[line.sound];
  if (sound) return takeSource(line, sound);
  return take?.source === `library:${line.sound}` ? undefined : takeSource(line);
}

/**
 * What a take is made from. Its canonical hash is the take's text hash: a
 * different text, speaker, prompt, or effect length makes the take stale.
 */
export function takeSource(line: ScriptLine, sound?: { hash: string; trim?: { start: number; end: number } }): Record<string, unknown> {
  if (isSpokenLine(line)) return { kind: line.kind, speaker: line.speaker, text: line.text };
  // A library sound's take is a copy of the sound's file, trimmed: both are what it is made from (Q14).
  if (line.kind === 'sfx' && line.sound !== undefined) {
    return sound ? { kind: 'sfx', sound: line.sound, file: sound.hash, trim: sound.trim ?? null } : { kind: 'sfx', sound: line.sound };
  }
  if (line.kind === 'sfx') return { kind: 'sfx', prompt: line.prompt, duration: line.duration };
  throw new ValidationError(`Script line "${line.id}" (${line.kind}) has no take.`);
}

/** What a scene's ambience is made from; it is looped or trimmed to the scene, so its length is not part of it. */
export function ambienceSource(prompt: string): Record<string, unknown> {
  return { kind: 'ambience', prompt };
}

/** How long a chat line stays on screen: its characters at the typing speed, plus the hold. */
export function chatSeconds(text: string, chat: NonNullable<Script['chat']>): number {
  return [...text].length / chat.cps + chat.hold;
}

export interface Placement {
  duration: number;
  sections: Section[];
  lines: Line[];
}

/**
 * Place the script lines strictly one after another. A spoken line or a
 * library sound lasts as long as its take, a generated effect or pause as
 * long as its `duration`, a chat line as long as `chatSeconds`; `pause_after`
 * is silence before the next line.
 * Scenes become sections that start at 0 and cover the episode without gaps;
 * the last one ends after the last line's pause. Times are rounded to
 * milliseconds without drift.
 */
export function placeLines(script: Script, takeDurations: Record<string, number>): Placement {
  const ms = (seconds: number) => Math.round(seconds * 1000);
  const sections: Section[] = [];
  const lines: Line[] = [];
  let cursor = 0;

  for (const scene of script.scenes) {
    const sceneStart = cursor;
    for (const line of scene.lines) {
      let length: number;
      // A spoken line and a library sound last as long as their take; the take of a sound is its trimmed copy.
      if (isSpokenLine(line) || (line.kind === 'sfx' && line.sound !== undefined)) {
        const take = takeDurations[line.id];
        if (take === undefined) throw new ValidationError(`Script line "${line.id}" has no take duration.`);
        length = ms(take);
      } else if (line.kind === 'chat') {
        if (!script.chat) throw new ValidationError('The script has chat lines but no "chat: { cps, hold }" typing speed.');
        length = ms(chatSeconds(line.text, script.chat));
      } else {
        if (line.duration === undefined) throw new ValidationError(`Script line "${line.id}" has no duration.`);
        length = ms(line.duration);
      }
      const text = isSubtitledLine(line) ? line.text : '';
      lines.push({ id: line.id, section: scene.id, start: cursor / 1000, end: (cursor + length) / 1000, text, words: [] });
      cursor += length + (line.kind === 'pause' ? 0 : ms(line.pause_after));
    }
    sections.push({ id: scene.id, label: scene.id, start: sceneStart / 1000, end: cursor / 1000, confidence: 1, sources: ['script'] });
  }

  return { duration: cursor / 1000, sections, lines };
}

/**
 * RMS envelope of mono PCM samples (-1..1), peak-normalized to 0..1, with
 * centered frames like the music-video audio analysis.
 */
export function rmsEnvelope(samples: Float32Array, hop = 512, frame = 2048): number[] {
  const count = Math.floor(samples.length / hop) + 1;
  const half = Math.floor(frame / 2);
  const values: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const center = index * hop;
    let sum = 0;
    for (let offset = -half; offset < frame - half; offset += 1) {
      const sample = samples[center + offset] ?? 0;
      sum += sample * sample;
    }
    values.push(Math.sqrt(sum / frame));
  }
  const peak = Math.max(0, ...values);
  return values.map((value) => (peak > 0 ? Math.round((value / peak) * 100_000) / 100_000 : 0));
}

export interface SubtitleCue {
  /** The script line the cue belongs to. */
  id: string;
  start: number;
  end: number;
  text: string;
}

/** Break subtitle text into at most two balanced lines of about `width` characters. */
function wrapSubtitle(text: string, width = 42): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= width) return clean;
  const words = clean.split(' ');
  let best = clean;
  let bestScore = Infinity;
  for (let index = 1; index < words.length; index += 1) {
    const first = words.slice(0, index).join(' ');
    const second = words.slice(index).join(' ');
    const score = Math.max(first.length, second.length);
    if (score < bestScore) {
      bestScore = score;
      best = `${first}\n${second}`;
    }
  }
  return best;
}

/**
 * The subtitles that show `shown`: one cue per dialogue, voice-over, announcement, and chat line, timed by the
 * (effective) timing, in playing order. `spoken` is the words as spoken (`text`); `en` is the English translation
 * (`text_en`), or `text` itself in a project whose `language` is English (ADR 0064).
 * An sfx or pause line carries a cue only for on-screen text, which a script writes in English.
 */
export function subtitleCues(script: Script, timing: Timing, shown: 'en' | 'spoken' = 'en', language?: string): SubtitleCue[] {
  const cues: SubtitleCue[] = [];
  const asSpoken = shown === 'spoken' || isEnglish(language);
  for (const { line } of scriptLines(script)) {
    let text: string | undefined;
    if (line.kind === 'sfx' || line.kind === 'pause') {
      // An sfx or pause line carries a subtitle only for on-screen text (a label, a sign, a message), and only in English.
      if (shown !== 'en' || !line.text_en?.trim()) continue;
      text = line.text_en;
    } else if (isSubtitledLine(line)) {
      text = asSpoken ? spokenText(line.text) : line.text_en;
    } else continue;
    const timed = timing.lines.find((candidate) => candidate.id === line.id);
    if (!timed) throw new ValidationError(`Script line "${line.id}" is not in the timing; re-run episode-track.`);
    if (!text?.trim()) throw new ValidationError(`Script line "${line.id}" has no ${asSpoken ? 'text' : 'text_en'}.`);
    cues.push({ id: line.id, start: timed.start, end: timed.end, text: wrapSubtitle(text) });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function srtTime(seconds: number): string {
  const total = Math.round(seconds * 1000);
  const ms = total % 1000;
  const s = Math.floor(total / 1000) % 60;
  const m = Math.floor(total / 60_000) % 60;
  const h = Math.floor(total / 3_600_000);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

/** The English subtitles of an episode as an SRT file; in an English project (`language`) they are its spoken text. */
export function buildSrt(script: Script, timing: Timing, language?: string): string {
  return subtitleCues(script, timing, 'en', language)
    .map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`)
    .join('\n');
}
