import { z } from 'zod';
import { ValidationError } from './errors.js';
import { motionPropsFor, renderedMotionComponents } from './motion-props.js';
import {
  KineticPropsSchema,
  LottiePropsSchema,
  LottieRenderPropsSchema,
  type KineticProps,
  type LottieProps,
} from './motion-schemas.js';
import { resolveColorToken } from './palette.js';
import type { Shot, StyleBible, Timing } from './schema.js';

/**
 * 2D motion components of the motion toolkit (ST-090): `LottieLayer` plays a Lottie animation frame-exactly, and
 * `KineticLyrics` animates the shot's lyric line word by word on the sung times with a paused GSAP timeline.
 */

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
