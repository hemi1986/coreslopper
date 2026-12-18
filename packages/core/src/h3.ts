import { z } from 'zod';
import { ValidationError } from './errors.js';

/** Python's round(): halves go to the even neighbour, as the H3 graphs' math expression evaluates it. */
function roundHalfEven(value: number): number {
  const rounded = Math.round(value);
  return Math.abs(value % 1) === 0.5 && rounded % 2 !== 0 ? rounded - 1 : rounded;
}

/** The frame of a second in a MiniMax H3 clip at 24 fps: `round(seconds × 24)` (halves to even), as the graphs count. */
export function h3FrameAt(seconds: number): number {
  return roundHalfEven(seconds * 24);
}

/** MiniMax H3's 24 fps frame count: `round(seconds × 24)` (halves to even), at least 5, rounded up to 17n+5. */
export function h3Frames(seconds: number): number {
  const target = Math.max(5, h3FrameAt(seconds));
  return target + ((((5 - (target % 17)) % 17) + 17) % 17);
}

/** MiniMax H3 Max's Extend mode starts a new clip with this many frames of the clip it continues (ST-237). */
export const H3_EXTEND_FRAMES = 22;

/** The frames Extend generates for a clip of `seconds`: the shortest H3 length that holds it after the overlap. */
export function h3ExtendFrames(seconds: number): number {
  // Every started frame counts, so that the filed clip is never shorter than asked; the epsilon drops float noise.
  return h3Frames((Math.ceil(seconds * 24 - 1e-6) + H3_EXTEND_FRAMES) / 24);
}

/**
 * The **H3 Prompt** (ST-186): the structured prompt of plain MiniMax H3 models (`vast`, and `comfyui/minimax-h3` since ST-209), as an item's `h3` object next to `prompt`, `flex` and `fl2va`. Two forms, by the catalog operation's `h3`
 * field (ST-179):
 *
 * - **base** (text-to-video, image-to-video, first-and-last-frame): shots, a soundscape and optional music, rendered
 *   as the three fields `integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`;
 * - **ref** (reference-to-video, lip-sync, first-and-last-frame on `vast`): subject definitions (and the frames a
 *   clip is anchored to), a summary with its task types, the retention analysis, shots after an optional style
 *   sentence, soundscape and music, rendered as six sections.
 *
 * The layout follows MiniMax's two prompt-writing guides (`docs/research/h3-ideogram-prompting.md` F11–F17); it is
 * pinned by the skeletons in `tests/fixtures/h3/` (HS-300). The words inside the fields are the agent's work
 * (`ai-clips`, `h3.md`); this module checks the form only.
 */

/** The task types of a reference-form summary, in the guide's order. */
export const H3_TASKS = [
  'keyframe completion',
  'reference generation',
  'video editing',
  'video continuation',
  'audio reuse',
  'audio reference',
] as const;

/** How much of a subject the clip keeps. */
export const H3_SUBJECT_MARKERS = ['fully_preserved', 'partially_preserved', 'attribute_transfer', 'weak_reference'] as const;
/** How much of an audio reference the clip keeps. */
export const H3_AUDIO_MARKERS = ['fully_copy', 'partially_copy', 'reference', 'weak_reference'] as const;

/** `non_diegetic_music` without music. */
export const H3_NO_MUSIC = 'N/A';

const Text = z.string().trim().min(1);

export const H3ShotSchema = z
  .object({
    /** What the shot shows and sounds like, camera written as an action in the sentence. */
    text: Text,
    /** The second the shot starts; every shot after the first has one, the first none. */
    at: z.number().nonnegative().optional(),
  })
  .strict();

export const H3BasePromptSchema = z
  .object({
    shots: z.array(H3ShotSchema).min(1),
    /** The sound inside the scene: ambience, effects, the voices' timbre. */
    soundscape: Text,
    /** Music only the audience hears; `N/A` without it. */
    music: Text.optional(),
  })
  .strict();

