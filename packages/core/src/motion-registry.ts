import { z } from 'zod';
import { ValidationError, formatZodError } from './errors.js';
import {
  KineticPropsSchema,
  LottiePropsSchema,
  PropAnchorSchema,
  SHARED_PROP_KEYS,
  TerminalPropsSchema,
  VfxPropsSchema,
  overlayField,
  overlayProps,
} from './motion-schemas.js';

/**
 * The motion registry (ADR 0065): one manifest names every motion component with its props schema and flags. The
 * built-in components are `BUILTIN_MOTION`; the lists validation and the renderer read are derived from it. The
 * Remotion package pairs the same names with their React components.
 */

/** The workspace's local motion kit: its manifest and its component module, relative to the workspace root. */
export const LOCAL_MOTION_MANIFEST = 'local/motion/manifest.ts';
export const LOCAL_MOTION_COMPONENTS = 'local/motion/index.ts';
/** Half a kit: neither validation nor the bundle loads a component module without its manifest. */
export const LOCAL_MOTION_WITHOUT_MANIFEST = `${LOCAL_MOTION_COMPONENTS} needs ${LOCAL_MOTION_MANIFEST}, which does not exist.`;

/** The prod kit's running lyrics, the data file of the built-in kit; no local manifest may declare it. */
export const INK_LYRICS_FILE = 'ink-lyrics.yaml';

/** A project file a component reads; its parsed value reaches the component as `localData.<key>`. */
export interface MotionDataFile {
  file: string;
  schema: z.ZodType;
  /** Paths into the file's value that name project-relative files. */
  assets?: readonly string[];
}

export interface MotionManifestEntry {
  /** The component's props. */
  props?: z.ZodObject;
  /** It renders a 3D scene (software GL at concurrency 1). */
  threeD?: boolean;
  /** It is drawn above a shot's picture from `motion.props.overlay`. */
  overlay?: boolean;
  /** In a mixed shot, it gets the media layers below it as children: stacked as one, or each as its own. */
  wrapsMedia?: 'one' | 'each';
  /** It shows the shot's text itself, so the text overlay is left out, as a motion component or as an overlay. */
  drawsText?: boolean;
  /** Props the component always gets. */
  staticProps?: Readonly<Record<string, unknown>>;
  /** Paths into its props that name project-relative files. */
  assets?: readonly string[];
  dataFiles?: Readonly<Record<string, MotionDataFile>>;
}

export type MotionManifest = Readonly<Record<string, MotionManifestEntry>>;

/** A motion manifest, with its component names and flags kept as literal types. */
export function defineMotionManifest<const M extends MotionManifest>(manifest: M): M {
  return manifest;
}

// Duck-typed: a workspace's zod may be another instance than this one (the npx CLI).
const parses = (value: unknown) => typeof (value as { safeParse?: unknown } | null)?.safeParse === 'function';
const zodSchema = z.custom<z.ZodType>(parses, { error: 'must be a zod schema' });
const zodObject = z.custom<z.ZodObject>(
  (value) => parses(value) && typeof (value as { shape?: unknown }).shape === 'object',
  { error: 'must be a z.object schema' },
);
const paths = z.array(z.string()).optional();
const dataFileName = z.string().regex(/^[^/\\\0]+\.yaml$/, { error: 'must be the name of a .yaml file in the project folder' });
/** The shape of `MotionManifest`, strict so that a misspelt flag is not ignored. */
const manifestSchema = z.record(
  z.string(),
  z.strictObject({
    props: zodObject.optional(),
    threeD: z.boolean().optional(),
    overlay: z.boolean().optional(),
    wrapsMedia: z.enum(['one', 'each']).optional(),
    drawsText: z.boolean().optional(),
    staticProps: z.record(z.string(), z.unknown()).optional(),
    assets: paths,
    dataFiles: z.record(z.string(), z.strictObject({ file: dataFileName, schema: zodSchema, assets: paths })).optional(),
  }),
);

/** What keeps a value from being a motion manifest; a name with surrounding whitespace would read as another name. */
function manifestProblems(exported: unknown): string[] {
  // An empty one would otherwise pass as two components without flags.
  const module = (exported ?? {}) as object;
  if (Object.hasOwn(module, 'manifest') && Object.hasOwn(module, 'components')) {
    return ['it is a component module (defineMotionComponents), not a manifest'];
  }
  const parsed = manifestSchema.safeParse(exported);
  if (!parsed.success) return formatZodError(parsed.error);
  return Object.keys(parsed.data)
    .filter((name) => name !== name.trim())
    .map((name) => `${JSON.stringify(name)} has surrounding whitespace`);
}

