import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { copyFile, readFile, readdir, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  ClipGuideFrameSchema,
  ConfigError,
  ControlVideoSchema,
  effectiveShotChoice,
  Fl2vaPromptSchema,
  FlexPromptSchema,
  H3PromptSchema,
  checkH3Prompt,
  controlPromptViolation,
  H3_EXTEND_FRAMES,
  h3ExtendFrames,
  h3FrameAt,
  h3Frames,
  h3SummaryTasks,
  renderH3Prompt,
  REF2VA_LIMITS,
  ValidationError,
  assertAffordable,
  cameraShot as cameraShotBySlug,
  isFreePerGeneration,
  lengthFromAudio,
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
  recordSpend,
  remainingBudget,
  renderFl2vaPrompt,
  renderFlexPrompt,
  repoRoot,
  saveState,
  isModelOperation,
  MODEL_OPERATIONS,
  findCatalogModel,
  modelCatalog,
  operationOfItem,
  operationOfRole,
  resolveModel,
  withFl2vaAlignment,
  writeJsonAtomic,
  type BudgetCommitment,
  type CameraShot,
  type LoadedProject,
  type LoadedSeries,
  type LipSyncProviderKind,
  type ModelChoice,
  type ModelPricing,
  type ProjectConfig,
  type ModelOperation,
  type ResolvedModel,
  type Storyboard,
  type ProviderKind,
} from '@coreslopper/core';
import {
  AUDIO_EXTENSIONS,
  GenerationRunner,
  VIDEO_EXTENSIONS,
  clipDurationSeconds,
  createProvider,
  type GenerationRequest,
  type GenerationResult,
  type Operation,
  type Provider,
  type ProviderGuideFrame,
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
import { cutOpening, hasSoundTrack, keepFirstFrames, muxOriginalAudio, padToFrames, probeDuration, probeFrameCount } from './media.js';
import { CRASH_ZOOM_POST_PROCESS_KEY, snapClip, TARGET_ZOOM_FRAMES } from './crash-zoom.js';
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
      'rippleVideo',
    ]),
    role: z.string().min(1),
    /** Camera shot of the shot library (`camera-shots.ts`) a clip renders (ADR 0072). */
    cameraShot: z.string().optional(),
    /** A Control Video that steers a clip's layout and motion (ADR 0073). */
    control: ControlVideoSchema.optional(),
    /** The pictures a clip passes through, in playing order (ST-235); the Max graph has three loaders for them. */
    guideFrames: z.array(ClipGuideFrameSchema).min(1).max(3, 'A clip takes at most three guide frames.').optional(),
    /**
     * The filed clip the item chains from (Frame Chaining); the queue sets it for `chainFrom`. A MiniMax H3 Max model
     * continues it (Extend, ST-237); any other model starts from the item's first reference, that clip's last frame.
     */
    chainClip: z.string().min(1).optional(),
    /** rippleVideo: the clip the Ripple edits, relative to the project (ST-244); `references` holds the edited frame. */
    video: z.string().min(1).optional(),
    /** rippleVideo: the edited frame's second in `video`. */
    rippleAtSeconds: z.number().min(0).optional(),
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
    /**
     * A plain MiniMax H3 model (vast): the structured **H3 Prompt** in its base or reference form, checked and rendered
     * into `prompt` (see core/h3.ts, ST-186).
     */
    h3: H3PromptSchema.optional(),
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
  .refine(
    (item) =>
      item.operation === 'rippleVideo'
        ? [item.flex, item.fl2va, item.h3, item.negativePrompt].every((value) => value === undefined)
        : [item.prompt, item.flex, item.fl2va, item.h3].filter((value) => value !== undefined).length === 1,
    { message: 'Give exactly one of "prompt", "flex", "fl2va", or "h3" (a rippleVideo item takes at most a "prompt", and no "negativePrompt").' },
  )
  .refine(
    (item) =>
      item.operation !== 'rippleVideo' ||
      (item.video !== undefined && item.rippleAtSeconds !== undefined && item.references.length === 1),
    { message: 'rippleVideo needs "video" (the clip), "rippleAtSeconds" and exactly one reference: the edited frame.' },
  )
  .refine((item) => (item.video === undefined && item.rippleAtSeconds === undefined) || item.operation === 'rippleVideo', {
    message: '"video" and "rippleAtSeconds" are only for rippleVideo.',
  })
  .refine(
    (item) =>
      item.operation !== 'rippleVideo' ||
      [item.cameraShot, item.control, item.guideFrames, item.chainClip, item.audio].every((value) => value === undefined),
    { message: 'rippleVideo takes no camera shot, control video, guide frames, chained clip or audio.' },
  )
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
  .refine((item) => item.control === undefined || item.operation === 'textToVideo' || item.operation === 'referenceToVideo', {
    message: '"control" is only for textToVideo and referenceToVideo items.',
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
      // A Ripple's change is in the edited frame; its prompt only names the Ripple.
      (item.operation === 'rippleVideo'
        ? `Ripple at ${item.rippleAtSeconds} s`
        : item.flex
        ? renderFlexPrompt(item.flex)
        : item.h3
          ? renderH3Prompt(item.h3)
          : renderFl2vaPrompt(item.fl2va!, {
              seconds: item.durationSeconds!,
              lastFrame: item.operation === 'firstLastFrameToVideo',
            })),
  }));

/** How many references of each kind an item gives, by file extension: what `<Picture N>`, `<Video N>` and `<Audio N>` count. */
function referenceKinds(paths: readonly string[]): { images: number; videos: number; audios: number } {
  const counts = { images: 0, videos: 0, audios: 0 };
  for (const path of paths) {
    const extension = extname(path).toLowerCase();
    if (VIDEO_EXTENSIONS.has(extension)) counts.videos += 1;
    else if (AUDIO_EXTENSIONS.has(extension)) counts.audios += 1;
    else counts.images += 1;
  }
  return counts;
}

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

