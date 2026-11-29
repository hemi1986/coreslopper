import { z } from 'zod';
import { ValidationError } from './errors.js';
import { motionPropsFor, renderedMotionComponents } from './motion-props.js';
import { resolveColorToken } from './palette.js';
import type { Shot, StyleBible, Timing } from './schema.js';

/**
 * 2D motion components of the motion toolkit (ST-090): `LottieLayer` plays a Lottie animation frame-exactly, and
 * `KineticLyrics` animates the shot's lyric line word by word on the sung times with a paused GSAP timeline.
 */

/** Where a 2D layer sits: a named place, or the centre point as `[x, y]` fractions of the frame (0..1). */
export const NAMED_POSITIONS = ['center', 'top', 'bottom'] as const;
export type NamedPosition = (typeof NAMED_POSITIONS)[number];
export type MotionPosition = NamedPosition | [number, number];

const fraction = (axis: string) =>
  z
    .number({ error: (issue) => `position ${axis} must be a number from 0 to 1; got ${JSON.stringify(issue.input)}` })
    .min(0, { error: `position ${axis} must be from 0 to 1` })
    .max(1, { error: `position ${axis} must be from 0 to 1` });

export const MotionPositionSchema = z.union([z.enum(NAMED_POSITIONS), z.tuple([fraction('x'), fraction('y')])], {
  error: (issue) =>
    `position must be one of ${NAMED_POSITIONS.join(', ')} or [x, y] with fractions from 0 to 1; got ${JSON.stringify(issue.input)}`,
});

/** The keys every motion component accepts besides its own: the shot's sound cues and the 3D effects list. */
const SHARED_KEYS = ['chimes', 'postfx'] as const;