/** The default export of local/motion/manifest.ts; anything that is no motion manifest is refused, naming the file. */
export function localMotionManifest(exported: unknown): MotionManifest {
  const problems = manifestProblems(exported);
  if (problems.length > 0) {
    throw new ValidationError(
      `${LOCAL_MOTION_MANIFEST} does not export a motion manifest by default (defineMotionManifest): ${problems.join('; ')}.`,
    );
  }
  return exported as MotionManifest;
}

const quoted = (names: readonly string[]) => names.map((name) => `"${name}"`).join(', ');

const sameDeclaration = (a: MotionDataFile, b: MotionDataFile) =>
  a.file === b.file && a.schema === b.schema && JSON.stringify(a.assets ?? []) === JSON.stringify(b.assets ?? []);

/**
 * A local data file never takes the file of a built-in one, in any case of its letters. Its key is one value of
 * `localData` for every component, so two components that declare a key declare the same file, schema and assets.
 */
function assertDataFiles(local: MotionManifest): void {
  const declared = new Map<string, { name: string; dataFile: MotionDataFile }>();
  for (const [name, entry] of Object.entries(local)) {
    for (const [key, dataFile] of Object.entries(entry.dataFiles ?? {})) {
      if (dataFile.file.toLowerCase() === INK_LYRICS_FILE) {
        throw new ValidationError(
          `Motion data file "${dataFile.file}" of ${name} is built in: ${LOCAL_MOTION_MANIFEST} must not name it.`,
        );
      }
      const first = declared.get(key);
      if (!first) {
        declared.set(key, { name, dataFile });
      } else if (!sameDeclaration(first.dataFile, dataFile)) {
        throw new ValidationError(
          `Motion data key "${key}" is declared differently by ${first.name} and ${name} in ${LOCAL_MOTION_MANIFEST}: localData.${key} is one value, so both take the same file, schema and assets.`,
        );
      }
    }
  }
}

/**
 * The registry: the built-in components, and a local manifest's beside them. A local one never replaces a built-in,
 * and none may differ from a built-in name in case only. Its data files are checked by `assertDataFiles`.
 */
export function mergeMotionRegistry(builtin: MotionManifest, local?: MotionManifest): MotionManifest {
  if (!local) return builtin;
  const taken = new Set(Object.keys(builtin).map((name) => name.toLowerCase()));
  const clashes = Object.keys(local).filter((name) => taken.has(name.toLowerCase()));
  if (clashes.length > 0) {
    throw new ValidationError(
      `Motion component ${quoted(clashes)} is built in: ${LOCAL_MOTION_MANIFEST} must not name it, because a local component never replaces a built-in one.`,
    );
  }
  assertDataFiles(local);
  return { ...builtin, ...local };
}

/** The project data files the registry's components declare, by key. */
export function motionDataFiles(registry: MotionManifest): [string, MotionDataFile][] {
  const declared = Object.values(registry).flatMap((entry) => Object.entries(entry.dataFiles ?? {}));
  return [...new Map(declared)];
}

/** Whether a name of the registry renders a 3D scene; a name it does not have (also `constructor`) does not. */
export function isThreeD(registry: MotionManifest, name: string): boolean {
  return Object.hasOwn(registry, name) && registry[name]!.threeD === true;
}

/** The names a motion shot or a motion layer may use: every component of the registry that is no overlay. */
export function motionComponentNames(registry: MotionManifest): string[] {
  return Object.keys(registry).filter((name) => !registry[name]!.overlay);
}

/** The names `motion.props.overlay` may use. */
export function overlayComponentNames(registry: MotionManifest): string[] {
  return Object.keys(registry).filter((name) => registry[name]!.overlay);
}

const { number, positive, text, color } = overlayField;