export const H3RetentionSchema = z
  .object({
    /** The `<Subject N>` the entry is about (1-based); or `audio`. */
    subject: z.number().int().min(1).optional(),
    /** The `<Audio N>` the entry is about (1-based); or `subject`. */
    audio: z.number().int().min(1).optional(),
    /** The `<Picture N>` frame the entry is about (1-based), one of the prompt's `pictures`. */
    picture: z.number().int().min(1).optional(),
    marker: z.enum([...new Set([...H3_SUBJECT_MARKERS, ...H3_AUDIO_MARKERS])] as [string, ...string[]]),
    /** The shots (1-based) a subject appears in; an audio entry has none. */
    shots: z.array(z.number().int().min(1)).min(1).optional(),
    text: Text,
  })
  .strict();

export const H3RefPromptSchema = z
  .object({
    /** One definition per subject, numbered `<Subject 1>`, `<Subject 2>`, … in this order: "the woman in <Picture 1>, …". */
    subjects: z.array(Text).min(1),
    /**
     * The references that are concrete frames of the clip (first frame, keyframe, last frame), each with its
     * `<Picture N>`: "the first frame of [Shot 1], showing …". A reference that only gives a subject's look is cited
     * in the subject's definition instead.
     */
    pictures: z
      .array(z.object({ picture: z.number().int().min(1), text: Text }).strict())
      .optional(),
    /** Definitions of the audio references, numbered `<Audio 1>`, … in this order: "the vocal the singer lip-syncs". */
    audios: z.array(Text).optional(),
    summary: z
      .object({
        tasks: z.array(z.enum(H3_TASKS)).min(1),
        text: Text,
      })
      .strict(),
    retention: z.array(H3RetentionSchema).min(1),
    /** One or two sentences on the look, before the first shot. */
    style: Text.optional(),
    shots: z.array(H3ShotSchema).min(1),
    soundscape: Text,
    music: Text.optional(),
  })
  .strict();

/** An item's `h3`: the base form or the reference form; `subjects` tells them apart. */
export const H3PromptSchema = z.union([H3RefPromptSchema, H3BasePromptSchema]);

export type H3Shot = z.infer<typeof H3ShotSchema>;
export type H3BasePrompt = z.infer<typeof H3BasePromptSchema>;
export type H3RefPrompt = z.infer<typeof H3RefPromptSchema>;
export type H3Prompt = z.infer<typeof H3PromptSchema>;
export type H3Form = 'base' | 'ref';

export function h3FormOf(prompt: H3Prompt): H3Form {
  return 'subjects' in prompt ? 'ref' : 'base';
}

/** The task types a reference-form prompt's summary asks for; empty for the base form. */
export function h3SummaryTasks(prompt: H3Prompt): readonly string[] {
  return h3FormOf(prompt) === 'ref' ? (prompt as H3RefPrompt).summary.tasks : [];
}

/**
 * Words a prompt of an item with a Control Video must never name (ADR 0073, F26 of tela-local-provider research): the
 * prompt describes the scene, and the model draws the control.
 */
export const CONTROL_PROMPT_WORDS = [
  'mannequin',
  'grey figure',
  'depth map',
  'skeleton',
  'pose overlay',
  'control video',
] as const;

/** The first control word a prompt contains (case-insensitive, with whitespace and hyphen/underscore runs normalized), if any. */
export function controlPromptViolation(prompt: string): string | undefined {
  const normalized = prompt.toLowerCase().replace(/[\s_-]+/g, ' ').trim();
  return CONTROL_PROMPT_WORDS.find((word) => normalized.includes(word));
}

/** A cut time as the guides write it: `MM:SS.mmm`. */
export function h3Time(seconds: number): string {
  const millis = Math.round(seconds * 1000);
  const minutes = Math.floor(millis / 60_000);
  const rest = millis - minutes * 60_000;
  return `${String(minutes).padStart(2, '0')}:${String(Math.floor(rest / 1000)).padStart(2, '0')}.${String(rest % 1000).padStart(3, '0')}`;
}