/** Why a plain MiniMax H3 item (vast, or the local H3 graphs since ST-209) cannot take a Pika prompt (ADR 0059, ST-186). */
export const PLAIN_H3_PROMPT = 'runs plain MiniMax H3';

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
  /** A control video that steers the clip's layout and motion, resolved to an absolute path (ADR 0073). */
  control?: { video: string; type: 'depth' | 'pose'; strength: number };
  /** The pictures the clip passes through, each image resolved to an absolute path (ST-236). */
  guideFrames?: ProviderGuideFrame[];
  /** The clip Extend continues (absolute) and the frames it generates, the overlap included (ST-237). */
  extend?: { video: string; frames: number };
  /** The clip a Ripple edits (absolute), its frames, and the edited frame's second (ST-244). */
  ripple?: { video: string; frames: number; atSeconds: number };
  /** Log lines: backend, quality, size, SeedVR2 mode. */
  notes?: string[];
}

/** The configuration a batch needs: providers, model choice and overrides, master size, and the batch cap. */
export type BatchConfig = Pick<ProjectConfig, 'providers' | 'models' | 'formats' | 'batch_cap_usd'> &
  Partial<Pick<ProjectConfig, 'kind' | 'model_choice'>> & {
    /**
     * The model bench only: run every item on this slug or workflow at the batch's provider, with this price. It is
     * how a bench target compares a model the catalog does not list; a production never sets it (ADR 0062).
     */
    pin?: { model?: string; pricing?: ModelPricing };
  };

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

/**
 * Every shot's model choice by shot id, `{}` for a shot without one: its own `model_choice`, and for a hard shot the
 * project's hard picks for the groups it does not pick itself (`effectiveShotChoice`).
 */
export function shotModelChoices(storyboard: Storyboard | undefined, project?: ModelChoice): Record<string, ModelChoice> {
  const choices: Record<string, ModelChoice> = {};
  for (const shot of storyboard?.shots ?? []) choices[shot.id] = effectiveShotChoice(shot, project);
  return choices;
}

export function projectTarget(project: LoadedProject): BatchTarget {
  return {
    label: 'project',
    config: project.config,
    state: project.state,
    paths: project.paths,
    characters: project.characters?.characters ?? [],
    ...(project.storyboard ? { shots: shotModelChoices(project.storyboard, project.config.model_choice) } : {}),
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

/** What an operation runs on for a batch item: the provider, the resolved catalog model, and the price of one unit. */
export interface OperationQuote {
  provider: ProviderKind;
  operation: ModelOperation;
  resolved: ResolvedModel;
  pricing: ModelPricing;
  /** The planned cost of `units`; local and mock generations cost nothing. */
  cost(units: number): number;
}

export interface QuoteOptions {
  models: Awaited<ReturnType<typeof loadModelsConfig>>;
  /** The project or series whose providers and `model_choice` apply; without one, the operation's local default. */
  config?: BatchConfig;
  /** A batch's provider override: the operation runs at that provider. */
  provider?: ProviderKind;
  /** The storyboard shot the item belongs to, with its own `model_choice`. */
  shot?: { id: string; choice?: ModelChoice };
}

/** Without a project: every group on the local provider. */
const LOCAL_CONFIG: BatchConfig = {
  providers: { image: 'comfyui', video: 'comfyui', lipsync: 'comfyui', audio: 'comfyui' },
  models: {},
  formats: { master: { aspect: '16:9', width: 1920, height: 1080, fps: 30 }, derivatives: [] },
};

/**
 * The one price rule (ADR 0062): the operation's catalog model for the project and shot (`resolveOperation`), its
 * price there, and the zero price of local and mock generations. `runBatch` and `estimate` both quote through it.
 */
export function quoteOperation(operation: ModelOperation, options: QuoteOptions): OperationQuote {
  const resolved = resolveModel(modelCatalog(options.models), {
    operation,
    config: options.config ?? LOCAL_CONFIG,
    ...(options.shot ? { shot: options.shot } : {}),
    ...(options.provider ? { provider: options.provider } : {}),
  });
  const provider = resolved.provider as ProviderKind;
  const pin = options.config?.pin;
  if (pin?.model && pin.model !== resolved.model && pin.model !== resolved.catalogId) {
    // A bench target's model: a catalog model by its id, with its slug, settings and limit; else a slug, with the
    // catalog's settings when it lists the slug at this provider, else none.
    const listed = findCatalogModel(modelCatalog(options.models), provider, pin.model, operation);
    const byId = listed?.id === pin.model ? listed.operations[operation] : undefined;
    const entry = byId ?? (listed?.operations[operation]?.model === pin.model ? listed.operations[operation] : undefined);
    Object.assign(resolved, {
      ...(byId ? { catalogId: listed!.id, label: listed!.label } : {}),
      model: byId?.model ?? pin.model,
      params: { ...(entry?.params ?? {}) },
      pricing: entry?.pricing,
      maxDuration: entry?.maxDuration ?? resolved.maxDuration,
      pika: entry?.pika,
      wan: entry?.wan,
      h3: entry?.h3,
      h3Max: entry?.h3Max,
    });
  }
  if (pin?.pricing) resolved.pricing = pin.pricing;
  const local = isFreePerGeneration(provider);
  const pricing = local ? ({ unit: 'request', usd: 0 } satisfies ModelPricing) : resolved.pricing;
  if (!pricing) {
    throw new ConfigError(`${provider}/${resolved.catalogId} has no price for ${operation}. Add pricing to config/models.yaml.`);
  }
  return { provider, operation, resolved, pricing, cost: (units: number) => (local ? 0 : estimateCost(units, pricing)) };
}

/** `quoteOperation` for a role name or an operation name, as `estimate --role` takes it. */
export function quoteRole(roleOrOperation: string, options: QuoteOptions): OperationQuote {
  const operation = isModelOperation(roleOrOperation) ? roleOrOperation : operationOfRole(roleOrOperation);
  if (!operation) {
    throw new ValidationError(
      `Unknown role or operation "${roleOrOperation}". Operations: ${MODEL_OPERATIONS.join(', ')}.`,
    );
  }
  return quoteOperation(operation, options);
}

/** Moved to core with the episode rules; re-exported for existing callers. */
export { checkSpokenText };

/** The provider override that applies to an item: `--lipsync-provider` for lip-sync, `--provider` for the rest. */
function itemOverride(
  item: Pick<z.infer<typeof BatchItemSchema>, 'operation'>,
  providerOverride?: ProviderKind,
  lipsyncOverride?: LipSyncProviderKind,
): ProviderKind | undefined {
  return item.operation === 'lipSync' ? lipsyncOverride : providerOverride;
}

/**
 * The provider an item generates on (ADR 0062): its operation's model for the project, the item's shot, and the
 * batch's provider override.
 */
export function itemProvider(
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  config: Pick<BatchConfig, 'providers' | 'model_choice'>,
  item: Pick<z.infer<typeof BatchItemSchema>, 'operation' | 'role' | 'shot'>,
  providerOverride?: ProviderKind,
  lipsyncOverride?: LipSyncProviderKind,
  shots: Record<string, ModelChoice> = {},
): ProviderKind {
  const forced = itemOverride(item, providerOverride, lipsyncOverride);
  return resolveModel(modelCatalog(models), {
    operation: operationOfItem(item.operation, item.role),
    config,
    ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}),
    ...(forced ? { provider: forced } : {}),
  }).provider as ProviderKind;
}

