import { existsSync } from 'node:fs';
import { copyFile, readFile, readdir, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  ConfigError,
  Fl2vaPromptSchema,
  FlexPromptSchema,
  REF2VA_LIMITS,
  ValidationError,
  assertAffordable,
  checkFl2vaPrompt,
  checkFlexPrompt,
  checkSpokenText,
  effectiveBatchCap,
  ensureDir,
  estimateCost,
  formatUsd,
  loadModelsConfig,
  loadProject,
  loadSeries,
  pikaEndMark,
  pikaFrames,
  providerForRole,
  recordSpend,
  remainingBudget,
  renderFl2vaPrompt,
  renderFlexPrompt,
  repoRoot,
  resolveModelRole,
  defaultRolePick,
  resolveRolePick,
  rolePick,
  saveState,
  withFl2vaAlignment,
  writeJsonAtomic,
  type BudgetCommitment,
  type LoadedProject,
  type LoadedSeries,
  type LipSyncProviderKind,
  type ModelChoice,
  type ModelPricing,
  type ProjectConfig,
  type RolePick,
  type RolePickOptions,
  type ResolvedRolePick,
  type Storyboard,
  type ProviderKind,
} from '@coreslopper/core';
import {
  GenerationRunner,
  clipDurationSeconds,
  createProvider,
  pikaVariantOf,
  type GenerationRequest,
  type GenerationResult,
  type Operation,
  type Provider,
} from '@coreslopper/providers';
import {
  halfSize,
  imageSize,
  replaceCharacterNames,
  seedvr2Scale,
  takeClipOptions,
  wanSize,
  type ClipOptions,
} from './clip-options.js';
import { muxOriginalAudio, probeDuration } from './media.js';
import { committedEpisodeBudgets } from './series.js';
import { markVastRunning } from './gpu-server.js';

/** A storyboard shot id, as `ShotSchema` writes it. */
export const SHOT_ID = /^shot-[0-9]{3}$/;

export const BatchItemSchema = z
  .object({
    operation: z.enum([
      'generateImage',
      'editImage',
      'textToVideo',
      'imageToVideo',
      'firstLastFrameToVideo',
      'referenceToVideo',
      'lipSync',
      'generateAudio',
    ]),
    role: z.string().min(1),
    /** Name of the item in logs and in the generation queue, e.g. `keyframe:shot-008`. */
    id: z.string().min(1).optional(),
    /**
     * The storyboard shot the item belongs to; its `model_choice` overrides the project's (ADR 0060). A queue item
     * gets the shot of its review target.
     */
    shot: z.string().regex(SHOT_ID, 'shot must be a shot id like shot-004').optional(),
    /**
     * Where the result is filed, relative to the project (or series canon), e.g.
     * `assets/keyframes/shot-008.png`. `generate` copies the generated file there
     * (the SeedVR2 result for a final clip); the original stays under `assets/<role>/`.
     */
    out: z.string().min(1).optional(),
    /**
     * The prompt text. A referenceToVideo item (or a lipSync item on the Pika
     * lip-sync workflow) can give `flex` instead, a Pika FL2VA item `fl2va`.
     */
    prompt: z.string().min(1).optional(),
    /** referenceToVideo and Pika lipSync: a structured Flex prompt, rendered into `prompt` (see core/flex.ts). */
    flex: FlexPromptSchema.optional(),
    /**
     * imageToVideo / firstLastFrameToVideo on the pika-h3-flf2va workflow: a
     * structured FL2VA prompt, rendered with its alignment line (see core/fl2va.ts).
     */
    fl2va: Fl2vaPromptSchema.optional(),
    /** Negative prompt; reaches the provider (ComfyUI `cs_negative`, fal/Higgsfield/Topview `negative_prompt`). */
    negativePrompt: z.string().min(1).optional(),
    references: z.array(z.string()).default([]),
    /**
     * Vocals for lipSync: the vocal stem (`audio/stems/vocals.wav`) with
     * `audioStartSeconds`, or a cut segment (see `audio-segment`). For a voice-clone
     * generateAudio, the reference voice. Relative to the project.
     */
    audio: z.string().optional(),
    /** Local lip-sync: where the line starts in `audio`; needs `durationSeconds`. */
    audioStartSeconds: z.number().min(0).optional(),
    seed: z.number().int().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    durationSeconds: z.number().positive().optional(),
    params: z.record(z.string(), z.unknown()).default({}),
  })
  .refine((item) => item.operation !== 'lipSync' || (item.audio && item.references.length > 0), {
    message: 'lipSync needs "audio" (a vocal segment) and a face image as the first reference.',
  })
  .refine((item) => item.audioStartSeconds === undefined || item.operation === 'lipSync', {
    message: 'audioStartSeconds is only for lipSync.',
  })
  .refine((item) => item.audioStartSeconds === undefined || item.durationSeconds !== undefined, {
    message: 'audioStartSeconds needs durationSeconds: the length of the vocal line plus about 0.3 s of the pause after it.',
  })
  .refine((item) => item.operation !== 'generateAudio' || item.references.length === 0, {
    message: 'generateAudio takes no references.',
  })
  .refine((item) => item.operation !== 'textToVideo' || item.references.length === 0, {
    message: 'textToVideo takes no references; use imageToVideo for a start frame.',
  })
  .refine((item) => item.operation !== 'imageToVideo' || item.references.length >= 1, {
    message: 'imageToVideo needs a start frame as the first reference.',
  })
  .refine((item) => item.operation !== 'firstLastFrameToVideo' || item.references.length === 2, {
    message: 'firstLastFrameToVideo needs exactly two references: the start frame, then the end frame.',
  })
  .refine((item) => item.operation !== 'lipSync' || item.references.length <= REF2VA_LIMITS.images, {
    message: `lipSync takes a start frame and an optional end frame (Pika lip-sync: up to ${REF2VA_LIMITS.images} references).`,
  })
  .refine((item) => [item.prompt, item.flex, item.fl2va].filter((value) => value !== undefined).length === 1, {
    message: 'Give exactly one of "prompt", "flex", or "fl2va".',
  })
  .refine(
    (item) => item.fl2va === undefined || item.operation === 'imageToVideo' || item.operation === 'firstLastFrameToVideo',
    { message: '"fl2va" prompts are only for imageToVideo and firstLastFrameToVideo on pika-h3-flf2va.' },
  )
  .refine((item) => item.fl2va === undefined || item.durationSeconds !== undefined, {
    message: '"fl2va" needs durationSeconds: the alignment line names the second mark of the last frame.',
  })
  .refine((item) => item.flex === undefined || item.operation === 'referenceToVideo' || item.operation === 'lipSync', {
    message: '"flex" prompts are only for referenceToVideo and Pika lipSync.',
  })
  .refine(
    (item) =>
      item.operation !== 'referenceToVideo' ||
      (item.references.length >= 1 && item.references.length <= REF2VA_LIMITS.images),
    { message: `referenceToVideo needs 1 to ${REF2VA_LIMITS.images} reference images (<Picture 1> first).` },
  )
  .refine((item) => item.operation !== 'referenceToVideo' || item.audio === undefined, {
    message: 'referenceToVideo takes no audio reference: it breaks identity. Describe the sound in overall_soundscape.',
  })
  .transform((item) => ({
    ...item,
    prompt:
      item.prompt ??
      (item.flex
        ? renderFlexPrompt(item.flex)
        : renderFl2vaPrompt(item.fl2va!, {
            seconds: item.durationSeconds!,
            lastFrame: item.operation === 'firstLastFrameToVideo',
          })),
  }));