function shotLine(shot: H3Shot, index: number): string {
  return index === 0 ? `[Shot 1] ${shot.text}` : `[Shot ${index + 1}] At ${h3Time(shot.at ?? 0)}, ${shot.text}`;
}

/**
 * The alignment line of the base guide that opens an image-to-video or first-and-last-frame prompt on a model whose
 * keyframes are labelled (`vast`): the first frame at 0.00 s, the last frame at the clip's length to two decimals.
 */
export interface H3Alignment {
  lastFrame: boolean;
  /** The clip's length in seconds. */
  seconds: number;
  /** The shot the last frame belongs to: the last one. */
  lastShot: number;
}

function alignmentLine(alignment: H3Alignment): string {
  if (!alignment.lastFrame) return 'For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.';
  return (
    'How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; ' +
    `Picture 2 (from Shot ${alignment.lastShot}) aligns with the ${alignment.seconds.toFixed(2)}-second mark of the target video.`
  );
}

function retentionLine(entry: z.infer<typeof H3RetentionSchema>): string {
  if (entry.audio !== undefined) return `<Audio ${entry.audio}>: ${entry.marker} - ${entry.text}`;
  if (entry.picture !== undefined) return `<Picture ${entry.picture}>: ${entry.marker} - ${entry.text}`;
  const shots = entry.shots ? ` (appears in ${entry.shots.map((shot) => `[Shot ${shot}]`).join(', ')})` : '';
  return `<Subject ${entry.subject}>${shots}: ${entry.marker} - ${entry.text}`;
}

/** The prompt text of an H3 prompt. `alignment` opens a base-form keyframe prompt (vast only). */
export function renderH3Prompt(prompt: H3Prompt, options: { alignment?: H3Alignment } = {}): string {
  const music = prompt.music ?? H3_NO_MUSIC;
  if (h3FormOf(prompt) === 'base') {
    const base = prompt as H3BasePrompt;
    const fields = [
      `integrated_multimodal_description: ${base.shots.map(shotLine).join(' ')}`,
      `overall_soundscape: ${base.soundscape}`,
      `non_diegetic_music: ${music}`,
    ];
    return [...(options.alignment ? [alignmentLine(options.alignment)] : []), ...fields].join('\n\n');
  }
  const ref = prompt as H3RefPrompt;
  const sections: [string, string[]][] = [
    [
      'subject_definitions',
      [
        ...ref.subjects.map((subject, index) => `<Subject ${index + 1}> is ${subject}`),
        ...(ref.pictures ?? []).map((frame) => `<Picture ${frame.picture}> is ${frame.text}`),
        ...(ref.audios ?? []).map((audio, index) => `<Audio ${index + 1}> is ${audio}`),
      ],
    ],
    ['summary', [`[${ref.summary.tasks.join(' + ')}] ${ref.summary.text}`]],
    ['retention_analysis', ref.retention.map(retentionLine)],
    ['detailed_description', [...(ref.style ? [ref.style] : []), ...ref.shots.map(shotLine)]],
    ['overall_soundscape', [ref.soundscape]],
    ['non_diegetic_music', [music]],
  ];
  return sections.map(([name, lines]) => [`${name}:`, ...lines].join('\n')).join('\n\n');
}

/** Every piece of text in a prompt, for the label checks. */
function texts(prompt: H3Prompt): string[] {
  if (h3FormOf(prompt) === 'base') {
    const base = prompt as H3BasePrompt;
    return [...base.shots.map((shot) => shot.text), base.soundscape, ...(base.music ? [base.music] : [])];
  }
  const ref = prompt as H3RefPrompt;
  return [
    ...ref.subjects,
    ...(ref.pictures ?? []).map((frame) => frame.text),
    ...(ref.audios ?? []),
    ref.summary.text,
    ...ref.retention.map((entry) => entry.text),
    ...(ref.style ? [ref.style] : []),
    ...ref.shots.map((shot) => shot.text),
    ref.soundscape,
    ...(ref.music ? [ref.music] : []),
  ];
}

