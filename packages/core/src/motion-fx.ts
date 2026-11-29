import { z } from 'zod';

/**
 * 3D effects of the motion toolkit (ST-088): the postprocessing stack of a 3D layer (`postfx`) and the particle
 * component `VfxParticles`. The schema accepts an effect by its name (`bloom`) or as an object with its parameters
 * (`{ effect: bloom, intensity: 1.4 }`); `normalizePostFx` fills in the defaults.
 */

export const POSTFX_EFFECTS = ['bloom', 'chromatic-aberration', 'glitch', 'noise', 'vignette', 'scanline'] as const;
export type PostFxName = (typeof POSTFX_EFFECTS)[number];

/** What fires a glitch: the downbeats or the onsets of the effective timing, or nothing. */
export const GLITCH_TRIGGERS = ['downbeat', 'onset', 'never'] as const;

const fraction = z.number().min(0).max(1);
const nonNegative = z.number().min(0);

const EffectObjectSchema = z.discriminatedUnion('effect', [
  z.object({ effect: z.literal('bloom'), intensity: nonNegative.default(1), threshold: fraction.default(0.6) }).strict(),
  z.object({ effect: z.literal('chromatic-aberration'), offset: nonNegative.default(0.002) }).strict(),
  z
    .object({ effect: z.literal('glitch'), strength: fraction.default(0.5), on: z.enum(GLITCH_TRIGGERS).default('downbeat') })
    .strict(),
  z.object({ effect: z.literal('noise'), opacity: fraction.default(0.08) }).strict(),
  z.object({ effect: z.literal('vignette'), darkness: fraction.default(0.5) }).strict(),
  z.object({ effect: z.literal('scanline'), density: nonNegative.default(1.25) }).strict(),
]);

export type PostFxEffect = z.output<typeof EffectObjectSchema>;

function entryName(input: unknown): unknown {
  if (typeof input === 'string') return input;
  if (input && typeof input === 'object' && 'effect' in input) return (input as { effect: unknown }).effect;
  return undefined;
}

/** One effect: its name, or an object with `effect` and its parameters. */
export const PostFxEntrySchema = z.union([z.enum(POSTFX_EFFECTS), EffectObjectSchema], {
  error: (issue) => {
    const name = entryName(issue.input);
    if (typeof name !== 'string' || !(POSTFX_EFFECTS as readonly string[]).includes(name)) {
      return `unknown postfx effect ${JSON.stringify(name ?? issue.input)}; valid effects: ${POSTFX_EFFECTS.join(', ')}`;
    }
    const branches = (issue as { errors?: Array<Array<{ path?: PropertyKey[]; message: string }>> }).errors ?? [];
    const nested = branches[1]?.[0];
    if (!nested) return undefined;
    const path = nested.path?.length ? `.${nested.path.map(String).join('.')}` : '';
    return `postfx effect ${name}${path}: ${nested.message}`;
  },
});

/** An ordered list of effects; `[]` means none. */
export const PostFxListSchema = z.array(PostFxEntrySchema);
export type PostFxList = z.input<typeof PostFxListSchema>;

/** The effects of a list with every parameter filled in, in their order. */
export function normalizePostFx(list: PostFxList): PostFxEffect[] {
  return list.map((entry) => EffectObjectSchema.parse(typeof entry === 'string' ? { effect: entry } : entry));
}

/** The first problem of a `postfx` value, as a sentence, or undefined when it is a valid list. */
export function postFxProblem(value: unknown): string | undefined {
  const parsed = PostFxListSchema.safeParse(value);
  if (parsed.success) return undefined;
  const issue = parsed.error.issues[0]!;
  return issue.path.length > 0 ? `item ${issue.path.map(String).join('.')}: ${issue.message}` : issue.message;
}

/**
 * The effects a 3D layer of the shot renders with: the shot's `motion.props.postfx` (also `[]` for none) wins over
 * `style.yaml`'s `motion.postfx`. Validation has checked the shot's list; an invalid one renders no effects.
 */
export function shotPostFx(
  shot: { motion?: { props?: Record<string, unknown> } | undefined },
  style: { motion?: { postfx?: PostFxList | undefined } | undefined },
): PostFxEffect[] {
  const own = shot.motion?.props?.postfx;
  if (own !== undefined) {
    const parsed = PostFxListSchema.safeParse(own);
    return parsed.success ? normalizePostFx(parsed.data) : [];
  }
  return normalizePostFx(style.motion?.postfx ?? []);
}

export const VFX_PRESETS = ['sparks', 'embers', 'smoke', 'dust', 'confetti', 'snow'] as const;
export type VfxPreset = (typeof VFX_PRESETS)[number];
export const VFX_REACTIONS = ['energy', 'beat', 'none'] as const;
export type VfxReaction = (typeof VFX_REACTIONS)[number];

/** The longest VfxParticles shot: a frame is simulated from the shot's first frame, so a late frame costs more. */
export const VFX_MAX_SECONDS = 30;

/** The motion components that render a 3D scene (software GL at concurrency 1). */
export const THREE_D_COMPONENTS = new Set(['NeonTorus', 'VfxParticles']);

/** Whether any shot renders a 3D component, as its motion component or as a layer. */
export function usesThreeD(
  shots: ReadonlyArray<{ motion?: { component?: string | undefined } | undefined; layers?: ReadonlyArray<{ component?: string | undefined }> | undefined }>,
): boolean {
  return shots.some(
    (shot) =>
      THREE_D_COMPONENTS.has(shot.motion?.component ?? '') ||
      (shot.layers ?? []).some((layer) => THREE_D_COMPONENTS.has(layer.component ?? '')),
  );
}

/** The `motion.props` of a VfxParticles shot. */
export const VfxPropsSchema = z.object({
  preset: z.enum(VFX_PRESETS, { error: (issue) => `preset must be one of ${VFX_PRESETS.join(', ')}; got ${JSON.stringify(issue.input)}` }),
  rate: z.number().positive().optional(),
  react: z
    .enum(VFX_REACTIONS, { error: (issue) => `react must be one of ${VFX_REACTIONS.join(', ')}; got ${JSON.stringify(issue.input)}` })
    .default('energy'),
  colors: z.array(z.string().min(1)).min(1).default(['accent', 'primary']),
});
export type VfxProps = z.output<typeof VfxPropsSchema>;