/** Lip-sync must be driven by isolated vocals, never by the full mix. */
function checkVocalSource(audio: string, projectRoot: string): void {
  const audioDir = resolve(projectRoot, 'audio');
  if (dirname(audio) === audioDir && /^song\./i.test(basename(audio))) {
    throw new ValidationError(
      `Lip-sync audio ${basename(audio)} is the full mix. Use the isolated vocal stem at audio/stems/vocals.wav: ` +
        'export it from the song session and register it with `npm run cli -- import-song <project>`, or let ' +
        '`audio-analysis` separate it with Demucs (it writes audio/stems/vocals.wav). Then set "audio" to ' +
        'audio/stems/vocals.wav with audioStartSeconds, or cut a segment from it with `audio-segment`.',
    );
  }
}

/** Lip-sync providers that are told the length of the driving audio as durationSeconds. */
const LENGTH_FROM_AUDIO = new Set<ProviderKind>(['comfyui', 'vast', 'higgsfield', 'topview']);

/** Providers that cost nothing per generation: the local ComfyUI, the rented GPU (its rental carries the cost), the mock. */
const FREE_PER_GENERATION = new Set<ProviderKind>(['comfyui', 'vast', 'mock']);

/** Why a vast item cannot take a structured prompt (feature vast-gpu, ADR 0059). */
export const VAST_PLAIN_PROMPT = 'vast takes a plain-text prompt';

const VIDEO_OPERATIONS = new Set(['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo', 'lipSync']);

/** First and last frame of a Pika FL2VA clip may differ in aspect by at most this share (rounding to even sizes). */
const FL2VA_ASPECT_TOLERANCE = 0.01;

/** Aspects the Pika H3 graphs render; the project's master format picks one. */
const REF2VA_ASPECTS = [
  { label: '16:9', ratio: 16 / 9 },
  { label: '9:16', ratio: 9 / 16 },
] as const;

/** The Pika aspect that matches a size, if any (2 % tolerance for rounding). */
function ref2vaAspect(width: number, height: number): (typeof REF2VA_ASPECTS)[number] | undefined {
  return REF2VA_ASPECTS.find((aspect) => Math.abs(width / height - aspect.ratio) / aspect.ratio <= 0.02);
}

export const BatchSchema = z.array(BatchItemSchema).min(1);

export interface GenerateOptions {
  projectDir: string;
  /** Run the batch for this series canon instead of a project. */
  seriesDir?: string;
  batchPath: string;
  dryRun?: boolean;
  /** Override the project provider for this batch (lip-sync keeps its own provider). */
  provider?: ProviderKind;
  /** Override `providers.lipsync` for the lipSync items of this batch. */
  lipsyncProvider?: LipSyncProviderKind;
}

export interface ResolvedItem {
  item: z.infer<typeof BatchItemSchema>;
  provider: ProviderKind;
  model: string;
  params: Record<string, unknown>;
  pricing: ModelPricing;
  cost: number;
  references: string[];
  audio?: string;
  audioStartSeconds?: number;
  durationSeconds?: number;
  /** The prompt sent to the provider; Wan gets character descriptions instead of names. */
  prompt?: string;
  /** Local clip options (video_model, quality, SeedVR2) and what they resolved to, for the log. */
  clip?: ClipOptions;
  /** SeedVR2 pass after a final local clip. */
  restore?: { mode: 'restore' | 'upscale'; scale: number; colorCorrection: string; model: string; params: Record<string, unknown> };
  /** Log lines: backend, quality, size, SeedVR2 mode. */
  notes?: string[];
}

/** The configuration a batch needs: providers, model choice and overrides, master size, and the batch cap. */
export type BatchConfig = Pick<ProjectConfig, 'providers' | 'models' | 'formats' | 'batch_cap_usd'> &
  Partial<Pick<ProjectConfig, 'kind' | 'model_choice'>>;

/**
 * Where a batch runs: a project, or a series canon. It owns the budget the
 * batch is checked against, the asset folder and manifest, and how spend is saved.
 */
export interface BatchTarget {
  label: string;
  config: BatchConfig;
  state: { budget: { totalUsd: number; spentUsd: number; reservedUsd: number }; updatedAt: string };
  paths: { root: string; assets: string; manifest: string; series?: string };
  /** Characters whose names Wan prompts replace with their descriptions. */
  characters?: { id: string; name: string; description: string }[];
  /** Money the same budget has already promised elsewhere; a series' canon carries its episode budgets. */
  commitment?: BudgetCommitment;
  /**
   * Every storyboard shot by id with its `model_choice` override (`{}` without one), from storyboard.yaml (ADR 0060).
   * Absent without a storyboard; present, an item's `shot` must be one of them.
   */
  shots?: Record<string, ModelChoice>;
  saveState(): Promise<void>;
}