/** The highest number a label kind is used with in a text, e.g. `labelMax(text, 'Picture')`. */
function labelMax(text: string, kind: string): number {
  let max = 0;
  for (const match of text.matchAll(new RegExp(`<${kind} (\\d+)>`, 'g'))) max = Math.max(max, Number(match[1]));
  return max;
}

const KIND_NOUN: Record<string, [string, string]> = {
  Picture: ['image reference', 'image references'],
  Video: ['video reference', 'video references'],
  Audio: ['audio reference', 'audio references'],
};

/** What a check needs to know of the item an H3 prompt belongs to. */
export interface H3CheckContext {
  /** The form the item's catalog operation takes. */
  form: H3Form;
  /** The model, for the message: `vast/minimax-h3`. */
  model: string;
  /** The clip's length in seconds, when known before the call. */
  seconds?: number;
  /** The item's references per kind, in the order the labels count them (F19). */
  references: { images: number; videos: number; audios: number };
  /**
   * The item's guide frames (MiniMax H3 Max, Multiframe): the keyframe and each of them is a frame of the clip, so
   * `pictures` defines `<Picture 1>` (the keyframe) to `<Picture n+1>`.
   */
  guideFrames?: number;
}

const SPEAKER_ID = /\(S\d+(?:\s*,\s*S\d+)*\)/;

/**
 * Checks an H3 prompt before any call (ST-186): the form fits the operation, shot times rise strictly inside the clip
 * and the first shot has none, every `<Subject N>` is defined, every `<Picture N>`, `<Video N>` and `<Audio N>` has a
 * reference of its kind, the markers fit subject or audio, a `<d>` block opens with a language tag, and a retention
 * entry carries no speaker id. A failure is a `ValidationError` that says what to change.
 */
