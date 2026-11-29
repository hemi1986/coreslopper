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

/** A number parameter of an effect, whose messages name the effect and the parameter. */
function param(effect: string, name: string, min: number, max?: number) {
  const say = (what: string) => `postfx effect ${effect}.${name}: ${what}`;
  const base = z
    .number({ error: (issue) => say(`expected a number, got ${JSON.stringify(issue.input)}`) })
    .min(min, { error: say(`must be at least ${min}`) });
  return max === undefined ? base : base.max(max, { error: say(`must be at most ${max}`) });
}

/** One effect's object form: strict, so a misspelt parameter fails with the effect's valid parameters. */
function effect<N extends string, S extends z.ZodRawShape>(name: N, shape: S) {
  const params = Object.keys(shape);
  return z.strictObject({ effect: z.literal(name), ...shape } as { effect: z.ZodLiteral<N> } & S, {
    error: (issue) =>
      issue.code === 'unrecognized_keys'
        ? `postfx effect ${name}: unknown parameter ${issue.keys.map((key) => JSON.stringify(key)).join(', ')}; valid parameters: ${params.join(', ')}`
        : undefined,
  });
}

const EffectObjectSchema = z.discriminatedUnion('effect', [
  effect('bloom', { intensity: param('bloom', 'intensity', 0).default(1), threshold: param('bloom', 'threshold', 0, 1).default(0.6) }),
  effect('chromatic-aberration', { offset: param('chromatic-aberration', 'offset', 0).default(0.002) }),
  effect('glitch', {
    strength: param('glitch', 'strength', 0, 1).default(0.5),
    on: z
      .enum(GLITCH_TRIGGERS, {
        error: (issue) => `postfx effect glitch.on: must be one of ${GLITCH_TRIGGERS.join(', ')}; got ${JSON.stringify(issue.input)}`,
      })
      .default('downbeat'),
  }),
  effect('noise', { opacity: param('noise', 'opacity', 0, 1).default(0.08) }),
  effect('vignette', { darkness: param('vignette', 'darkness', 0, 1).default(0.5) }),
  effect('scanline', { density: param('scanline', 'density', 0).default(1.25) }),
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
    // A known effect with a bad parameter: the parameter's own message already names the effect.
    const branches = (issue as { errors?: Array<Array<{ message: string }>> }).errors ?? [];
    return branches[1]?.[0]?.message;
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
  // Parameter messages name the effect and the parameter themselves; the item's index is enough here.
  return issue.path.length > 0 ? `item ${String(issue.path[0])}: ${issue.message}` : issue.message;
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

/** The highest particle rate: every 1/fps step simulates all live particles, so the rate bounds a frame's cost. */
export const VFX_MAX_RATE = 2000;

/** The motion components that render a 3D scene (software GL at concurrency 1). */
export const THREE_D_COMPONENTS = new Set(['NeonTorus', 'VfxParticles']);

interface ShotComponents {
  source?: string | undefined;
  motion?: { component?: string | undefined } | undefined;
  layers?: ReadonlyArray<{ type?: string | undefined; component?: string | undefined }> | undefined;
}

/**
 * The motion components a shot renders, as `MotionLayer` in ShotRenderer.tsx picks them: `motion.component`
 * (default TitleCard) of a `source: motion` shot, and the component (default Grid) of each `type: motion` layer of a
 * mixed shot. A component named on another source or layer type is not rendered.
 */
export function renderedMotionComponents(shot: ShotComponents): string[] {
  if (shot.source === 'motion') return [shot.motion?.component ?? 'TitleCard'];
  if (shot.source === 'mixed' && shot.layers) {
    return shot.layers.filter((layer) => layer.type === 'motion').map((layer) => layer.component ?? 'Grid');
  }
  return [];
}

/** Whether any shot renders a 3D component, as its motion component or as a motion layer. */
export function usesThreeD(shots: ReadonlyArray<ShotComponents>): boolean {
  return shots.some((shot) => renderedMotionComponents(shot).some((name) => THREE_D_COMPONENTS.has(name)));
}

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