/** The catalog params of the model an item resolves to (its megapixels, speed, …), as `itemProvider` resolves it. */
export function itemModelParams(
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  config: Pick<BatchConfig, 'providers' | 'model_choice'>,
  item: Pick<z.infer<typeof BatchItemSchema>, 'operation' | 'role' | 'shot'>,
  providerOverride?: ProviderKind,
  shots: Record<string, ModelChoice> = {},
): Record<string, unknown> {
  const forced = itemOverride(item, providerOverride, undefined);
  return resolveModel(modelCatalog(models), {
    operation: operationOfItem(item.operation, item.role),
    config,
    ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}),
    ...(forced ? { provider: forced } : {}),
  }).params ?? {};
}

/**
 * The plain MiniMax H3 catalog model of a provider for an operation, used when a Pika model switches. The Max graph
 * never switches: it runs every shot type itself, on the pick's settings (ADR 0077).
 */
function switchToPlainH3Quote(
  quote: OperationQuote,
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  operation: ModelOperation,
): { quote: OperationQuote; from: string; to: string } | undefined {
  if (quote.resolved.pika === undefined) return undefined;
  const plain = modelCatalog(models).models.find(
    (candidate) =>
      candidate.provider === quote.provider &&
      candidate.hidden !== true &&
      candidate.operations[operation]?.h3 !== undefined &&
      candidate.operations[operation]?.h3Max !== true,
  );
  if (!plain) return undefined;
  const entry = plain.operations[operation]!;
  const local = isFreePerGeneration(quote.provider);
  const pricing = local ? ({ unit: 'request', usd: 0 } satisfies ModelPricing) : entry.pricing;
  if (!pricing) {
    throw new ConfigError(`${quote.provider}/${plain.id} has no price for ${operation}. Add pricing to config/models.yaml.`);
  }
  return {
    quote: {
      provider: quote.provider,
      operation,
      resolved: {
        provider: quote.provider,
        model: entry.model,
        params: { ...entry.params },
        ...(entry.pricing ? { pricing: entry.pricing } : {}),
        ...(entry.maxDuration !== undefined ? { maxDuration: entry.maxDuration } : {}),
        ...(entry.h3 ? { h3: entry.h3 } : {}),
        catalogId: plain.id,
        label: plain.label,
        operation,
        source: quote.resolved.source,
      },
      pricing,
      cost: (units: number) => (local ? 0 : estimateCost(units, pricing)),
    },
    from: quote.resolved.catalogId,
    to: plain.id,
  };
}

/** The quote of a plain MiniMax H3 item with a control video: its type picks the Fun ControlNet graph of ST-225. */
function controlQuote(
  quote: OperationQuote,
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  operation: ModelOperation,
  itemOperation: string,
  type: 'depth' | 'pose',
): OperationQuote {
  if (quote.provider === 'vast') {
    const workflow =
      itemOperation === 'referenceToVideo'
        ? `h3-ref2va-control${type === 'pose' ? '-pose' : ''}`
        : `h3-t2v-control${type === 'pose' ? '-pose' : ''}`;
    return { ...quote, resolved: { ...quote.resolved, model: workflow } };
  }
  const control = modelCatalog(models).models.find(
    (candidate) => candidate.provider === quote.provider && candidate.id === `minimax-h3-control-${type}`,
  );
  const entry = control?.operations[operation];
  if (!control || !entry) {
    throw new ConfigError(
      `${quote.provider} has no minimax-h3-control-${type} model for ${operation} in config/models.yaml.`,
    );
  }
  const local = isFreePerGeneration(quote.provider);
  const pricing = local ? ({ unit: 'request', usd: 0 } satisfies ModelPricing) : entry.pricing;
  if (!pricing) {
    throw new ConfigError(`${quote.provider}/${control.id} has no price for ${operation}. Add pricing to config/models.yaml.`);
  }
  return {
    provider: quote.provider,
    operation,
    resolved: {
      provider: quote.provider,
      model: entry.model,
      params: { ...entry.params },
      ...(entry.pricing ? { pricing: entry.pricing } : {}),
      ...(entry.maxDuration !== undefined ? { maxDuration: entry.maxDuration } : {}),
      ...(entry.h3 ? { h3: entry.h3 } : {}),
      catalogId: control.id,
      label: control.label,
      operation,
      source: quote.resolved.source,
    },
    pricing,
    cost: (units: number) => (local ? 0 : estimateCost(units, pricing)),
  };
}

/**
 * What an item with guide frames must be, checked before any call (ST-236). Only the Max graph has a Multiframe mode,
 * and nothing switches models for guide frames. The mode runs from the keyframe: any other input would be dropped.
 */
function checkGuideFrameItem(item: z.infer<typeof BatchItemSchema>, quote: OperationQuote): void {
  const name = item.id ?? item.role;
  if (quote.resolved.h3Max !== true) {
    throw new ValidationError(
      `${name}: ${quote.provider}/${quote.resolved.catalogId} takes no guide frames; pick a MiniMax H3 Max model`,
    );
  }
  if (item.operation !== 'imageToVideo') {
    throw new ValidationError(`${name}: guide frames need an imageToVideo item; ${item.operation} takes no guide frames`);
  }
  if (item.references.length !== 1) {
    throw new ValidationError(`${name}: an item with guide frames takes one reference, its keyframe; got ${item.references.length}`);
  }
  if (item.audio !== undefined) {
    throw new ValidationError(`${name}: an item with guide frames takes no audio`);
  }
  if (item.chainClip !== undefined) {
    throw new ValidationError(`${name}: an item with guide frames continues no clip; drop its guide frames or its chaining`);
  }
}