export function checkH3Prompt(prompt: H3Prompt, context: H3CheckContext): void {
  const form = h3FormOf(prompt);
  if (form !== context.form) {
    throw new ValidationError(
      form === 'base'
        ? `${context.model} takes the reference form of the h3 prompt here (subjects, summary, retention, shots); this one has the base form.`
        : `${context.model} takes the base form of the h3 prompt here (shots, soundscape, music); this one has the reference form.`,
    );
  }

  prompt.shots.forEach((shot, index) => {
    const number = index + 1;
    if (index === 0) {
      if (shot.at !== undefined) throw new ValidationError('h3 shot 1 has no "at": the first shot starts at the beginning of the clip.');
      return;
    }
    if (shot.at === undefined) throw new ValidationError(`h3 shot ${number} needs "at": the second it starts.`);
    const previous = prompt.shots[index - 1]!.at ?? 0;
    if (shot.at <= previous) {
      throw new ValidationError(`h3 shot ${number} starts at ${shot.at} s, not after shot ${index} (${previous} s): shot times rise strictly.`);
    }
    if (context.seconds !== undefined && shot.at >= context.seconds) {
      throw new ValidationError(`h3 shot ${number} starts at ${shot.at} s, outside the ${context.seconds} s clip`);
    }
  });

  const all = texts(prompt).join('\n');
  if (form === 'ref') {
    const ref = prompt as H3RefPrompt;
    const used = labelMax(all, 'Subject');
    if (used > ref.subjects.length) {
      throw new ValidationError(`The h3 prompt names <Subject ${used}>, but defines ${ref.subjects.length} subject${ref.subjects.length === 1 ? '' : 's'}.`);
    }
    const frames = (ref.pictures ?? []).map((frame) => frame.picture);
    const twice = frames.find((picture, index) => frames.indexOf(picture) !== index);
    if (twice !== undefined) throw new ValidationError(`The h3 prompt defines <Picture ${twice}> twice.`);
    for (const picture of frames) {
      if (picture > context.references.images) {
        throw new ValidationError(`The h3 prompt defines <Picture ${picture}>, but the item has ${context.references.images} image reference(s).`);
      }
    }
    const anchored = context.guideFrames === undefined ? 0 : context.guideFrames + 1;
    for (let picture = 1; picture <= anchored; picture += 1) {
      if (!frames.includes(picture)) {
        throw new ValidationError(
          `${context.model}: <Picture ${picture}> is not defined under "pictures"; define the keyframe as <Picture 1> and guide frame n as <Picture n+1>.`,
        );
      }
    }
    for (const entry of ref.retention) {
      const about = [entry.subject, entry.audio, entry.picture].filter((value) => value !== undefined).length;
      if (about !== 1) {
        throw new ValidationError('An h3 retention entry is about one subject, one audio or one picture: give "subject", "audio" or "picture".');
      }
      if (entry.picture !== undefined) {
        if (!frames.includes(entry.picture)) {
          throw new ValidationError(`An h3 retention entry is about <Picture ${entry.picture}>, which "pictures" does not define.`);
        }
        if (!(H3_SUBJECT_MARKERS as readonly string[]).includes(entry.marker)) {
          throw new ValidationError(`<Picture ${entry.picture}> takes one of ${H3_SUBJECT_MARKERS.join(', ')}, not ${entry.marker}.`);
        }
        if (entry.shots) throw new ValidationError(`The retention entry of <Picture ${entry.picture}> names no shots; its definition says which shot it anchors.`);
      } else if (entry.subject !== undefined) {
        if (entry.subject > ref.subjects.length) throw new ValidationError(`An h3 retention entry is about <Subject ${entry.subject}>, which is not defined.`);
        if (!(H3_SUBJECT_MARKERS as readonly string[]).includes(entry.marker)) {
          throw new ValidationError(`<Subject ${entry.subject}> takes one of ${H3_SUBJECT_MARKERS.join(', ')}, not ${entry.marker}.`);
        }
        const outside = entry.shots?.find((shot) => shot > ref.shots.length);
        if (outside !== undefined) throw new ValidationError(`An h3 retention entry names [Shot ${outside}], but the prompt has ${ref.shots.length} shot(s).`);
      } else {
        if (!(H3_AUDIO_MARKERS as readonly string[]).includes(entry.marker)) {
          throw new ValidationError(`<Audio ${entry.audio}> takes one of ${H3_AUDIO_MARKERS.join(', ')}, not ${entry.marker}.`);
        }
        if (entry.shots) throw new ValidationError(`The retention entry of <Audio ${entry.audio}> names no shots.`);
      }
      if (SPEAKER_ID.test(entry.text)) {
        throw new ValidationError('An h3 retention entry carries no speaker id such as (S1): speaker ids belong in the shots.');
      }
    }
  }

  const counts: Record<string, number> = {
    Picture: context.references.images,
    Video: context.references.videos,
    Audio: context.references.audios,
  };
  for (const kind of ['Picture', 'Video', 'Audio'] as const) {
    const used = labelMax(all, kind);
    const have = counts[kind]!;
    if (used > have) {
      const [one, many] = KIND_NOUN[kind]!;
      throw new ValidationError(`The h3 prompt names <${kind} ${used}>, but the item has ${have} ${have === 1 ? one : many}`);
    }
  }
  if (form === 'ref') {
    const defined = (prompt as H3RefPrompt).audios?.length ?? 0;
    if (defined > context.references.audios) {
      throw new ValidationError(`The h3 prompt defines ${defined} audio reference(s), but the item has ${context.references.audios}.`);
    }
  }

  for (const match of all.matchAll(/<d>([^]*?)<\/d>/g)) {
    if (!/^\s*\[[^\]\n]+\]/.test(match[1]!)) {
      throw new ValidationError(`A <d> block opens with its language, such as <d>[German] …</d>; this one does not: <d>${match[1]!.slice(0, 40)}</d>`);
    }
  }
}