function strictProps<S extends z.ZodRawShape>(shape: S) {
  const keys = [...Object.keys(shape), ...SHARED_KEYS];
  return z.strictObject(
    { ...shape, chimes: z.unknown().optional(), postfx: z.unknown().optional() },
    {
      error: (issue) =>
        issue.code === 'unrecognized_keys'
          ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}; valid keys: ${keys.join(', ')}`
          : undefined,
    },
  );
}

/** The project path a LottieLayer plays: `assets/lottie/<name>.json`. */
export const LOTTIE_SRC = /^assets\/lottie\/[^/\\]+\.json$/;

export const LOTTIE_FITS = ['contain', 'cover'] as const;
export const LOTTIE_SYNCS = ['free', 'beat'] as const;

const positive = (name: string) =>
  z
    .number({ error: (issue) => `${name} must be a number; got ${JSON.stringify(issue.input)}` })
    .positive({ error: `${name} must be above 0` });

/** `motion.props` of a LottieLayer. Strict: an unknown key fails. */
export const LottiePropsSchema = strictProps({
  src: z
    .string({ error: 'src must name the Lottie file, assets/lottie/<name>.json' })
    .regex(LOTTIE_SRC, { error: (issue) => `src must be a file assets/lottie/<name>.json; got ${JSON.stringify(issue.input)}` }),
  loop: z.boolean({ error: (issue) => `loop must be true or false; got ${JSON.stringify(issue.input)}` }).default(true),
  playbackRate: positive('playbackRate').default(1),
  fit: z
    .enum(LOTTIE_FITS, { error: (issue) => `fit must be one of ${LOTTIE_FITS.join(', ')}; got ${JSON.stringify(issue.input)}` })
    .default('contain'),
  position: MotionPositionSchema.default('center'),
  scale: positive('scale').default(1),
  sync: z
    .enum(LOTTIE_SYNCS, { error: (issue) => `sync must be one of ${LOTTIE_SYNCS.join(', ')}; got ${JSON.stringify(issue.input)}` })
    .default('free'),
  tint: z.string({ error: 'tint must name a style role' }).min(1).optional(),
});
export type LottieProps = z.output<typeof LottiePropsSchema>;

/** The LottieLayer props as the renderer gets them: `src` is then the public path the CLI made of the project path. */
const LottieRenderPropsSchema = LottiePropsSchema.extend({ src: z.string().min(1) });

export const KINETIC_PRESETS = ['rise', 'typewriter', 'scramble', 'wave', 'punch'] as const;
export type KineticPreset = (typeof KINETIC_PRESETS)[number];
export const KINETIC_SPLITS = ['words', 'chars'] as const;
export type KineticSplit = (typeof KINETIC_SPLITS)[number];

/** The typography key a KineticLyrics shot uses when it names none: the style the lyrics overlay uses. */
export const LYRIC_TYPOGRAPHY = 'body';

/** `motion.props` of a KineticLyrics shot. Strict: an unknown key fails. */
export const KineticPropsSchema = strictProps({
  preset: z.enum(KINETIC_PRESETS, {
    error: (issue) => `preset must be one of ${KINETIC_PRESETS.join(', ')}; got ${JSON.stringify(issue.input)}`,
  }),
  split: z
    .enum(KINETIC_SPLITS, { error: (issue) => `split must be one of ${KINETIC_SPLITS.join(', ')}; got ${JSON.stringify(issue.input)}` })
    .default('words'),
  typography: z.string({ error: 'typography must name a style key' }).min(1).default(LYRIC_TYPOGRAPHY),
  position: MotionPositionSchema.default('center'),
});
export type KineticProps = z.output<typeof KineticPropsSchema>;

/** The parsed LottieLayer props of a shot (any `src`), or undefined when they are invalid (validation has refused those). */
export function lottieProps(shot: Pick<Shot, 'motion' | 'source' | 'layers'>): LottieProps | undefined {
  const parsed = LottieRenderPropsSchema.safeParse(motionPropsFor(shot, 'LottieLayer'));
  return parsed.success ? parsed.data : undefined;
}

/** The parsed KineticLyrics props of a shot, or undefined when they are invalid. */
export function kineticProps(shot: Pick<Shot, 'motion' | 'source' | 'layers'>): KineticProps | undefined {
  const parsed = KineticPropsSchema.safeParse(motionPropsFor(shot, 'KineticLyrics'));
  return parsed.success ? parsed.data : undefined;
}

function propsError(component: string, shotId: string, error: z.ZodError): ValidationError {
  const issue = error.issues[0]!;
  const field = issue.path.length ? `motion.props.${issue.path.map(String).join('.')}` : 'motion.props';
  return new ValidationError(`${component} shot "${shotId}" ${field}: ${issue.message}.`);
}

/** Beats in one bar: timing.json carries the tempo, not the metre, so a bar is four beats. */
export const BEATS_PER_BAR = 4;

/** The length of one bar in seconds at a tempo. */
export function barSeconds(bpm: number): number {
  return (BEATS_PER_BAR * 60) / bpm;
}

/**
 * The 2D components of a shot (ST-090): a LottieLayer needs valid props, a file under `assets/lottie/`, a tint that
 * is a style role and, with `sync: beat`, the song's tempo; a KineticLyrics shot needs valid props, a typography key
 * of the style bible and its lyric text. The file and its provenance sidecar are checked by `validateProject`.
 */
export function validateMotion2d(shot: Shot, timing: Timing, style: StyleBible, warnings: string[]): void {
  const components = renderedMotionComponents(shot);
  const props = shot.motion?.props ?? {};
  if (components.includes('LottieLayer')) {
    const parsed = LottiePropsSchema.safeParse(motionPropsFor(shot, 'LottieLayer'));
    if (!parsed.success) throw propsError('LottieLayer', shot.id, parsed.error);
    const { tint, sync } = parsed.data;
    if (tint !== undefined && resolveColorToken(style, tint, '') === '') {
      throw new ValidationError(`LottieLayer shot "${shot.id}" tint "${tint}" is no role or palette key of the style bible.`);
    }
    if (sync === 'beat' && !timing.bpm) {
      throw new ValidationError(`LottieLayer shot "${shot.id}" sets sync: beat, but timing.json has no bpm.`);
    }
    if (sync === 'beat' && props.playbackRate !== undefined) {
      warnings.push(`LottieLayer shot "${shot.id}" sets playbackRate with sync: beat; one cycle lasts one bar and playbackRate is ignored.`);
    }
  }
  if (components.includes('KineticLyrics')) {
    if (!shot.text?.trim()) {
      throw new ValidationError(`KineticLyrics shot "${shot.id}" has no lyric text; set text to the line it animates.`);
    }
    const parsed = KineticPropsSchema.safeParse(motionPropsFor(shot, 'KineticLyrics'));
    if (!parsed.success) throw propsError('KineticLyrics', shot.id, parsed.error);
    if (!style.typography[parsed.data.typography]) {
      throw new ValidationError(
        `KineticLyrics shot "${shot.id}" typography "${parsed.data.typography}" is no key of the style bible's typography (${Object.keys(style.typography).join(', ')}).`,
      );
    }
  }
}

