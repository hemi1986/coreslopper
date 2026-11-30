import { z } from 'zod';
import { ValidationError } from './errors.js';
import { PRODKIT_SHOT_KEYS } from './motion-props.js';
import { resolveColorToken } from './palette.js';
import { AnchorSchema, type Shot, type StyleBible, type Timing } from './schema.js';
import { resolveAnchor } from './timing.js';

/**
 * The prod kit: words that live inside the picture of a video whose generated images carry no text. Shot overlays
 * (`motion.props.overlay`) draw a sign, a banner, a stamp, typed lines or an end card on top of any shot source;
 * `ink-lyrics.yaml` runs the lyrics as one in-world line over the whole video (InkLyrics). A shot picks one of two
 * looks with `motion.props.world` (`real`: neon and stencil; `skin`: ink drawings that boil on twos), and a media
 * shot can be held on twos (`onTwos`, `frameHold`).
 */

/** The overlay components of the prod kit, drawn above a shot's picture from `motion.props.overlay`. */
export const OVERLAY_COMPONENTS = [
  'NeonSign',
  'BannerText',
  'ConflictMarkers',
  'DashedNumber',
  'SpeechBubble',
  'TicketType',
  'InkStamp',
  'EndCard',
] as const;
export type OverlayComponent = (typeof OVERLAY_COMPONENTS)[number];


export const PRODKIT_WORLDS = ['real', 'skin'] as const;
export type ProdkitWorld = (typeof PRODKIT_WORLDS)[number];

/** The format ids an overlay's `formats` may name. */
export const OVERLAY_FORMATS = ['16x9', '9x16', '1x1', '4x5'] as const;

/** The lyric gags of InkLyrics, set per shot in `motion.props.lyrics.gags`. */
export const INK_GAGS = [
  'beetle-eats-word',
  'nan-glitch',
  'double-then-snap',
  'swallow-on-banner',
  'dashed-word',
  'lines-stack-up',
  'eraser-half-erase',
  'ticket-type',
  'stays-and-becomes-banner',
] as const;

/** The default frame hold of a shot held on twos. */
export const DEFAULT_FRAME_HOLD = 2;

/**
 * A moment named in overlay props: seconds into the shot (a number), the shot's `start` or `end`, or a timing anchor
 * object (`{ type: word, line: l7, index: 4, edge: end }`).
 */
export const PropAnchorSchema = z.union([z.number().finite(), z.enum(['start', 'end']), AnchorSchema], {
  error: (issue) =>
    `must be seconds into the shot, start, end, or a timing anchor such as { type: line, id: l1 }; got ${JSON.stringify(issue.input)}`,
});
export type PropAnchor = z.infer<typeof PropAnchorSchema>;

/** Song seconds of a prop anchor, or undefined when it does not resolve against the timing. */
export function resolvePropAnchor(value: unknown, timing: Timing, shot: { startSeconds: number; endSeconds: number }): number | undefined {
  if (value === 'start') return shot.startSeconds;
  if (value === 'end') return shot.endSeconds;
  if (typeof value === 'number') return Number.isFinite(value) ? shot.startSeconds + value : undefined;
  const parsed = AnchorSchema.safeParse(value);
  if (!parsed.success) return undefined;
  try {
    return resolveAnchor(parsed.data, timing);
  } catch {
    return undefined;
  }
}

const finite = (name: string) => z.number({ error: (issue) => `${name} must be a number; got ${JSON.stringify(issue.input)}` }).finite();
const positive = (name: string) => finite(name).positive({ error: `${name} must be above 0` });
const text = (name: string) => z.string({ error: `${name} must be text` }).min(1, { error: `${name} must not be empty` });
const token = z.string({ error: 'color must name a style role or palette key' }).min(1);

/** Where an element sits, as fractions of the 16:9 source frame (a box may reach past the edge). */
export const OverlayBoxSchema = z.strictObject({ x: finite('x'), y: finite('y'), w: positive('w'), h: positive('h') });
/** One key of a hand-measured track: the box `t` seconds into the shot; in between the box moves linearly. */
export const OverlayTrackBoxSchema = OverlayBoxSchema.extend({ t: finite('t').nonnegative({ error: 't must be 0 or more' }) });