/**
 * Why a camera-shot item on the reference route leaves a Pika model for the plain MiniMax H3 model of its provider,
 * or undefined when it stays: a shot the bench passed on Pika stays there with a Flex prompt; an H3 or plain prompt
 * is written for plain H3 (ADR 0072). The Max graph stays, on the pick's settings (ADR 0077).
 */
function cameraSwitchReason(
  camera: CameraShot,
  item: z.infer<typeof BatchItemSchema>,
  resolved: OperationQuote['resolved'],
): string | undefined {
  if (resolved.pika === undefined) return undefined;
  if (camera.benchedOnPika !== true) return `Pika is not benched for ${camera.slug}`;
  if (item.flex === undefined) return `${item.h3 ? 'an h3' : 'a plain'} prompt runs on plain MiniMax H3`;
  return undefined;
}

/**
 * Check a Ripple item before any call: the Max workflow runs it, the clip exists, its frames fit the catalog's
 * `maxDuration` (243 frames, ST-240), and the edited frame lies inside it (ST-244). Returns the clip's absolute path
 * and length, counted in frames of its picture.
 */
function checkRipple(
  item: z.infer<typeof BatchItemSchema>,
  projectRoot: string,
  provider: string,
  resolved: { h3Max?: boolean; catalogId: string; maxDuration?: number },
): { video: string; atSeconds: number; frames: number } {
  if (resolved.h3Max !== true) {
    throw new ValidationError(
      `ripple runs on the MiniMax H3 Max workflow (comfyui/minimax-h3-max), not ${provider}/${resolved.catalogId}`,
    );
  }
  const video = resolve(projectRoot, item.video!);
  if (!statSync(video, { throwIfNoEntry: false })?.isFile()) throw new ValidationError(`ripple: missing clip ${video}`);
  let frames: number;
  try {
    frames = probeFrameCount(video);
  } catch {
    throw new ValidationError(`ripple: cannot read the clip ${video}`);
  }
  const seconds = frames / 24;
  const maxFrames = resolved.maxDuration === undefined ? undefined : h3FrameAt(resolved.maxDuration);
  if (maxFrames !== undefined && frames > maxFrames) {
    throw new ValidationError(
      `ripple: the clip is ${seconds.toFixed(1)} s; Ripple edits at most ${maxFrames} frames ` +
        `(${(maxFrames / 24).toFixed(1)} s)`,
    );
  }
  const atSeconds = item.rippleAtSeconds!;
  if (h3FrameAt(atSeconds) >= frames) {
    throw new ValidationError(
      `ripple: the edited frame at ${atSeconds.toFixed(1)} s lies outside the ${seconds.toFixed(1)} s clip`,
    );
  }
  return { video, atSeconds, frames };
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
  const forced = itemOverride(item, providerOverride, lipsyncOverride);
  const operation = operationOfItem(item.operation, item.role);
  let quote = quoteOperation(operation, {
    models,
    config,
    ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}),
    ...(forced ? { provider: forced } : {}),
  });
  if (item.guideFrames) checkGuideFrameItem(item, quote);
  const notes: string[] = [];
  let ripple: ResolvedItem['ripple'];
  if (item.operation === 'rippleVideo') {
    const checked = checkRipple(item, projectRoot, quote.provider, quote.resolved);
    ripple = checked;
    // The Ripple Clip node edits 17n+5 frames, rounding a clip off that grid down: a clip off it is filled up to the
    // grid with its last frame, and the result cut back to the clip's frames (runBatch), so the clip keeps its length.
    item = { ...item, durationSeconds: h3Frames(checked.frames / 24) / 24 };
    notes.push(`Ripple: edits ${relative(projectRoot, ripple.video)} from the edited frame at frame ${h3FrameAt(ripple.atSeconds)}`);
  }
  let controlPath: string | undefined;
  const camera = item.cameraShot === undefined ? undefined : cameraShotBySlug(item.cameraShot);
  // A camera shot the bench passed on Pika runs the Pika graph as it ships (ST-242).
  let cameraOnPika = false;
  if (item.cameraShot !== undefined && !camera) {
    throw new ValidationError(`${item.id ?? item.role}: unknown camera shot ${item.cameraShot}`);
  }
  // A camera shot from its keyframe (ADR 0076) runs on the shot's model like any clip; only an item without one, the
  // reference route, takes the shot library's settings (ADR 0072).
  const cameraFromKeyframe =
    camera !== undefined && (item.operation === 'imageToVideo' || item.operation === 'firstLastFrameToVideo');
  if (camera) {
    // A camera shot renders at least the library's length: 124 frames (about 5.2 s) or 192 (8 s) at 24 fps (ADR 0072).
    const librarySeconds = Math.round((camera.frames / 24) * 100) / 100;
    if (item.durationSeconds === undefined || item.durationSeconds < librarySeconds) {
      item = { ...item, durationSeconds: librarySeconds };
    }
  }
  if (camera && cameraFromKeyframe) {
    notes.push(
      `camera shot ${camera.slug} · from the keyframe · ${quote.provider}/${quote.resolved.catalogId} (${quote.resolved.model}) · ` +
        `the camera move is in the prompt`,
    );
  } else if (camera) {
    if (item.h3 && h3SummaryTasks(item.h3).includes('keyframe completion')) {
      throw new ValidationError(
        `camera shot ${camera.slug}: keyframe completion suppresses the camera move; use reference generation`,
      );
    }
    const plainH3Provider =
      quote.provider === 'comfyui' || quote.provider === 'vast' || quote.provider === 'mock';
    const pikaModel = quote.resolved.pika !== undefined && plainH3Provider;
    if (pikaModel && camera.benchedOnPika !== true && item.flex) {
      throw new ValidationError(
        `camera shot ${camera.slug} is not benched on Pika: give an "h3" prompt, it runs on plain MiniMax H3`,
      );
    }
    const reason = plainH3Provider ? cameraSwitchReason(camera, item, quote.resolved) : undefined;
    cameraOnPika = pikaModel && reason === undefined;
    if (reason) {
      const switched = switchToPlainH3Quote(quote, models, operation);
      if (switched) {
        quote = switched.quote;
        notes.push(`camera shot ${camera.slug}: ${switched.from} → ${switched.to} (${reason})`);
      }
    }
    if (!cameraOnPika && (quote.resolved.h3 === undefined || !plainH3Provider)) {
      throw new ValidationError(
        `camera shot ${camera.slug} runs on plain MiniMax H3 (comfyui/minimax-h3, vast/minimax-h3), not ${quote.provider}/${quote.resolved.catalogId}`,
      );
    }
    if (item.operation !== 'referenceToVideo' && item.operation !== 'textToVideo') {
      throw new ValidationError(
        `camera shot ${camera.slug} needs an image-to-video or first-and-last-frame item from its keyframe, or a reference-to-video item (or reference-less text-to-video); ${item.operation} takes no camera shot`,
      );
    }
  }
  if (item.control) {
    if (item.operation !== 'referenceToVideo' && item.operation !== 'textToVideo') {
      throw new ValidationError(
        `${item.id ?? item.role}: a control video needs a reference-to-video or text-to-video item; ${item.operation} takes no control video`,
      );
    }
    const plainH3Provider = quote.provider === 'comfyui' || quote.provider === 'vast' || quote.provider === 'mock';
    // A Pika model switches to the plain MiniMax H3 model of its provider (ADR 0073 decision 5).
    if (quote.resolved.pika !== undefined && plainH3Provider) {
      const switched = switchToPlainH3Quote(quote, models, operation);
      if (switched) {
        quote = switched.quote;
        notes.push(`control video: ${switched.from} → ${switched.to} (Pika takes no control video; runs plain MiniMax H3)`);
      }
    }
    if (!plainH3Provider || (quote.resolved.h3 === undefined && quote.provider !== 'mock')) {
      throw new ValidationError(
        `${item.id ?? item.role}: ${quote.provider}/${quote.resolved.model} takes no control video`,
      );
    }
    // The Max graph reads a pose from the control video itself (ControlNet mode); depth runs the ST-225 graph.
    if (quote.resolved.h3Max !== true || item.control.type !== 'pose') {
      quote = controlQuote(quote, models, operation, item.operation, item.control.type);
    }
    const controlWord = controlPromptViolation(item.prompt ?? '');
    if (controlWord) {
      throw new ValidationError(
        `${item.id ?? item.role}: the prompt names the control (${controlWord}); describe the scene instead`,
      );
    }
    controlPath = resolve(item.control.video.startsWith('/') ? item.control.video : join(projectRoot, item.control.video));
    let controlStat: ReturnType<typeof statSync> | undefined;
    try {
      controlStat = statSync(controlPath);
    } catch {
      controlStat = undefined;
    }
    if (!controlStat) {
      throw new ValidationError(`${item.id ?? item.role}: Missing control video: ${controlPath}`);
    }
    if (!controlStat.isFile()) {
      throw new ValidationError(`${item.id ?? item.role}: The control video is not a file: ${controlPath}`);
    }
  }
  const provider = quote.provider;
  const vast = provider === 'vast';
  // A plain MiniMax H3 model (vast's template graphs, on the rental or the local server, and the mock's copy): its
  // catalog operation names the H3 Prompt form.
  const plainH3 = quote.resolved.h3 !== undefined;
  const modelName = `${provider}/${quote.resolved.catalogId}`;
  if (plainH3 && (item.flex || item.fl2va)) {
    throw new ValidationError(
      `${modelName} ${PLAIN_H3_PROMPT}: ${item.id ?? item.role} gives "${item.flex ? 'flex' : 'fl2va'}", which is for the Pika workflows. ` +
        'Give an "h3" prompt or a plain one (ai-clips skill, h3.md).',
    );
  }
  if (item.h3 && !quote.resolved.h3 && provider !== 'mock') {
    const pikaForm = quote.resolved.pika === 'fl2va' ? 'fl2va' : quote.resolved.pika ? 'flex' : undefined;
    throw new ValidationError(
      pikaForm
        ? `${modelName} is a Pika model: give "${pikaForm}" for it, not "h3".`
        : `${modelName} takes no h3 prompt: give "prompt" for it.`,
    );
  }
  if (item.operation === 'generateAudio' && item.role.startsWith('audio.voice')) checkSpokenText(item.prompt);
  if (provider === 'comfyui' && VIDEO_OPERATIONS.has(item.operation) && item.negativePrompt) {
    throw new ValidationError(
      'The local video workflows run distilled models at CFG 1, where a negative prompt has no effect. ' +
        'Drop negativePrompt and say what should happen instead, e.g. "her mouth stays closed", "static camera".',
    );
  }
  if (item.audioStartSeconds !== undefined && provider !== 'comfyui' && provider !== 'vast' && provider !== 'mock') {
    throw new ValidationError(
      `audioStartSeconds needs the local lip-sync workflow; ${provider} takes a cut segment. ` +
        'Cut the line with `audio-segment` and drop audioStartSeconds.',
    );
  }
  const { resolved, pricing } = quote;
  if (item.params.workflow !== undefined || item.params.video_model !== undefined) {
    throw new ValidationError(
      `${item.id ?? item.role}: params.${item.params.workflow !== undefined ? 'workflow' : 'video_model'} is gone (ADR 0062). ` +
        'The model comes from model_choice: set it on the shot in storyboard.yaml or in project.yaml.',
    );
  }
  const { options: clip, rest } = takeClipOptions({ ...resolved.params, ...item.params });
  let params = rest;
  if (camera && cameraOnPika && !cameraFromKeyframe) {
    // A benched shot runs the Pika graph as it ships: its LoRA, sampler and steps (ST-242).
    notes.push(
      `camera shot ${camera.slug} · ${provider}/${quote.resolved.catalogId} (${quote.resolved.model}) · ` +
        `Pika as it ships · ${pikaFrames(item.durationSeconds ?? camera.frames / 24)} frames`,
    );
  } else if (camera && !cameraFromKeyframe && resolved.h3Max === true) {
    // The Max graph runs the reference route in its R2V or T2V mode, on the pick's settings (ADR 0077).
    notes.push(
      `camera shot ${camera.slug} · ${provider}/${quote.resolved.catalogId} (${quote.resolved.model}) · ` +
        `speed ${String(params.speed ?? 'as the graph ships')} · ${h3Frames(item.durationSeconds ?? camera.frames / 24)} frames`,
    );
  } else if (camera && !cameraFromKeyframe) {
    // Camera shots run 20 steps without the turbo LoRA, with the reference images at full size (ADR 0072).
    params = { ...params, turbo: false, steps: 20 };
    if (item.operation === 'referenceToVideo') params = { ...params, ref_image_size: 'max' };
    if (params.node_inputs && typeof params.node_inputs === 'object' && !Array.isArray(params.node_inputs)) {
      const nodeInputs = { ...(params.node_inputs as Record<string, unknown>) };
      for (const key of Object.keys(nodeInputs)) {
        if (/^cs[:_](lightning|turbo|steps|ref_image_size)(\.|$)/.test(key)) delete nodeInputs[key];
      }
      params = { ...params, node_inputs: nodeInputs };
    }
    const frames = h3Frames(item.durationSeconds ?? camera.frames / 24);
    notes.push(
      `camera shot ${camera.slug} · ${provider}/${quote.resolved.catalogId} (${quote.resolved.model}) · ` +
        `${String(params.steps)} steps · turbo ${params.turbo === true ? 'on' : 'off'} · ${frames} frames`,
    );
  }
  if (item.control && controlPath) {
    // A control clip on a plain H3 graph runs 20 steps without the turbo LoRA (ADR 0073 decision 5); the Max graph
    // reads the pose in its ControlNet mode and keeps the pick's settings (ADR 0077).
    const max = quote.resolved.h3Max === true;
    if (!max) params = { ...params, turbo: false, steps: 20 };
    if (params.node_inputs && typeof params.node_inputs === 'object' && !Array.isArray(params.node_inputs)) {
      const nodeInputs = { ...(params.node_inputs as Record<string, unknown>) };
      for (const key of Object.keys(nodeInputs)) {
        if (/^cs[:_](lightning|turbo|steps|control_strength|control_video)(\.|$)/i.test(key)) delete nodeInputs[key];
      }
      params = { ...params, node_inputs: nodeInputs };
    }
    const frames = item.durationSeconds !== undefined ? h3Frames(item.durationSeconds) : undefined;
    notes.push(
      `control video ${basename(controlPath)} (${item.control.type}, strength ${item.control.strength}) · ` +
        `${provider}/${quote.resolved.catalogId} (${quote.resolved.model}) · ` +
        (max ? `ControlNet (pose) · speed ${String(params.speed ?? 'as the graph ships')}` : `${String(params.steps)} steps · turbo ${params.turbo === true ? 'on' : 'off'}`) +
        (frames !== undefined ? ` · ${frames} frames` : ''),
    );
  }
  const local = provider === 'comfyui';
  const wan = local && resolved.wan === true;
  // A Pika graph says so in the catalog; the mock and the cloud run none.
  const pika = local && VIDEO_OPERATIONS.has(item.operation) ? resolved.pika : undefined;
  const pikaLipSync = pika === 'ref2va' && item.operation === 'lipSync';
  if (item.operation === 'lipSync' && !pikaLipSync) {
    if (item.flex && provider !== 'mock') {
      throw new ValidationError(
        `"flex" lip-sync prompts need the Pika lip-sync workflow; this item runs ${provider}/${resolved.model}. ` +
          'Pick comfyui / minimax-h3-pika-lipsync as the lip-sync model, or give a plain prompt.',
      );
    }
    if (item.references.length > 2 && provider !== 'mock') {
      throw new ValidationError('lipSync takes a start frame and an optional end frame; only Pika lip-sync takes more references.');
    }
  }
  if (item.fl2va && pika !== 'fl2va' && provider !== 'mock') {
    throw new ValidationError(
      `"fl2va" prompts need the MiniMax H3 + Pika Flex workflow; this item runs ${provider}/${resolved.model}. ` +
        'Give a plain prompt, or pick comfyui / minimax-h3-pika as the video model.',
    );
  }
  // Pika lip-sync takes its length from the vocal segment when the item gives none; so does lip-sync on vast.
  if (pika && item.durationSeconds === undefined && !(pikaLipSync && item.audio)) {
    throw new ValidationError(`${resolved.model} needs durationSeconds; it would fall back to the template's length.`);
  }
  if (plainH3 && item.durationSeconds === undefined && !(item.operation === 'lipSync' && item.audio)) {
    throw new ValidationError(`${resolved.model} needs durationSeconds; it would fall back to the template's length.`);
  }
  // The template renders any length, so the catalog model's limit is the only one: 10 s at 0.9 MP, 15 s in Full HD.
  if (plainH3 && item.durationSeconds !== undefined && resolved.maxDuration && item.durationSeconds > resolved.maxDuration) {
    throw new ValidationError(
      `${item.id ?? item.role}: ${item.durationSeconds} s is longer than ${resolved.label} allows (${resolved.maxDuration} s). ` +
        `Shorten the shot or pick a ${vast ? 'vast ' : ''}model with a longer limit in model_choice.`,
    );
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
  if (item.operation === 'referenceToVideo' || pikaLipSync || (plainH3 && item.operation === 'lipSync')) {
    if (!plainH3 && !item.h3) checkFlexPrompt(item.prompt, references.length);
    if (config.kind) {
      const what = plainH3 ? `${item.operation} on ${modelName}` : pikaLipSync ? 'Pika lip-sync' : 'referenceToVideo';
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

  const guideFrames = item.guideFrames?.map(({ image, atSeconds }) => ({
    image: resolve(image.startsWith('/') ? image : join(projectRoot, image)),
    atSeconds,
  }));
  for (const { image } of guideFrames ?? []) {
    if (!statSync(image, { throwIfNoEntry: false })?.isFile()) {
      throw new ValidationError(`${item.id ?? item.role}: Missing guide frame image: ${image}`);
    }
  }
  if (guideFrames) {
    const frames = h3Frames(item.durationSeconds!);
    const at = guideFrames.map((frame) => h3FrameAt(frame.atSeconds));
    // The clip's frames are 0 to frames - 1: the graph has nothing to anchor a later guide to.
    const beyond = at.findIndex((frame) => frame >= frames);
    if (beyond >= 0) {
      throw new ValidationError(
        `${item.id ?? item.role}: guide frame ${beyond + 1} at ${guideFrames[beyond]!.atSeconds} s lies beyond the clip's ${frames} frames`,
      );
    }
    // One picture per frame: the keyframe holds frame 0, and two guides on one frame would contradict each other.
    at.forEach((frame, index) => {
      const first = at.indexOf(frame);
      if (frame > 0 && first === index) return;
      throw new ValidationError(
        `${item.id ?? item.role}: guide frame ${index + 1} at ${guideFrames[index]!.atSeconds} s falls on frame ${frame}, ` +
          `which ${frame === 0 ? 'the keyframe' : `guide frame ${first + 1}`} anchors`,
      );
    });
    notes.push(`guide frames: Multiframe · keyframe at frame 0, guide frames at frames ${at.join(', ')} · ${frames} frames`);
  }

  // Frame chaining: a Max model continues the clip the item chains from (ST-237).
  let extend: ResolvedItem['extend'];
  if (item.chainClip !== undefined && resolved.h3Max === true) {
    const name = item.id ?? item.role;
    const seconds = item.durationSeconds!;
    if (item.operation !== 'imageToVideo') {
      // The mode reads no end frame and no references, so it would drop what such an item asks for.
      notes.push(`${name}: Extend takes no ${item.operation} item; chained from the last frame`);
    } else if (resolved.maxDuration !== undefined && seconds * 24 + H3_EXTEND_FRAMES > resolved.maxDuration * 24 + 1e-6) {
      notes.push(
        `${name}: ${seconds} s plus the ${H3_EXTEND_FRAMES} frames of Extend exceed ${resolved.maxDuration} s; ` +
          'chained from the last frame',
      );
    } else {
      const video = resolve(projectRoot, item.chainClip);
      if (!statSync(video, { throwIfNoEntry: false })?.isFile()) {
        throw new ValidationError(`${name}: Missing clip to continue: ${video}`);
      }
      let sound: boolean;
      try {
        sound = hasSoundTrack(video);
      } catch {
        throw new ValidationError(`${name}: Cannot read the clip to continue: ${video}`);
      }
      if (sound) {
        extend = { video, frames: h3ExtendFrames(seconds) };
        notes.push(
          `Extend: continues ${relative(projectRoot, video)} · ${extend.frames} frames, ` +
            `the first ${H3_EXTEND_FRAMES} cut off before filing`,
        );
      } else {
        // Some models make silent clips (Wan 2.2), and the next shot may run on a Max model all the same.
        notes.push(`${name}: the clip to continue has no sound, which Extend needs; chained from the last frame`);
      }
    }
  }

  // Local clips: pick LTX or Wan, the render size for draft/final, and the SeedVR2 pass.
  let prompt = item.prompt;
  let restore: ResolvedItem['restore'];
  // Plain MiniMax H3 sizes and times itself like on vast: no LTX sizes, no draft/final, no SeedVR2 pass.
  const localVideo = provider === 'comfyui' && VIDEO_OPERATIONS.has(item.operation) && !plainH3;
  const setOptions = Object.keys(item.params).filter((key) =>
    ['quality', 'seedvr2', 'color_correction', 'turbo'].includes(key),
  );
  if (!localVideo && setOptions.length > 0) {
    notes.push(`${setOptions.join(', ')} ignored: only local clips (comfyui) use them`);
  }
  if (localVideo) {
    const master = config.formats.master;
    const own = Object.fromEntries(
      Object.entries(item.params).filter(([key]) => !['quality', 'seedvr2', 'color_correction', 'turbo'].includes(key)),
    );
    const ownSize = ['width', 'height', 'megapixels'].some((key) => key in own);
    let render: { width: number; height: number };
    if (wan) {
      if (item.operation !== 'imageToVideo') {
        throw new ValidationError(
          `Wan 2.2 is image-to-video only and makes no sound; ${item.operation} needs another model. Pick it in model_choice.`,
        );
      }
      const start = imageSize(references[0]!);
      const size = wanSize(start.width / start.height, clip.quality);
      params = { ...params, width: size.width, height: size.height, turbo: clip.turbo, ...own };
      render = { width: Number(params.width), height: Number(params.height) };
      prompt = replaceCharacterNames(item.prompt, characters);
      notes.push(
        `wan 2.2 · quality ${clip.quality} · turbo ${clip.turbo ? 'on' : 'off'} · ${render.width}x${render.height}` +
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
      notes.push(`${resolved.catalogId} · quality ${clip.quality} · about ${render.width}x${render.height}`);
    }
    if (clip.seedvr2 !== 'off') {
      // The restore pass is the project's video_upscale model; only a local one runs inside a local clip's pass.
      const upscale = quoteOperation('video_upscale', { models, config, ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}) }).resolved;
      if (upscale.provider !== 'comfyui' && upscale.provider !== 'mock') {
        throw new ConfigError(`The SeedVR2 pass runs locally; video_upscale resolved to ${upscale.provider}/${upscale.catalogId}.`);
      }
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

  if (item.h3 && resolved.h3) {
    const kinds = referenceKinds(references);
    // A lip-sync item's driving audio is its <Audio 1>, though it is no entry of `references`.
    if (item.operation === 'lipSync' && item.audio) kinds.audios += 1;
    const seconds = item.durationSeconds ?? exactAudioSeconds;
    // Multiframe runs the reference model: its prompt has the reference form whatever the operation names, and each
    // guide frame is a picture after the keyframe.
    const form = guideFrames ? 'ref' : resolved.h3;
    if (guideFrames) kinds.images += guideFrames.length;
    checkH3Prompt(item.h3, {
      form,
      model: modelName,
      ...(seconds !== undefined ? { seconds } : {}),
      references: kinds,
      ...(guideFrames ? { guideFrames: guideFrames.length } : {}),
    });
    const keyframes = item.operation === 'imageToVideo' || item.operation === 'firstLastFrameToVideo';
    prompt = renderH3Prompt(item.h3, {
      // A continued clip has no keyframe for the alignment line to name.
      ...(plainH3 && keyframes && !extend && resolved.h3 === 'base' && item.durationSeconds !== undefined
        ? { alignment: { lastFrame: item.operation === 'firstLastFrameToVideo', seconds: item.durationSeconds, lastShot: item.h3.shots.length } }
        : {}),
    });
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
    ...(item.control && controlPath
      ? { control: { video: controlPath, type: item.control.type, strength: item.control.strength } }
      : {}),
    ...(guideFrames ? { guideFrames } : {}),
    ...(extend ? { extend } : {}),
    ...(ripple ? { ripple } : {}),
    ...(item.audioStartSeconds !== undefined ? { audioStartSeconds: item.audioStartSeconds } : {}),
    // A local or vast lip-sync workflow sets its clip length from the driving audio, and
    // Higgsfield and Topview pick their clip length from it (fal reads the audio itself).
    durationSeconds: extend
      ? extend.frames / 24
      : (item.durationSeconds ??
        (lengthFromAudio(provider) && item.operation === 'lipSync' && exactAudioSeconds !== undefined
          ? Number(exactAudioSeconds.toFixed(3))
          : undefined)),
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
    ...(item.item.cameraShot ? { cameraShot: item.item.cameraShot } : {}),
    ...(item.control ? { control: item.control } : {}),
    ...(item.guideFrames ? { guideFrames: item.guideFrames } : {}),
    ...(item.extend ? { extendVideo: item.extend.video } : {}),
    ...(item.ripple ? { rippleClip: item.ripple.video, rippleAtSeconds: item.ripple.atSeconds } : {}),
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

/** Marks the cut of Extend's overlap in the cache key; bump the version when the cut changes. */
const EXTEND_CUT_KEY = `extend-cut-v1-${H3_EXTEND_FRAMES}frames`;

/**
 * Cut the overlap off a continued clip before it is cached and filed (ST-237): the Max graph's clip starts with the
 * last frames of the clip it continues, so what stays starts on the frame after them.
 */
function cutOverlap(files: string[]): { files: string[] } {
  const source = files.find((file) => VIDEO_EXTENSIONS.has(extname(file).toLowerCase()));
  // Without a video there is nothing to cut, and an uncut file must not be filed.
  if (!source) throw new Error('Extend produced no video file.');
  const extension = extname(source);
  const destination = join(dirname(source), `${basename(source, extension)}_cut${extension}`);
  cutOpening(source, destination, H3_EXTEND_FRAMES, 24);
  rmSync(source, { force: true });
  return { files: files.map((file) => (file === source ? destination : file)) };
}

/**
 * A Ripple clip off the 17n+5 grid: send a copy filled up to the grid with its last frame (and silence), and cut the
 * result back to the clip's frames before it is cached and filed (ST-244). The copy lies in a temporary folder the
 * caller removes. Returns nothing for a clip on the grid.
 */
function fillRippleClip(
  ripple: NonNullable<ResolvedItem['ripple']>,
  request: GenerationRequest,
): { directory: string; note: string } | undefined {
  const grid = h3Frames(ripple.frames / 24);
  if (grid === ripple.frames) return undefined;
  const directory = mkdtempSync(join(tmpdir(), 'cs-ripple-'));
  const filled = join(directory, `${basename(ripple.video, extname(ripple.video))}-${grid}f.mp4`);
  padToFrames(ripple.video, filled, grid, 24, hasSoundTrack(ripple.video));
  request.rippleClip = filled;
  request.postProcessKey = `ripple-cut-v1-${ripple.frames}frames`;
  request.postProcess = (files) => {
    const source = files.find((file) => VIDEO_EXTENSIONS.has(extname(file).toLowerCase()));
    if (!source) throw new Error('Ripple produced no video file.');
    const extension = extname(source);
    const destination = join(dirname(source), `${basename(source, extension)}_cut${extension}`);
    keepFirstFrames(source, destination, ripple.frames, 24);
    rmSync(source, { force: true });
    return { files: files.map((file) => (file === source ? destination : file)) };
  };
  return { directory, note: `Ripple: ${ripple.frames} frames filled to ${grid} for the Ripple Clip, cut back after` };
}

/** The log line of a ramped crash zoom's window. */
function rampLogNote(slug: string, window: readonly [number, number], factor: number): string {
  return `${slug}: zoom window ${window[0]}-${window[1]} frames, sped up ${factor}x to ${TARGET_ZOOM_FRAMES} frames`;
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
    const camera = item.item.cameraShot === undefined ? undefined : cameraShotBySlug(item.item.cameraShot);
    if (camera?.crashZoom) {
      const slug = camera.slug;
      request.postProcessKey = CRASH_ZOOM_POST_PROCESS_KEY;
      request.postProcess = async (files) => {
        const source = files.find((file) => VIDEO_EXTENSIONS.has(extname(file).toLowerCase()));
        if (!source) return undefined;
        const extension = extname(source) || '.mp4';
        const destination = join(dirname(source), `${basename(source, extension)}_ramped${extension}`);
        const ramped = snapClip(source, destination);
        if (!ramped.ramped) {
          const note =
            ramped.reason === 'already-short' && ramped.window
              ? `${slug}: zoom window ${ramped.window[0]}-${ramped.window[1]} is already short, clip left as rendered`
              : `${slug}: no zoom window found, clip left as rendered`;
          item.notes = [...(item.notes ?? []), note];
          log(note);
          return undefined;
        }
        const note = rampLogNote(slug, ramped.window!, ramped.factor!);
        item.notes = [...(item.notes ?? []), note];
        log(note);
        await rm(source, { force: true });
        return {
          files: files.map((file) => (file === source ? ramped.file : file)),
          zoomWindow: ramped.window!,
          zoomFactor: ramped.factor!,
        };
      };
    }
    if (item.extend) {
      request.postProcessKey = EXTEND_CUT_KEY;
      request.postProcess = cutOverlap;
    }
    const filled = item.ripple ? fillRippleClip(item.ripple, request) : undefined;
    if (filled) log(`[${index + 1}/${resolved.length}] ${item.item.role}: ${filled.note}`);
    for (const note of item.notes ?? []) log(`[${index + 1}/${resolved.length}] ${item.item.role}: ${note} · seed ${request.seed ?? 'auto'}`);
    let result: Awaited<ReturnType<typeof runner.run>>;
    try {
      result = await runner.run(request);
    } finally {
      if (filled) await rm(filled.directory, { recursive: true, force: true });
    }
    if (result.cached && camera?.crashZoom && result.zoomWindow && result.zoomFactor !== undefined) {
      const note = rampLogNote(camera.slug, result.zoomWindow, result.zoomFactor);
      item.notes = [...(item.notes ?? []), note];
      log(note);
    }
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