/** Every shot's `model_choice` by shot id, `{}` for a shot without one. */
export function shotModelChoices(storyboard: Storyboard | undefined): Record<string, ModelChoice> {
  const choices: Record<string, ModelChoice> = {};
  for (const shot of storyboard?.shots ?? []) choices[shot.id] = shot.model_choice ?? {};
  return choices;
}

export function projectTarget(project: LoadedProject): BatchTarget {
  return {
    label: 'project',
    config: project.config,
    state: project.state,
    paths: project.paths,
    characters: project.characters?.characters ?? [],
    ...(project.storyboard ? { shots: shotModelChoices(project.storyboard) } : {}),
    saveState: () => saveState(project.paths.state, project.state),
  };
}

/** A series canon as a batch target; canon generations need a series budget and see the committed episode budgets. */
export function seriesTarget(loaded: LoadedSeries, committedEpisodeBudgetsUsd: number): BatchTarget {
  const { series, state, paths } = loaded;
  if (series.budget_usd === undefined) {
    throw new ConfigError(`series.yaml of "${series.slug}" has no budget_usd; canon generations need a series budget.`);
  }
  if (Math.abs(state.budget.totalUsd - series.budget_usd) > 1e-9) {
    throw new ValidationError(
      `${paths.state} budget (${state.budget.totalUsd}) does not match series.yaml budget_usd (${series.budget_usd}).`,
    );
  }
  return {
    label: 'series',
    config: {
      providers: series.providers,
      models: {},
      formats: series.formats,
      batch_cap_usd: series.batch_cap_usd,
      ...(series.model_choice ? { model_choice: series.model_choice } : {}),
    },
    state,
    paths,
    commitment: { usd: committedEpisodeBudgetsUsd, scope: 'series', label: 'episode budgets' },
    saveState: () => writeJsonAtomic(paths.state, state),
  };
}