const placement = {
  box: OverlayBoxSchema.optional(),
  boxes: z.array(OverlayTrackBoxSchema).min(1, { error: 'boxes must list at least one box' }).optional(),
};

function strict<S extends z.ZodRawShape>(component: string, shape: S) {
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

/** The props of each overlay component, without `formats`. Strict: an unknown key fails. */
export const OVERLAY_PROP_SCHEMAS = {
  NeonSign: strict('NeonSign', {
    lines: z.array(text('a line')).min(1, { error: 'lines must name one or two lines' }).max(2, { error: 'lines takes at most two lines' }),
    flickerOn: z.boolean().optional(),
    secondLineAt: PropAnchorSchema.optional(),
    /** The part of the first line after its dash ("–") flickers and goes dark. */
    noRefundsOut: z.strictObject({ at: PropAnchorSchema, flicker: finite('flicker').int().nonnegative().optional() }).optional(),
  }),
  BannerText: strict('BannerText', {
    text: z.string().optional(),
    from: PropAnchorSchema.optional(),
    color: token.optional(),
    sequence: z
      .array(z.strictObject({ text: text('text'), from: PropAnchorSchema.optional(), until: PropAnchorSchema.optional(), color: token.optional() }))
      .min(1)
      .optional(),
    fill: z.strictObject({ from: PropAnchorSchema.optional(), to: PropAnchorSchema.optional(), draw: z.boolean().optional() }).optional(),
    inkIn: z.strictObject({ seconds: positive('inkIn.seconds') }).optional(),
    font: z.enum(['lyric', 'mono']).optional(),
  }),
  ConflictMarkers: strict('ConflictMarkers', {
    markers: z.array(text('a marker')).min(1).optional(),
    from: PropAnchorSchema.optional(),
  }),
  DashedNumber: strict('DashedNumber', { text: text('text'), from: PropAnchorSchema.optional() }),
  SpeechBubble: strict('SpeechBubble', {
    text: text('text'),
    from: PropAnchorSchema.optional(),
    tip: z.strictObject({ x: finite('tip.x'), y: finite('tip.y') }).optional(),
  }),
  TicketType: strict('TicketType', {
    lines: z.array(text('a line id')).min(1, { error: 'lines must name at least one lyric line' }),
    previous: z.array(text('a line id')).optional(),
    header: z.string().optional(),
    size: positive('size').max(1).optional(),
    pin: z.enum(['top', 'bottom']).optional(),
    color: token.optional(),
  }),
  InkStamp: strict('InkStamp', { text: text('text'), color: token.optional(), at: PropAnchorSchema.optional(), slam: z.boolean().optional() }),
  EndCard: strict('EndCard', {
    lines: z.array(z.string()).optional(),
    disclosure: z.string().optional(),
    from: PropAnchorSchema.optional(),
    compact: z.boolean().optional(),
  }),
} as const satisfies Record<OverlayComponent, z.ZodType>;

/** One entry of `motion.props.overlay`. Its props are checked against the component's schema by `validateProdkit`. */
export const OverlaySchema = z.strictObject({
  component: z.enum(OVERLAY_COMPONENTS, {
    error: (issue) => `component must be one of ${OVERLAY_COMPONENTS.join(', ')}; got ${JSON.stringify(issue.input)}`,
  }),
  props: z.record(z.string(), z.unknown()).default({}),
});
export type Overlay = z.output<typeof OverlaySchema>;

export const LyricGagSchema = z.strictObject({
  line: text('line'),
  gag: z.enum(INK_GAGS, { error: (issue) => `gag must be one of ${INK_GAGS.join(', ')}; got ${JSON.stringify(issue.input)}` }),
  at: PropAnchorSchema.optional(),
  word: z.string().optional(),
  words: z.string().optional(),
  to: z.string().optional(),
  frames: finite('frames').int().positive().optional(),
});

/** The prod kit's shot keys in `motion.props`. */
export const ProdkitShotPropsSchema = z.object({
  overlay: z.array(OverlaySchema).optional(),
  world: z.enum(PRODKIT_WORLDS, { error: (issue) => `world must be real or skin; got ${JSON.stringify(issue.input)}` }).optional(),
  onTwos: z.boolean({ error: 'onTwos must be true or false' }).optional(),
  frameHold: finite('frameHold').int().min(2, { error: 'frameHold must be at least 2' }).max(12, { error: 'frameHold must be at most 12' }).optional(),
  lyrics: z
    .strictObject({ lines: z.array(text('a line id')).optional(), gags: z.array(LyricGagSchema).optional() })
    .optional(),
});

/** `ink-lyrics.yaml`: the running lyrics of InkLyrics. */
export const InkLyricsSchema = z.strictObject({
  version: z.literal(1),
  /** Key words and phrases in the accent red (case-insensitive). */
  keyWords: z.array(text('a key word')).default([]),
  /** Spelling fixes of the shown text, `from: to`. */
  replace: z.record(z.string().min(1), z.string()).default({}),
  /** Lyric line ids never shown. */
  hide: z.array(text('a line id')).default([]),
  /** Lift the line by a fraction of the frame height in a shot (shot id: fraction). */
  raise: z.record(z.string(), z.number().min(-0.5).max(0.8)).default({}),
  /** Move the line sideways by a fraction of the frame width in a shot, 16:9 only (negative: left). */
  shift: z.record(z.string(), z.number().min(-0.5).max(0.5)).default({}),
  /** Seconds the line shows before its first word. */
  lead: z.number().min(0).max(2).default(0.06),
  /** Seconds the line stays after its last word. */
  hold: z.number().min(0).max(5).default(0.5),
});
export type InkLyricsConfig = z.output<typeof InkLyricsSchema>;

function issueText(error: z.ZodError, prefix: string): string {
  const issue = error.issues[0]!;
  const field = issue.path.length ? `${prefix}.${issue.path.map(String).join('.')}` : prefix;
  return `${field}: ${issue.message}`;
}

function anchorsOf(value: unknown, path: string, out: { path: string; value: unknown }[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => anchorsOf(item, `${path}.${index}`, out));
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, inner] of Object.entries(value)) {
    if (['from', 'until', 'to', 'at', 'secondLineAt'].includes(key) && (typeof inner === 'object' || typeof inner === 'string')) {
      if (!(key === 'to' && typeof inner === 'string')) out.push({ path: `${path}.${key}`, value: inner });
    } else if (typeof inner === 'object') {
      anchorsOf(inner, `${path}.${key}`, out);
    }
  }
}

