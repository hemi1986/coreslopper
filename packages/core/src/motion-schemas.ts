import { z } from 'zod';
import { AnchorSchema } from './anchor-schema.js';

/**
 * The prop vocabulary of the built-in motion components: the schemas of `motion.props` for VfxParticles, LottieLayer
 * and KineticLyrics, and the anchors and boxes of the prod kit's overlays. The manifest (`motion-registry.ts`) names
 * these schemas, so this module imports no module that reads the manifest.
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

/**
 * The `motion.props` keys every motion component accepts besides its own: the shot's sound cues and the 3D effects
 * list. They belong to the shot, not to a component.
 */
export const SHARED_PROP_KEYS: readonly string[] = ['chimes', 'postfx'];

function strictProps<S extends z.ZodRawShape>(shape: S) {
  const keys = [...Object.keys(shape), ...SHARED_PROP_KEYS];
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

/** The project path of a terminal recording: `terminal/<name>.yaml`. */
export const TERMINAL_RECORDING_PATH = /^terminal\/[^/\\\0]+\.yaml$/;

/** How a Terminal shot shows its recording; the first is the default. */
export const TERMINAL_LAYOUTS = ['full', 'camera', 'inset'] as const;

const entryNumber = z
  .number({ error: (issue) => `entries must be [first, last], two entry numbers; got ${JSON.stringify(issue.input)}` })
  .int({ error: 'entries are whole entry numbers' })
  .min(1, { error: 'entries are counted from 1' });

/** `motion.props` of a Terminal shot. Strict: an unknown key fails. */
export const TerminalPropsSchema = strictProps({
  recording: z
    .string({ error: 'recording must name the terminal recording, terminal/<name>.yaml' })
    .regex(TERMINAL_RECORDING_PATH, { error: (issue) => `recording must be a file terminal/<name>.yaml; got ${JSON.stringify(issue.input)}` }),
  /** `[first, last]`, 1-based and inclusive; the entries before `first` are the scrollback. */
  entries: z
    .tuple([entryNumber, entryNumber], { error: (issue) => `entries must be [first, last], two entry numbers; got ${JSON.stringify(issue.input)}` })
    .refine(([first, last]) => first <= last, { error: (issue) => `entries must not start after their end; got ${JSON.stringify(issue.input)}` }),
  layout: z
    .enum(TERMINAL_LAYOUTS, { error: (issue) => `layout must be one of ${TERMINAL_LAYOUTS.join(', ')}; got ${JSON.stringify(issue.input)}` })
    .default('full'),
  /** The typing speed of commands, characters a second. */
  cps: positive('cps').default(18),
  /** The longest recorded gap the playback keeps, in seconds. */
  maxPause: positive('maxPause').default(1.5),
});
export type TerminalProps = z.infer<typeof TerminalPropsSchema>;

/** `motion.props` of a LottieLayer. Strict: an unknown key fails. */
export const LottiePropsSchema = strictProps({
  src: z
    .string({ error: 'src must name the Lottie file, assets/lottie/<name>.json' })
    .regex(LOTTIE_SRC, { error: (issue) => `src must be a file assets/lottie/<name>.json; got ${JSON.stringify(issue.input)}` }),
  loop: z.boolean({ error: (issue) => `loop must be true or false; got ${JSON.stringify(issue.input)}` }).default(true),
  playbackRate: positive('playbackRate').max(100, { error: 'playbackRate must be at most 100' }).default(1),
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
export const LottieRenderPropsSchema = LottiePropsSchema.extend({ src: z.string().min(1) });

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

export const VFX_PRESETS = ['sparks', 'embers', 'smoke', 'dust', 'confetti', 'snow'] as const;
export type VfxPreset = (typeof VFX_PRESETS)[number];
export const VFX_REACTIONS = ['energy', 'beat', 'none'] as const;
export type VfxReaction = (typeof VFX_REACTIONS)[number];

/** The highest particle rate: every 1/fps step simulates all live particles, so the rate bounds a frame's cost. */
export const VFX_MAX_RATE = 2000;

export const VFX_PROP_KEYS = ['preset', 'rate', 'react', 'colors', 'postfx', 'chimes'] as const;

/**
 * The `motion.props` of a VfxParticles shot. Strict: an unknown key fails. `postfx` and `chimes` (sound cues, any
 * shot) are checked elsewhere.
 */
export const VfxPropsSchema = z.strictObject(
  {
    preset: z.enum(VFX_PRESETS, { error: (issue) => `preset must be one of ${VFX_PRESETS.join(', ')}; got ${JSON.stringify(issue.input)}` }),
    rate: z
      .number({ error: (issue) => `rate must be a number of particles per second; got ${JSON.stringify(issue.input)}` })
      .positive({ error: 'rate must be above 0' })
      .max(VFX_MAX_RATE, { error: `rate is too high; the limit is ${VFX_MAX_RATE}/s` })
      .optional(),
    react: z
      .enum(VFX_REACTIONS, { error: (issue) => `react must be one of ${VFX_REACTIONS.join(', ')}; got ${JSON.stringify(issue.input)}` })
      .default('energy'),
    colors: z.array(z.string().min(1)).min(1).default(['accent', 'primary']),
    postfx: z.unknown().optional(),
    chimes: z.unknown().optional(),
  },
  {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}; valid keys: ${VFX_PROP_KEYS.join(', ')}`
        : undefined,
  },
);
export type VfxProps = z.output<typeof VfxPropsSchema>;

/**
 * A moment named in overlay props: seconds into the shot (a number), the shot's `start` or `end`, or a timing anchor
 * object (`{ type: word, line: l7, index: 4, edge: end }`).
 */
export const PropAnchorSchema = z.union([z.number().finite(), z.enum(['start', 'end']), AnchorSchema], {
  error: (issue) =>
    `must be seconds into the shot, start, end, or a timing anchor such as { type: line, id: l1 }; got ${JSON.stringify(issue.input)}`,
});
export type PropAnchor = z.infer<typeof PropAnchorSchema>;

const finite = (name: string) => z.number({ error: (issue) => `${name} must be a number; got ${JSON.stringify(issue.input)}` }).finite();
const positiveNumber = (name: string) => finite(name).positive({ error: `${name} must be above 0` });

/** Where an element sits, as fractions of the 16:9 source frame (a box may reach past the edge). */
export const OverlayBoxSchema = z.strictObject({ x: finite('x'), y: finite('y'), w: positiveNumber('w'), h: positiveNumber('h') });
/** One key of a hand-measured track: the box `t` seconds into the shot; in between the box moves linearly. */
export const OverlayTrackBoxSchema = OverlayBoxSchema.extend({ t: finite('t').nonnegative({ error: 't must be 0 or more' }) });

/** The field builders of the overlay schemas in the manifest: their messages name the field. */
export const overlayField = {
  number: finite,
  positive: positiveNumber,
  text: (name: string) => z.string({ error: `${name} must be text` }).min(1, { error: `${name} must not be empty` }),
  color: z.string({ error: 'color must name a style role or palette key' }).min(1),
};

const placement = {
  box: OverlayBoxSchema.optional(),
  boxes: z.array(OverlayTrackBoxSchema).min(1, { error: 'boxes must list at least one box' }).optional(),
};

/**
 * The props schema of an overlay component, without `formats`: its own keys plus the placement (`box`, `boxes`).
 * Strict: an unknown key fails.
 */
export function overlayProps<S extends z.ZodRawShape>(component: string, shape: S) {
  const keys = [...Object.keys(placement), ...Object.keys(shape), 'formats'];
  return z.strictObject(
    { ...placement, ...shape },
    {
      error: (issue) =>
        issue.code === 'unrecognized_keys'
          ? `unknown key ${issue.keys.map((key) => JSON.stringify(key)).join(', ')} for ${component}; valid keys: ${keys.join(', ')}`
          : undefined,
    },
  );
}