/** The built-in motion components. The order is the order of the lists in validation messages. */
export const BUILTIN_MOTION = defineMotionManifest({
  TitleCard: {},
  LyricCard: {},
  GlitchBackdrop: {},
  ParticleField: {},
  Grid: {},
  Scanlines: {},
  NeonTorus: { threeD: true },
  /** `lines` names chat lines of the episode script. */
  ChatWindow: { props: z.object({ lines: z.array(z.string()) }) },
  VfxParticles: { threeD: true, props: VfxPropsSchema },
  LottieLayer: { props: LottiePropsSchema },
  KineticLyrics: { drawsText: true, props: KineticPropsSchema },
  /** Plays a range of a terminal recording of the project (`terminal/<name>.yaml`). */
  Terminal: { props: TerminalPropsSchema },
  NeonSign: {
    overlay: true,
    props: overlayProps('NeonSign', {
      lines: z.array(text('a line')).min(1, { error: 'lines must name one or two lines' }).max(2, { error: 'lines takes at most two lines' }),
      flickerOn: z.boolean().optional(),
      secondLineAt: PropAnchorSchema.optional(),
      /** The part of the first line after its dash ("–") flickers and goes dark. */
      noRefundsOut: z.strictObject({ at: PropAnchorSchema, flicker: number('flicker').int().nonnegative().optional() }).optional(),
    }),
  },
  BannerText: {
    overlay: true,
    props: overlayProps('BannerText', {
      text: z.string().optional(),
      from: PropAnchorSchema.optional(),
      color: color.optional(),
      sequence: z
        .array(z.strictObject({ text: text('text'), from: PropAnchorSchema.optional(), until: PropAnchorSchema.optional(), color: color.optional() }))
        .min(1)
        .optional(),
      fill: z.strictObject({ from: PropAnchorSchema.optional(), to: PropAnchorSchema.optional(), draw: z.boolean().optional() }).optional(),
      inkIn: z.strictObject({ seconds: positive('inkIn.seconds') }).optional(),
      font: z.enum(['lyric', 'mono']).optional(),
    }),
  },
  ConflictMarkers: {
    overlay: true,
    props: overlayProps('ConflictMarkers', {
      markers: z.array(text('a marker')).min(1).optional(),
      from: PropAnchorSchema.optional(),
    }),
  },
  DashedNumber: { overlay: true, props: overlayProps('DashedNumber', { text: text('text'), from: PropAnchorSchema.optional() }) },
  SpeechBubble: {
    overlay: true,
    props: overlayProps('SpeechBubble', {
      text: text('text'),
      from: PropAnchorSchema.optional(),
      tip: z.strictObject({ x: number('tip.x'), y: number('tip.y') }).optional(),
    }),
  },
  TicketType: {
    overlay: true,
    props: overlayProps('TicketType', {
      lines: z.array(text('a line id')).min(1, { error: 'lines must name at least one lyric line' }),
      previous: z.array(text('a line id')).optional(),
      header: z.string().optional(),
      size: positive('size').max(1).optional(),
      pin: z.enum(['top', 'bottom']).optional(),
      color: color.optional(),
    }),
  },
  InkStamp: {
    overlay: true,
    props: overlayProps('InkStamp', { text: text('text'), color: color.optional(), at: PropAnchorSchema.optional(), slam: z.boolean().optional() }),
  },
  EndCard: {
    overlay: true,
    props: overlayProps('EndCard', {
      lines: z.array(z.string()).optional(),
      disclosure: z.string().optional(),
      from: PropAnchorSchema.optional(),
      compact: z.boolean().optional(),
    }),
  },
});

/** The names of the built-in overlay components. */
export type OverlayComponent = {
  [K in keyof typeof BUILTIN_MOTION]: (typeof BUILTIN_MOTION)[K] extends { overlay: true } ? K : never;
}[keyof typeof BUILTIN_MOTION];

const builtins: [string, MotionManifestEntry][] = Object.entries(BUILTIN_MOTION);

/** The built-in components a motion shot or a motion layer may name. */
export const MOTION_COMPONENTS = new Set(motionComponentNames(BUILTIN_MOTION));

/** The motion components that render a 3D scene. */
export const THREE_D_COMPONENTS = new Set(builtins.filter(([, entry]) => entry.threeD).map(([name]) => name));

/** The `motion.props` keys each component with props owns; the shot's own keys belong to no component. */
export const MOTION_PROP_KEYS: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  builtins.flatMap(([name, entry]) =>
    entry.overlay || !entry.props ? [] : [[name, Object.keys(entry.props.shape).filter((key) => !SHARED_PROP_KEYS.includes(key))]],
  ),
);

/** The built-in overlay components, drawn above a shot's picture from `motion.props.overlay`. */
export const OVERLAY_COMPONENTS = overlayComponentNames(BUILTIN_MOTION) as OverlayComponent[];

/** The props of each overlay component, without `formats`. One without a schema takes the placement only. */
export const OVERLAY_PROP_SCHEMAS = Object.fromEntries(
  builtins.flatMap(([name, entry]) => (entry.overlay ? [[name, entry.props ?? overlayProps(name, {})]] : [])),
) as Record<OverlayComponent, z.ZodObject>;