export const LOTTIE_SOURCES = ['lottiefiles', 'user'] as const;

/**
 * The provenance sidecar next to a Lottie file, `assets/lottie/<name>.source.yaml`, in the fields of the Openverse
 * sidecar (ST-089): where it came from, under which licence, and the credit the release carries when the licence asks
 * for one. A file from LottieFiles names its page.
 */
export const LottieSourceSchema = z
  .object({
    version: z.literal(1).default(1),
    /** `lottiefiles` for a file from LottieFiles, `user` for one the user made or brought. */
    source: z.enum(LOTTIE_SOURCES),
    title: z.string().optional(),
    /** The page the animation is published on; required for a LottieFiles file. */
    landing_url: z.string().url().optional(),
    file_url: z.string().url().optional(),
    creator: z.string().optional(),
    creator_url: z.string().url().optional(),
    /** The licence as people write it (`Lottie Simple License`, `CC BY 4.0`). */
    licence: z.string().trim().min(1),
    licence_url: z.string().url().optional(),
    /** The credit text the release's credits carry. */
    credit: z.string().min(1).optional(),
    /** When the file was downloaded, ISO 8601. */
    retrieved: z.string().min(1).optional(),
  })
  .refine((value) => value.source !== 'lottiefiles' || Boolean(value.landing_url), {
    error: 'a LottieFiles animation needs landing_url, the page it is published on',
    path: ['landing_url'],
  });
export type LottieSource = z.infer<typeof LottieSourceSchema>;

/** The sidecar path of a Lottie file: `assets/lottie/<name>.source.yaml` for `assets/lottie/<name>.json`. */
export function lottieSidecarPath(file: string): string {
  return `${file.replace(/\.json$/i, '')}.source.yaml`;
}

/** The fields of a Lottie file the renderer's clock and layout read; every other field is lottie-web's business. */
export const LottieFileSchema = z
  .object({
    fr: z.number({ error: 'fr (frame rate) must be a number' }).positive({ error: 'fr (frame rate) must be above 0' }),
    ip: z.number({ error: 'ip (first frame) must be a number' }).default(0),
    op: z.number({ error: 'op (last frame) must be a number' }),
    w: z.number({ error: 'w (width) must be a number' }).positive({ error: 'w (width) must be above 0' }),
    h: z.number({ error: 'h (height) must be a number' }).positive({ error: 'h (height) must be above 0' }),
  })
  .refine((data) => data.op > data.ip, { error: 'op (last frame) must be after ip (first frame)' });

/**
 * The first reason a parsed Lottie file cannot be played, as a sentence, or undefined. Refused: a file without a
 * positive frame rate, size and frame range; any After Effects expression (a string `x` on a property, which the full
 * lottie-web build runs through `eval`); an image or other asset that is not embedded as a `data:` URI, which the
 * render would fetch.
 */
export function lottieFileProblem(data: unknown): string | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'it is not a Lottie animation (a JSON object)';
  const parsed = LottieFileSchema.safeParse(data);
  if (!parsed.success) return parsed.error.issues[0]!.message;
  let expression = false;
  const walk = (value: unknown): void => {
    if (expression || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    const object = value as Record<string, unknown>;
    if (typeof object.x === 'string') {
      expression = true;
      return;
    }
    Object.values(object).forEach(walk);
  };
  walk(data);
  if (expression) return 'it has After Effects expressions, which the renderer does not run; export it without expressions';
  const assets = (data as { assets?: unknown }).assets;
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (!asset || typeof asset !== 'object') continue;
    const { p, id } = asset as { p?: unknown; id?: unknown };
    if (typeof p === 'string' && !p.startsWith('data:')) {
      return `its asset ${JSON.stringify(id ?? p)} is not embedded (${JSON.stringify(p)}); export the animation with its images embedded`;
    }
  }
  return undefined;
}