/**
 * The prod kit keys of a shot: valid shot keys, overlays of a known component with valid props (also in each
 * `formats` override), colours that are style roles or palette keys, anchors that resolve against the timing, and
 * line ids (TicketType lines, lyric gags) of the timing. A frame hold without `onTwos` is a warning.
 */
export function validateProdkit(
  shot: Pick<Shot, 'id' | 'motion'>,
  timing: Timing,
  style: StyleBible,
  warnings: string[],
  span: { startSeconds: number; endSeconds: number } = { startSeconds: 0, endSeconds: 0 },
): void {
  const props = shot.motion?.props ?? {};
  if (!PRODKIT_SHOT_KEYS.some((key) => key in props)) return;
  const parsed = ProdkitShotPropsSchema.safeParse(props);
  if (!parsed.success) throw new ValidationError(`Shot "${shot.id}" ${issueText(parsed.error, 'motion.props')}.`);
  const { overlay = [], frameHold, onTwos, lyrics } = parsed.data;
  if (frameHold !== undefined && onTwos !== true) {
    warnings.push(`Shot "${shot.id}" sets motion.props.frameHold without onTwos: true; the frame hold applies only to a shot held on twos.`);
  }
  const lineIds = new Set(timing.lines.map((line) => line.id));
  const knownLine = (id: string, field: string) => {
    if (!lineIds.has(id)) throw new ValidationError(`Shot "${shot.id}" ${field} names lyric line "${id}", which timing.json does not have.`);
  };
  for (const [index, gag] of (lyrics?.gags ?? []).entries()) knownLine(gag.line, `motion.props.lyrics.gags.${index}.line`);
  for (const id of lyrics?.lines ?? []) knownLine(id, 'motion.props.lyrics.lines');
  const anchors: { path: string; value: unknown }[] = [];
  anchorsOf(lyrics?.gags ?? [], 'motion.props.lyrics.gags', anchors);

  for (const [index, entry] of overlay.entries()) {
    const prefix = `motion.props.overlay.${index}.props`;
    const schema = OVERLAY_PROP_SCHEMAS[entry.component];
    const { formats, ...plain } = entry.props;
    const checked = schema.safeParse(plain);
    if (!checked.success) throw new ValidationError(`${entry.component} overlay of shot "${shot.id}" ${issueText(checked.error, prefix)}.`);
    const variants: [string, Record<string, unknown>][] = [['', plain]];
    if (formats !== undefined) {
      if (typeof formats !== 'object' || formats === null || Array.isArray(formats)) {
        throw new ValidationError(`${entry.component} overlay of shot "${shot.id}" ${prefix}.formats must map format ids to props.`);
      }
      for (const [format, override] of Object.entries(formats)) {
        if (!(OVERLAY_FORMATS as readonly string[]).includes(format)) {
          throw new ValidationError(
            `${entry.component} overlay of shot "${shot.id}" ${prefix}.formats names "${format}"; formats are ${OVERLAY_FORMATS.join(', ')}.`,
          );
        }
        const partial = schema.partial().safeParse(override);
        if (!partial.success) {
          throw new ValidationError(`${entry.component} overlay of shot "${shot.id}" ${issueText(partial.error, `${prefix}.formats.${format}`)}.`);
        }
        variants.push([`.formats.${format}`, override as Record<string, unknown>]);
      }
    }
    for (const [suffix, variant] of variants) {
      if ('box' in variant && 'boxes' in variant) {
        throw new ValidationError(`${entry.component} overlay of shot "${shot.id}" ${prefix}${suffix} sets box and boxes; set one of them.`);
      }
      const colors = [variant.color, ...(Array.isArray(variant.sequence) ? variant.sequence.map((item) => (item as { color?: unknown }).color) : [])];
      for (const color of colors) {
        if (typeof color === 'string' && resolveColorToken(style, color, '') === '') {
          throw new ValidationError(`${entry.component} overlay of shot "${shot.id}" names colour "${color}", which is no role or palette key of the style bible.`);
        }
      }
      if (entry.component === 'TicketType') {
        for (const id of [...((variant.lines as string[] | undefined) ?? []), ...((variant.previous as string[] | undefined) ?? [])]) {
          knownLine(id, `${prefix}${suffix}`);
        }
      }
      anchorsOf(variant, `${prefix}${suffix}`, anchors);
    }
  }
  for (const anchor of anchors) {
    if (resolvePropAnchor(anchor.value, timing, span) === undefined) {
      throw new ValidationError(`Shot "${shot.id}" ${anchor.path} ${JSON.stringify(anchor.value)} does not resolve against timing.json.`);
    }
  }
}

/**
 * `ink-lyrics.yaml` against the project: `hide` names lyric lines, `raise` and `shift` name shots of the storyboard.
 */
export function validateInkLyrics(config: InkLyricsConfig, timing: Timing, shotIds: readonly string[]): void {
  const lines = new Set(timing.lines.map((line) => line.id));
  for (const id of config.hide) {
    if (!lines.has(id)) throw new ValidationError(`ink-lyrics.yaml hide names lyric line "${id}", which timing.json does not have.`);
  }
  const shots = new Set(shotIds);
  for (const key of ['raise', 'shift'] as const) {
    for (const id of Object.keys(config[key])) {
      if (!shots.has(id)) throw new ValidationError(`ink-lyrics.yaml ${key} names shot "${id}", which the storyboard does not have.`);
    }
  }
}