function roleOverride(config: BatchConfig, role: string): Record<string, unknown> {
  const value = config.models[role];
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** A model role as a batch item would run it: the provider, the resolved entry, and the price of one unit. */
export interface RoleQuote {
  provider: ProviderKind;
  role: string;
  resolved: ResolvedRolePick;
  pricing: ModelPricing;
  /** The planned cost of `units`; local and mock generations cost nothing. */
  cost(units: number): number;
}

export interface RoleQuoteOptions {
  models: Awaited<ReturnType<typeof loadModelsConfig>>;
  /** The project or series whose provider and `models.<role>` override apply. */
  config?: BatchConfig;
  /** A batch's provider override; without one the model choice, the config, or the role picks the provider. */
  provider?: ProviderKind;
  /** An explicit `models.<role>` override; default `config.models[role]`. */
  override?: Record<string, unknown>;
  /**
   * The model choice's pick for the role; default the config's `model_choice` unless `provider` is given. A pick
   * takes model, params, and price from its catalog entry (ADR 0060); `override` does not apply to it.
   */
  pick?: RolePick;
  /** How a keyframe pick treats the item's reference images (`resolveRolePick`). */
  pickOptions?: RolePickOptions;
}

/**
 * The one price rule for a model role: role lookup, provider choice, the
 * project's override, the role's price at that provider, and the zero price of
 * local and mock generations. `runBatch` and `estimate` both quote through it.
 */
export function quoteRole(roleName: string, options: RoleQuoteOptions): RoleQuote {
  const role = options.models.roles[roleName];
  if (!role) throw new ValidationError(`Unknown model role "${roleName}". Add it to config/models.yaml.`);
  const chosen = options.pick ?? (options.provider ? undefined : rolePick(roleName, options.config?.model_choice));
  const provider: ProviderKind =
    (chosen?.pick.provider as ProviderKind | undefined) ??
    options.provider ??
    (options.config ? providerForRole(options.config, roleName) : (role.provider as ProviderKind));
  const override = options.override ?? (options.config ? roleOverride(options.config, roleName) : {});
  // Without a choice, the purpose's default at the provider (ADR 0061) – unless a batch names the provider or the
  // project overrides the role by hand.
  const pick =
    chosen ?? (options.provider || Object.keys(override).length > 0 ? undefined : defaultRolePick(options.models, roleName, provider));
  const resolved: ResolvedRolePick = pick
    ? resolveRolePick(options.models, pick, options.pickOptions)
    : resolveModelRole(role, provider, override, roleName);
  const local = FREE_PER_GENERATION.has(provider);
  const pricing = local ? ({ unit: 'request', usd: 0 } satisfies ModelPricing) : resolved.pricing;
  if (!pricing) {
    throw new ConfigError(
      `Role "${roleName}" has no pricing entry for provider "${provider}". ` +
        'Add pricing to config/models.yaml or override models.<role>.pricing in project.yaml.',
    );
  }
  return {
    provider,
    role: roleName,
    resolved,
    pricing,
    cost: (units: number) => (local ? 0 : estimateCost(units, pricing)),
  };
}

/** Moved to core with the episode rules; re-exported for existing callers. */
export { checkSpokenText };

/**
 * The model choice's pick for an item (ADR 0060): none when the batch overrides its provider (`--provider`, the
 * lip-sync provider for lip-sync), else the item's shot's `model_choice`, else the project's.
 */
export function itemPick(
  config: Pick<BatchConfig, 'model_choice'>,
  item: Pick<z.infer<typeof BatchItemSchema>, 'operation' | 'role' | 'shot'>,
  shots: Record<string, ModelChoice> = {},
  providerOverride?: ProviderKind,
  lipsyncOverride?: LipSyncProviderKind,
): RolePick | undefined {
  if ((item.operation === 'lipSync' ? lipsyncOverride : providerOverride) !== undefined) return undefined;
  return rolePick(pickRole(item), config.model_choice, item.shot ? { id: item.shot, choice: shots[item.shot] } : undefined);
}

/**
 * The role an item is picked as: an `image.edit` of a storyboard shot is that shot's keyframe with references, so the
 * keyframe purpose decides it (ADR 0061); every other item by its own role.
 */
export function pickRole(item: Pick<z.infer<typeof BatchItemSchema>, 'operation' | 'role' | 'shot'>): string {
  return item.role === 'image.edit' && item.operation === 'editImage' && item.shot ? 'image.keyframe' : item.role;
}

/**
 * The provider an item generates on: the override (`--provider`, the lip-sync provider for lip-sync), else the
 * model choice's pick (the shot's, then the project's), else the role's provider from the project.
 */
export function itemProvider(
  config: Pick<BatchConfig, 'providers' | 'model_choice'>,
  item: Pick<z.infer<typeof BatchItemSchema>, 'operation' | 'role' | 'shot'>,
  providerOverride?: ProviderKind,
  lipsyncOverride?: LipSyncProviderKind,
  shots: Record<string, ModelChoice> = {},
): ProviderKind {
  const picked = itemPick(config, item, shots, providerOverride, lipsyncOverride)?.pick.provider as ProviderKind | undefined;
  const chosen =
    item.operation === 'lipSync'
      ? (lipsyncOverride ?? picked ?? providerForRole(config, item.role))
      : (providerOverride ?? picked ?? providerForRole(config, item.role));
  // Reference-to-video runs on the local Pika H3 Flex workflow or on the rented GPU's plain MiniMax H3; the mock
  // keeps CI offline.
  return item.operation === 'referenceToVideo' && chosen !== 'mock' && chosen !== 'vast' ? 'comfyui' : chosen;
}

function resolveItem(
  item: z.infer<typeof BatchItemSchema>,
  config: BatchConfig,
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  projectRoot: string,
  providerOverride?: ProviderKind,
  characters: { id: string; name: string; description: string }[] = [],
  lipsyncOverride?: LipSyncProviderKind,
  shots: Record<string, ModelChoice> = {},
): ResolvedItem {
  const provider = itemProvider(config, item, providerOverride, lipsyncOverride, shots);
  const overridden = (item.operation === 'lipSync' ? lipsyncOverride : providerOverride) !== undefined;
  const role = pickRole(item);
  const pick =
    itemPick(config, item, shots, providerOverride, lipsyncOverride) ??
    // The purpose's default at the provider (ADR 0061), unless the batch names the provider or the project
    // overrides the role by hand; a reference-to-video item runs on its own graph, whatever its role.
    (overridden || Object.keys(roleOverride(config, item.role)).length > 0 || item.operation === 'referenceToVideo'
      ? undefined
      : defaultRolePick(models, role, provider));
  const vast = provider === 'vast';
  if (vast && (item.flex || item.fl2va)) {
    throw new ValidationError(
      `${VAST_PLAIN_PROMPT}: ${item.id ?? item.role} gives "${item.flex ? 'flex' : 'fl2va'}", which is for the Pika workflows. ` +
        'Write the prompt as plain text in the template form (ai-clips skill, vast.md).',
    );
  }
  if (vast && !VIDEO_OPERATIONS.has(item.operation)) {
    throw new ConfigError(`The vast GPU runs clips and lip-sync only; ${item.operation} of role "${item.role}" resolved to vast.`);
  }
  if (item.operation === 'generateAudio' && provider !== 'comfyui' && provider !== 'mock') {
    throw new ConfigError(`Only the ComfyUI backend generates audio, but role "${item.role}" resolved to ${provider}.`);
  }
  if (item.operation === 'generateAudio' && item.role.startsWith('audio.voice')) checkSpokenText(item.prompt);
  if (provider === 'comfyui' && VIDEO_OPERATIONS.has(item.operation) && item.negativePrompt) {
    throw new ValidationError(
      'The local LTX workflows run a distilled model at CFG 1, where a negative prompt has no effect. ' +
        'Drop negativePrompt and say what should happen instead, e.g. "her mouth stays closed", "static camera".',
    );
  }
  if (item.audioStartSeconds !== undefined && provider !== 'comfyui' && provider !== 'vast' && provider !== 'mock') {
    throw new ValidationError(
      `audioStartSeconds needs the local lip-sync workflow; ${provider} takes a cut segment. ` +
        'Cut the line with `audio-segment` and drop audioStartSeconds.',
    );
  }
  const quote = quoteRole(item.role, {
    models,
    provider,
    override: roleOverride(config, item.role),
    ...(pick ? { pick } : {}),
    ...(pick?.purpose === 'keyframe'
      ? { pickOptions: { references: item.operation === 'editImage', editOverride: roleOverride(config, 'image.edit') } }
      : {}),
  });
  const { resolved, pricing } = quote;
  const { workflow, ...merged } = { ...resolved.params, ...item.params };
  const { options: clip, rest } = takeClipOptions(merged);
  let params = rest;
  if (provider === 'comfyui' && clip.videoModel === 'wan') {
    if (item.operation === 'lipSync') {
      throw new ValidationError(
        'Lip-sync shots run on Pika H3 or LTX: Wan 2.2 makes no sound and cannot follow a vocal. Remove video_model: "wan".',
      );
    }
    if (VIDEO_OPERATIONS.has(item.operation) && item.operation !== 'imageToVideo') {
      throw new ValidationError(
        `Wan 2.2 is image-to-video only; ${item.operation} needs LTX. Remove video_model: "wan" or give one start frame.`,
      );
    }
  }
  // `workflow` picks another local workflow for this item (e.g. a slower quality
  // variant). It only applies on ComfyUI; cloud providers keep the role's model.
  if (workflow !== undefined && (typeof workflow !== 'string' || workflow.trim() === '')) {
    throw new ValidationError('params.workflow must be the name of a workflow in comfyui/workflows/.');
  }
  if (provider === 'comfyui' && typeof workflow === 'string') resolved.model = workflow;
  // referenceToVideo exists only as Pika Ref2VA, also when the workflow file is not installed yet;
  // the Pika lip-sync workflow is a Ref2VA graph with an anchored vocal. A catalog model names its graph itself,
  // unless params.workflow swapped the model.
  const pika =
    provider === 'comfyui' && VIDEO_OPERATIONS.has(item.operation)
      ? ((typeof workflow === 'string' ? undefined : resolved.pika) ??
        pikaVariantOf(resolved.model) ??
        (item.operation === 'referenceToVideo' || /^pika-h3-ref2va/.test(resolved.model) ? 'ref2va' : undefined))
      : undefined;
  const pikaLipSync = pika === 'ref2va' && item.operation === 'lipSync';
  if (item.operation === 'lipSync' && !pikaLipSync) {
    if (item.flex) {
      throw new ValidationError(
        `"flex" lip-sync prompts need the Pika lip-sync workflow; this item runs ${provider}/${resolved.model}. ` +
          'Use providers.lipsync: comfyui (pika-h3-ref2va-lipsync), or give a plain prompt.',
      );
    }
    if (item.references.length > 2) {
      throw new ValidationError('lipSync takes a start frame and an optional end frame; only Pika lip-sync takes more references.');
    }
  }
  if (item.fl2va && pika !== 'fl2va') {
    throw new ValidationError(
      `"fl2va" prompts need the Pika H3 FL2VA workflow; this item runs ${provider}/${resolved.model}. ` +
        'Set params.workflow: "pika-h3-flf2va", or give a plain prompt.',
    );
  }
  // Pika lip-sync takes its length from the vocal segment when the item gives none; so does lip-sync on vast.
  if (pika && item.durationSeconds === undefined && !(pikaLipSync && item.audio)) {
    throw new ValidationError(`${resolved.model} needs durationSeconds; it would fall back to the template's length.`);
  }
  if (vast && item.durationSeconds === undefined && !(item.operation === 'lipSync' && item.audio)) {
    throw new ValidationError(`${resolved.model} needs durationSeconds; it would fall back to the template's length.`);
  }

  const audio = item.audio
    ? resolve(item.audio.startsWith('/') ? item.audio : join(projectRoot, item.audio))
    : undefined;
  if (audio && !existsSync(audio)) {
    throw new ValidationError(`Missing audio input: ${audio}`);
  }
  if (audio && item.operation === 'lipSync') checkVocalSource(audio, projectRoot);
  // A lip-sync clip is billed by the length of its driving audio: the cut
  // window when the stem is cut in the workflow, else the whole segment.
  const fileSeconds = audio ? probeDuration(audio) : undefined;
  if (item.audioStartSeconds !== undefined && fileSeconds !== undefined) {
    const end = item.audioStartSeconds + (item.durationSeconds ?? 0);
    if (end > fileSeconds + 0.05) {
      throw new ValidationError(
        `Lip-sync window ${item.audioStartSeconds}-${end.toFixed(2)} s runs past the end of ${item.audio} (${fileSeconds.toFixed(2)} s).`,
      );
    }
  }
  const exactAudioSeconds = item.audioStartSeconds !== undefined ? item.durationSeconds : fileSeconds;
  const audioSeconds = exactAudioSeconds === undefined ? undefined : Math.ceil(exactAudioSeconds);
  // For generateAudio the audio is a reference voice, not the output length.
  if (
    item.operation === 'lipSync' &&
    audioSeconds !== undefined &&
    resolved.maxDuration &&
    audioSeconds > resolved.maxDuration
  ) {
    throw new ValidationError(
      `Audio ${item.audio} is ${audioSeconds}s; role "${item.role}" allows at most ${resolved.maxDuration}s.`,
    );
  }

  // A lip-sync model with fixed clip lengths (`durations`, `min_duration`) bills
  // the clip it renders, which can be longer than the driving audio.
  const lipSyncSeconds =
    item.operation === 'lipSync' && audioSeconds !== undefined
      ? 'durations' in params || 'min_duration' in params
        ? clipDurationSeconds(exactAudioSeconds, params)
        : audioSeconds
      : undefined;
  const units =
    pricing.unit === 'second'
      ? lipSyncSeconds ?? clipDurationSeconds(item.durationSeconds, params)
      : pricing.unit === 'image'
        ? Number(params.num_images ?? params.batch_size ?? 1)
        : 1;
  const cost = quote.cost(units);

  const references = item.references.map((reference) =>
    resolve(reference.startsWith('/') ? reference : join(projectRoot, reference)),
  );
  for (const reference of references) {
    if (!existsSync(reference)) {
      throw new ValidationError(`Missing reference image: ${reference}`);
    }
  }

  // MiniMax H3 reference-to-video renders 16:9 or 9:16, on the local Pika graph and on vast alike.
  if (item.operation === 'referenceToVideo' || pikaLipSync || (vast && item.operation === 'lipSync')) {
    if (!vast) checkFlexPrompt(item.prompt, references.length);
    if (config.kind) {
      const what = vast ? `${item.operation} on vast` : pikaLipSync ? 'Pika lip-sync' : 'referenceToVideo';
      const master = config.formats.master;
      const want = ref2vaAspect(master.width, master.height);
      if (!want) {
        throw new ValidationError(
          `${what} renders ${REF2VA_ASPECTS.map((aspect) => aspect.label).join(' or ')}, but formats.master is ${master.width}x${master.height}.`,
        );
      }
      const { width, height } = { width: item.width ?? master.width, height: item.height ?? master.height };
      if (ref2vaAspect(width, height) !== want) {
        throw new ValidationError(
          `${what} renders the master format's ${want.label}, but the item asks for ${width}x${height}. Drop width/height or fix formats.master.`,
        );
      }
    }
  }

  // Local clips: pick LTX or Wan, the render size for draft/final, and the SeedVR2 pass.
  let prompt = item.prompt;
  let restore: ResolvedItem['restore'];
  const notes: string[] = [];
  const localVideo = provider === 'comfyui' && VIDEO_OPERATIONS.has(item.operation);
  const setOptions = Object.keys(item.params).filter((key) =>
    ['video_model', 'quality', 'seedvr2', 'color_correction', 'turbo'].includes(key),
  );
  if (!localVideo && setOptions.length > 0) {
    notes.push(`${setOptions.join(', ')} ignored: only local clips (comfyui) use them`);
  }
  if (localVideo) {
    const master = config.formats.master;
    const own = Object.fromEntries(
      Object.entries(item.params).filter(
        ([key]) => key !== 'workflow' && !['video_model', 'quality', 'seedvr2', 'color_correction', 'turbo'].includes(key),
      ),
    );
    const ownSize = ['width', 'height', 'megapixels'].some((key) => key in own);
    let render: { width: number; height: number };
    if (clip.videoModel === 'wan') {
      const wanRole = models.roles['video.wan'];
      if (!wanRole) throw new ConfigError('Role "video.wan" is missing from config/models.yaml.');
      const wan = resolveModelRole(wanRole, 'comfyui', roleOverride(config, 'video.wan'), 'video.wan');
      resolved.model = typeof workflow === 'string' ? workflow : wan.model;
      const start = imageSize(references[0]!);
      const size = wanSize(start.width / start.height, clip.quality);
      // The shot role's LTX params (megapixels, 8n+1 frames, 24 fps) do not apply to Wan.
      params = { ...wan.params, width: size.width, height: size.height, turbo: clip.turbo, ...own };
      render = { width: Number(params.width), height: Number(params.height) };
      prompt = replaceCharacterNames(item.prompt, characters);
      notes.push(
        `video_model wan · quality ${clip.quality} · turbo ${clip.turbo ? 'on' : 'off'} · ${render.width}x${render.height}` +
          ' · 16 fps, RIFE x3 to 48 fps, no sound',
      );
    } else if (item.operation === 'referenceToVideo' || pikaLipSync) {
      // The graph sizes itself with a ResolutionSelector: the aspect of the request and ~1 MP.
      // The lip-sync role keeps LTX sizes for its LTX fallback; the Pika graph always renders ~0.98 MP.
      const megapixels = pikaLipSync ? 0.98 : Number(params.megapixels ?? 0.98);
      const width = item.width ?? master.width;
      const height = item.height ?? master.height;
      const factor = Math.sqrt((megapixels * 1_000_000) / (width * height));
      render = { width: Math.round(width * factor), height: Math.round(height * factor) };
      const max = Number(params.max_references ?? REF2VA_LIMITS.defaultImages);
      const seconds = item.durationSeconds ?? exactAudioSeconds!;
      notes.push(
        `pika-h3 ${pikaLipSync ? 'ref2va lip-sync (vocal anchored from frame 0)' : 'ref2va'} · ` +
          `${references.length}/${max} reference(s) · quality ${clip.quality} · about ` +
          `${render.width}x${render.height} · 24 fps, ${pikaFrames(seconds)} frames ` +
          `(${pikaEndMark(seconds)} s) · ${pikaLipSync ? 'the vocal as clip sound' : 'clip sound (SFX, dialogue)'}, no score`,
      );
    } else if (pika === 'fl2va') {
      // The graph sizes itself from the start frame (~0.98 MP, multiples of 32); LTX sizes do not apply.
      const lastFrame = item.operation === 'firstLastFrameToVideo';
      const timing = { seconds: item.durationSeconds!, lastFrame };
      prompt = withFl2vaAlignment(item.prompt, timing);
      checkFl2vaPrompt(prompt, timing);
      const start = imageSize(references[0]!);
      if (lastFrame) {
        // The graph stretches the first frame to the canvas and cover-crops the last one; a
        // different aspect would silently cut the end frame, so stop instead.
        const end = imageSize(references[1]!);
        const drift = Math.abs((end.width / end.height) / (start.width / start.height) - 1);
        if (drift > FL2VA_ASPECT_TOLERANCE) {
          throw new ValidationError(
            `pika-h3-flf2va: the end frame ${item.references[1]} is ${end.width}x${end.height}, the start frame ` +
              `${item.references[0]} ${start.width}x${start.height}. Both frames need the same aspect ratio ` +
              `(off by ${(drift * 100).toFixed(1)} %); the end frame would be cropped. Regenerate or crop it to the start frame's aspect.`,
          );
        }
      }
      const factor = Math.sqrt(980_000 / (start.width * start.height));
      render = {
        width: Math.round((start.width * factor) / 32) * 32,
        height: Math.round((start.height * factor) / 32) * 32,
      };
      notes.push(
        `pika-h3 fl2va · ${lastFrame ? 'first and last frame' : 'first frame only'} · about ${render.width}x${render.height} ` +
          `· 24 fps, ${pikaFrames(timing.seconds)} frames (end mark ${pikaEndMark(timing.seconds)} s) · clip sound, no score`,
      );
    } else {
      if (clip.quality === 'final' && !ownSize) {
        const target =
          clip.seedvr2 === 'upscale'
            ? halfSize(master)
            : { width: Math.ceil(master.width / 64) * 64, height: Math.ceil(master.height / 64) * 64 };
        if (item.operation === 'lipSync') {
          // The lip-sync graph sizes itself with a ResolutionSelector: aspect + megapixels.
          params = { ...params, megapixels: Number(((target.width * target.height) / 1_000_000).toFixed(3)) };
        } else {
          const { megapixels: _drop, ...withoutMegapixels } = params;
          params = { ...withoutMegapixels, width: target.width, height: target.height };
        }
        render = target;
      } else if (params.width !== undefined && params.height !== undefined) {
        render = { width: Number(params.width), height: Number(params.height) };
      } else {
        const megapixels = Number(params.megapixels ?? (master.width * master.height) / 1_000_000);
        const factor = Math.sqrt((megapixels * 1_000_000) / (master.width * master.height));
        render = { width: Math.round(master.width * factor), height: Math.round(master.height * factor) };
      }
      notes.push(`video_model ltx · quality ${clip.quality} · about ${render.width}x${render.height}`);
    }
    if (clip.seedvr2 !== 'off') {
      const upscaleRole = models.roles['video.upscale'];
      if (!upscaleRole) throw new ConfigError('Role "video.upscale" is missing from config/models.yaml.');
      const upscale = resolveModelRole(upscaleRole, 'comfyui', roleOverride(config, 'video.upscale'), 'video.upscale');
      const scale = seedvr2Scale(clip.seedvr2, render, master);
      restore = {
        mode: clip.seedvr2,
        scale,
        colorCorrection: clip.colorCorrection,
        model: upscale.model,
        params: { ...upscale.params, scale, color_correction: clip.colorCorrection },
      };
      notes.push(`seedvr2 ${clip.seedvr2} x${scale} · color_correction ${clip.colorCorrection}`);
    }
  }

  return {
    item,
    provider,
    model: resolved.model,
    params,
    pricing,
    cost,
    references,
    audio,
    prompt,
    notes,
    ...(localVideo ? { clip } : {}),
    ...(restore ? { restore } : {}),
    ...(item.audioStartSeconds !== undefined ? { audioStartSeconds: item.audioStartSeconds } : {}),
    // A local or vast lip-sync workflow sets its clip length from the driving audio, and
    // Higgsfield and Topview pick their clip length from it (fal reads the audio itself).
    durationSeconds:
      item.durationSeconds ??
      (LENGTH_FROM_AUDIO.has(provider) && item.operation === 'lipSync' && exactAudioSeconds !== undefined
        ? Number(exactAudioSeconds.toFixed(3))
        : undefined),
  };
}

/**
 * The provider request for a resolved batch item. Values come from the resolved
 * item, not the raw batch entry: a local lip-sync item gets its length from the
 * probed vocal segment there.
 */
export function toRequest(
  item: ResolvedItem,
  master: { width: number; height: number },
  outputDir: string,
  projectDir: string,
): GenerationRequest {
  return {
    operation: item.item.operation as Operation,
    role: item.item.role,
    model: item.model,
    prompt: item.prompt ?? item.item.prompt,
    ...(item.item.negativePrompt ? { negativePrompt: item.item.negativePrompt } : {}),
    seed: item.item.seed,
    references: item.references,
    audio: item.audio,
    ...(item.audioStartSeconds !== undefined ? { audioStartSeconds: item.audioStartSeconds } : {}),
    width: item.item.width ?? master.width,
    height: item.item.height ?? master.height,
    durationSeconds: item.durationSeconds,
    params: item.params,
    outputDir,
    projectDir,
    estimatedCostUsd: item.cost,
  };
}

export type BatchItem = z.infer<typeof BatchItemSchema>;

export interface BatchRunOptions {
  dryRun?: boolean;
  /** Override the project provider for this batch (lip-sync keeps its own provider). */
  provider?: ProviderKind;
  /** Override `providers.lipsync` for the lipSync items of this batch. */
  lipsyncProvider?: LipSyncProviderKind;
  /** Build the provider adapter, e.g. for another ComfyUI server; default `createProvider`. */
  providerFactory?: (kind: ProviderKind) => Provider;
  /** Extra cache-key material (see GenerationRunnerOptions.cacheKey). */
  cacheKey?: Record<string, unknown>;
  /** Print the per-item and summary lines; default true. */
  log?: boolean;
}

export interface BatchRunResult {
  resolved: ResolvedItem;
  /** Undefined on a dry run. */
  result?: GenerationResult;
  /** The SeedVR2 result next to the clip (`<clip>_upscaled.mp4`), when one ran. */
  upscaled?: string;
  /** The item's `out` path (absolute), when it has one and the result was filed there. */
  out?: string;
}

/**
 * Resolve an item's `out`. It stays inside the project (or canon) folder; an
 * episode may also file into its series canon (`../<series>/…`), where
 * new plates, props, and character states go (ADR 0025).
 */
export function resolveOut(root: string, out: string, canon?: string): string {
  const target = resolve(root, out);
  const inside = (base: string) => !relative(base, target).startsWith('..');
  if (out.startsWith('/') || !(inside(root) || (canon !== undefined && inside(canon)))) {
    throw new ValidationError(`"out" must be a path inside ${root}${canon ? ` or ${canon}` : ''}, relative to ${root}: ${out}`);
  }
  return target;
}

/**
 * Run batch items through estimate, budget, cache, and manifest. Every
 * command that generates media goes through here. Returns one entry per item,
 * in order; a dry run only estimates.
 */
export async function runBatch(
  project: BatchTarget,
  batch: BatchItem[],
  options: BatchRunOptions = {},
): Promise<BatchRunResult[]> {
  const log = options.log === false ? () => undefined : (...args: unknown[]) => console.log(...args);
  const models = await loadModelsConfig();
  const shots = project.shots;
  const unknown = shots ? batch.find((item) => item.shot !== undefined && !Object.hasOwn(shots, item.shot)) : undefined;
  if (unknown) throw new ConfigError(`${unknown.id ?? unknown.role}: shot "${unknown.shot}" is not in the storyboard.`);
  const resolved = batch.map((item) =>
    resolveItem(
      item,
      project.config,
      models,
      project.paths.root,
      options.provider,
      project.characters,
      options.lipsyncProvider,
      project.shots,
    ),
  );
  const totalEstimate = resolved.reduce((sum, item) => sum + item.cost, 0);
  for (const item of batch) if (item.out) resolveOut(project.paths.root, item.out, project.paths.series);

  log(`Batch: ${resolved.length} generation(s), worst-case estimate ${formatUsd(totalEstimate)}`);
  const committedUsd = project.commitment?.usd ?? 0;
  log(
    `Budget: ${formatUsd(remainingBudget(project.state, committedUsd))} uncommitted` +
      (project.commitment
        ? ` (${formatUsd(project.commitment.usd)} committed to ${project.commitment.label})`
        : '') +
      ` · batch cap ${formatUsd(effectiveBatchCap(project.config, project.state, committedUsd))}`,
  );
  assertAffordable(project.config, project.state, totalEstimate, `${project.label} generation batch`, project.commitment);
  if (options.dryRun) {
    for (const item of resolved) {
      log(
        `  ${item.item.operation} ${item.item.role} -> ${item.provider}/${item.model} (${formatUsd(item.cost)})`,
      );
      for (const note of item.notes ?? []) log(`    ${note}`);
    }
    return resolved.map((item) => ({ resolved: item }));
  }

  const cacheDir = join(repoRoot(), '.cache', 'generations');
  // The watchdog keeps the rented GPU while a vast generation runs, also outside a queue.
  const unmarkVast = resolved.some((item) => item.provider === 'vast') ? await markVastRunning(repoRoot()) : undefined;
  try {
    return await runItems(project, resolved, options, cacheDir, log, committedUsd);
  } finally {
    await unmarkVast?.();
  }
}

async function runItems(
  project: BatchTarget,
  resolved: ResolvedItem[],
  options: BatchRunOptions,
  cacheDir: string,
  log: (...args: unknown[]) => void,
  committedUsd: number,
): Promise<BatchRunResult[]> {
  const runners = new Map<ProviderKind, GenerationRunner>();
  for (const provider of new Set(resolved.map((item) => item.provider))) {
    runners.set(
      provider,
      new GenerationRunner({
        provider: (options.providerFactory ?? createProvider)(provider),
        cacheDir,
        manifestPath: project.paths.manifest,
        ...(options.cacheKey ? { cacheKey: options.cacheKey } : {}),
      }),
    );
  }

  const results: BatchRunResult[] = [];
  let actualSpend = 0;
  let cacheHits = 0;
  for (const [index, item] of resolved.entries()) {
    const runner = runners.get(item.provider);
    if (!runner) throw new ConfigError(`No generation runner for provider "${item.provider}".`);
    const outputDir = join(project.paths.assets, item.item.role.replaceAll('.', '/'));
    await ensureDir(outputDir);
    const request = toRequest(item, project.config.formats.master, outputDir, project.paths.root);
    for (const note of item.notes ?? []) log(`[${index + 1}/${resolved.length}] ${item.item.role}: ${note} · seed ${request.seed ?? 'auto'}`);
    const result = await runner.run(request);
    let upscaled: string | undefined;
    if (item.restore) {
      upscaled = await restoreClip(runner, item, result, outputDir, project.paths.root);
      log(
        `[${index + 1}/${resolved.length}] ${item.item.role}: seedvr2 ${item.restore.mode} x${item.restore.scale}, ` +
          `color_correction ${item.restore.colorCorrection}, seed ${result.seed} -> ${relative(project.paths.root, upscaled)}`,
      );
    }
    let out: string | undefined;
    const produced = upscaled ?? result.files[0];
    if (item.item.out && produced) {
      out = resolveOut(project.paths.root, item.item.out, project.paths.series);
      await ensureDir(dirname(out));
      await copyFile(produced, out);
      log(`[${index + 1}/${resolved.length}] ${item.item.id ?? item.item.role}: -> ${item.item.out}`);
    }
    results.push({ resolved: item, result, ...(upscaled ? { upscaled } : {}), ...(out ? { out } : {}) });
    if (result.cached) {
      cacheHits += 1;
      log(`[${index + 1}/${resolved.length}] ${item.item.role}: cache hit ${result.hash.slice(0, 12)}`);
    } else {
      actualSpend += result.costUsd;
      recordSpend(project.state, result.costUsd);
      await project.saveState();
      log(
        `[${index + 1}/${resolved.length}] ${item.item.role}: ${result.files.length} file(s), ${formatUsd(result.costUsd)}`,
      );
    }
  }

  log(
    `Done. Actual spend ${formatUsd(actualSpend)} · cache hits ${cacheHits}/${resolved.length} · remaining ${formatUsd(
      remainingBudget(project.state, committedUsd),
    )}`,
  );
  return results;
}

/**
 * SeedVR2 pass for a final local clip. The restored clip goes next to the
 * original as `<clip>_upscaled.mp4` with the original's audio stream copied back;
 * the original is never touched. The pass runs through the same cache and manifest.
 */
async function restoreClip(
  runner: GenerationRunner,
  item: ResolvedItem,
  clip: GenerationResult,
  outputDir: string,
  projectRoot: string,
): Promise<string> {
  const restore = item.restore!;
  const source = clip.files.find((file) => ['.mp4', '.webm', '.mov', '.mkv'].includes(extname(file).toLowerCase()));
  if (!source) throw new Error(`SeedVR2: the clip for ${item.item.role} produced no video file.`);
  const rawDir = join(outputDir, 'seedvr2');
  const pass = await runner.run({
    operation: 'upscaleVideo',
    role: 'video.upscale',
    model: restore.model,
    prompt: `SeedVR2 ${restore.mode}`,
    // The clip's seed, so a re-render reproduces the same restore.
    seed: clip.seed,
    references: [source],
    params: restore.params,
    outputDir: rawDir,
    projectDir: projectRoot,
    estimatedCostUsd: 0,
  });
  const raw = pass.files[0];
  if (!raw) throw new Error('SeedVR2 returned no file.');
  const target = join(dirname(source), `${basename(source, extname(source))}_upscaled.mp4`);
  muxOriginalAudio(raw, source, target);
  await rm(raw, { force: true });
  if ((await readdir(rawDir).catch(() => ['keep'])).length === 0) await rmdir(rawDir).catch(() => undefined);
  return target;
}

export async function generateBatch(options: GenerateOptions): Promise<void> {
  let project: BatchTarget;
  if (options.seriesDir) {
    const loaded = await loadSeries(options.seriesDir);
    project = seriesTarget(loaded, await committedEpisodeBudgets(options.seriesDir, loaded.series.slug));
  } else {
    project = projectTarget(await loadProject(options.projectDir));
  }
  const batchRaw = await readFile(resolve(options.batchPath), 'utf8');
  let batchData: unknown;
  try {
    batchData = JSON.parse(batchRaw);
  } catch {
    batchData = parseYaml(batchRaw);
  }
  const batch = BatchSchema.parse(batchData);
  await runBatch(project, batch, {
    dryRun: options.dryRun,
    provider: options.provider,
    lipsyncProvider: options.lipsyncProvider,
  });
}
