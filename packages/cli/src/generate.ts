import { existsSync } from 'node:fs';
import { copyFile, readFile, readdir, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import {
  ConfigError,
  Fl2vaPromptSchema,
  FlexPromptSchema,
  H3PromptSchema,
  checkH3Prompt,
  isLoopbackHost,
  telaSettings,
  CLIP_EDITS,
  CONTROL_TYPES,
  TELA_CONTROL_SET,
  REFMOD_RETENTIONS,
  REFMOD_SUBJECTS,
  renderH3Prompt,
  REF2VA_LIMITS,
  ValidationError,
  assertAffordable,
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
  GenerationRunner,
  clipDurationSeconds,
  createProvider,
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
import { boxMask, type Box } from './image-ops.js';
import { GpuHandover, isLocalProvider, withGpuHandover } from './gpu-handover.js';
import {
  TelaBatch,
  bakeParams,
  bakePrompt,
  referenceKinds,
  resolveControl,
  resolveTelaItem,
  telaRunOrder,
  telaStartKey,
  type TelaBatchDeps,
  type TelaNeeds,
} from './tela-generation.js';

/** One **Reference Module** an item lists: the images of one subject, baked once (ST-187, ST-188). */
export const ReferenceModuleSchema = z
  .object({
    images: z.array(z.string().min(1)).min(1).max(9),
    subject: z.enum(REFMOD_SUBJECTS),
    description: z.string().min(1).optional(),
  })
  .strict();
export type ReferenceModule = z.infer<typeof ReferenceModuleSchema>;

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
      'bakeReference',
      'editVideo',
      'extendVideo',
      'dubVideo',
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
    /**
     * A plain MiniMax H3 model (tela, vast): the structured **H3 Prompt** in its base or reference form, checked and
     * rendered into `prompt` (see core/h3.ts, ST-186).
     */
    h3: H3PromptSchema.optional(),
    /**
     * referenceToVideo on tela: the **Reference Modules** of recurring subjects, baked once and passed by name (ST-188).
     * Their images take no `<Picture N>` number.
     */
    modules: z.array(ReferenceModuleSchema).min(1).optional(),
    /** bakeReference: what the images show (ST-187). */
    subject: z.enum(REFMOD_SUBJECTS).optional(),
    /** bakeReference: a short description baked into the module. */
    description: z.string().min(1).optional(),
    /** bakeReference: how much of the subject a clip keeps; default fully_preserved. */
    retention: z.enum(REFMOD_RETENTIONS).optional(),
    /** editVideo, extendVideo, dubVideo (tela): the clip or footage of this project to work on; it is never changed. */
    source: z.string().min(1).optional(),
    /** editVideo: how the clip is edited (ST-192, ST-193). */
    edit: z.enum(CLIP_EDITS).optional(),
    /** editVideo mask and face_fix: a box as fractions of the frame, drawn into a mask. */
    box: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), width: z.number().gt(0).max(1), height: z.number().gt(0).max(1) }).strict().optional(),
    /** editVideo mask and face_fix: a mask file instead of a box, an image or a clip; white is edited. */
    mask: z.string().min(1).optional(),
    /** editVideo prompt, mask and face_fix: how far the edit may move away from the source (0.05 to 0.95). */
    strength: z.number().optional(),
    /** editVideo keyframes: edited stills of the source and the second each belongs to. */
    frames: z.array(z.object({ image: z.string().min(1), seconds: z.number().min(0) }).strict()).min(1).max(4).optional(),
    /** A clip generation on a model that takes a control video: the clip that steers its motion or layout (ST-196). */
    control: z.object({ video: z.string().min(1), type: z.enum(CONTROL_TYPES), strength: z.number().min(0).max(1).optional() }).strict().optional(),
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
  .refine((item) => item.operation !== 'bakeReference' || item.subject !== undefined, {
    message: 'bakeReference needs "subject": character, character_state or set.',
  })
  .refine((item) => item.operation === 'bakeReference' || (item.subject === undefined && item.retention === undefined && item.description === undefined), {
    message: '"subject", "description" and "retention" are fields of a bakeReference item.',
  })
  .refine((item) => item.modules === undefined || item.operation === 'referenceToVideo', {
    message: '"modules" are for referenceToVideo on tela.',
  })
  .refine((item) => (item.operation === 'editVideo' || item.operation === 'extendVideo' || item.operation === 'dubVideo') === (item.source !== undefined), {
    message: '"source" is the clip of an editVideo, extendVideo or dubVideo item, and they all need it.',
  })
  .refine((item) => (item.operation === 'editVideo') === (item.edit !== undefined), {
    message: '"edit" (prompt, mask, face_fix, swap or keyframes) is the form of an editVideo item, which needs it.',
  })
  .refine(
    (item) =>
      item.operation === 'editVideo' || (item.box === undefined && item.mask === undefined && item.strength === undefined && item.frames === undefined),
    { message: '"box", "mask", "strength" and "frames" are fields of an editVideo item.' },
  )
  .refine((item) => item.control === undefined || ['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo'].includes(item.operation), {
    message: '"control" is for textToVideo, imageToVideo, firstLastFrameToVideo and referenceToVideo items.',
  })
  .refine((item) => item.operation !== 'extendVideo' || item.durationSeconds !== undefined, {
    message: 'extendVideo needs durationSeconds: how many seconds are added.',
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
      [item.prompt, item.flex, item.fl2va, item.h3].filter((value) => value !== undefined).length ===
      (item.operation === 'bakeReference' ? 0 : 1),
    { message: 'Give exactly one of "prompt", "flex", "fl2va", or "h3" (a bakeReference item gives none).' },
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
  .refine((item) => item.operation !== 'referenceToVideo' || item.references.length >= 1 || item.modules !== undefined, {
    message: 'referenceToVideo needs at least one reference (<Picture 1> first) or a module.',
  })
  .refine((item) => item.operation !== 'referenceToVideo' || item.audio === undefined, {
    message: 'referenceToVideo takes its audio references in "references" (tela) or none (Pika): not in "audio".',
  })
  .transform((item) => ({
    ...item,
    prompt:
      item.prompt ??
      (item.flex
        ? renderFlexPrompt(item.flex)
        : item.h3
          ? renderH3Prompt(item.h3)
          : item.operation === 'bakeReference'
            ? bakePrompt(item.subject!, item.description)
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

/** Why a vast item cannot take a Pika prompt (feature vast-gpu, ADR 0059; the h3 form since ST-186). */
export const VAST_PLAIN_PROMPT = 'vast runs plain MiniMax H3';

const VIDEO_OPERATIONS = new Set(['textToVideo', 'imageToVideo', 'firstLastFrameToVideo', 'referenceToVideo', 'lipSync']);
/** The operations that work on a clip that exists (tela only). */
const CLIP_OPERATIONS_ON_SOURCE = new Set(['editVideo', 'extendVideo', 'dubVideo']);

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
  /**
   * The restore pass after a clip: SeedVR2 after a final local clip, or on tela the upscale an item asks for (ST-191),
   * on the provider of the project's `video_upscale` model.
   */
  restore?: {
    mode: 'restore' | 'upscale';
    scale: number;
    colorCorrection: string;
    model: string;
    params: Record<string, unknown>;
    provider?: ProviderKind;
    /** On tela: the model sets and start settings of the upscaler. */
    tela?: TelaNeeds;
  };
  /** On tela: the model sets the item needs and the server's start settings (ST-185). */
  tela?: TelaNeeds;
  /** editVideo mask or face_fix with a box: the mask is drawn into the project before the item runs (ST-192). */
  editMask?: { box: Box; size: { width: number; height: number } };
  /** referenceToVideo on the Tela of this computer: the modules to bake before the clip, images as absolute paths. */
  modules?: ReferenceModule[];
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
  /** The storyboard shots that are lip-sync shots: a dub does not move mouths (ST-195). */
  lipSyncShots?: string[];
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
    ...(project.storyboard ? { lipSyncShots: project.storyboard.shots.filter((shot) => shot.lipSync).map((shot) => shot.id) } : {}),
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

function resolveItem(
  item: z.infer<typeof BatchItemSchema>,
  config: BatchConfig,
  models: Awaited<ReturnType<typeof loadModelsConfig>>,
  projectRoot: string,
  providerOverride?: ProviderKind,
  characters: { id: string; name: string; description: string }[] = [],
  lipsyncOverride?: LipSyncProviderKind,
  shots: Record<string, ModelChoice> = {},
  context: { telaLocal?: () => boolean; lipSyncShots?: readonly string[] } = {},
): ResolvedItem {
  const forced = itemOverride(item, providerOverride, lipsyncOverride);
  const quote = quoteOperation(operationOfItem(item.operation, item.role), {
    models,
    config,
    ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}),
    ...(forced ? { provider: forced } : {}),
  });
  const provider = quote.provider;
  const vast = provider === 'vast';
  const tela = provider === 'tela';
  const modelName = `${provider}/${quote.resolved.catalogId}`;
  if (vast && (item.flex || item.fl2va)) {
    throw new ValidationError(
      `${VAST_PLAIN_PROMPT}: ${item.id ?? item.role} gives "${item.flex ? 'flex' : 'fl2va'}", which is for the Pika workflows. ` +
        'Give an "h3" prompt or a plain one (ai-clips skill, h3.md).',
    );
  }
  if (tela && (item.flex || item.fl2va)) {
    throw new ValidationError(
      `${modelName} takes a plain prompt or an "h3" prompt; "${item.flex ? 'flex' : 'fl2va'}" is for the Pika workflows of ComfyUI.`,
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
  if (item.operation === 'bakeReference' && provider !== 'tela' && provider !== 'mock') {
    throw new ValidationError(`bakeReference runs on tela; this item resolves to ${modelName}. Pick a tela model for reference_to_video.`);
  }
  if (item.operation === 'generateAudio' && item.role.startsWith('audio.voice')) checkSpokenText(item.prompt);
  if ((provider === 'comfyui' || tela) && VIDEO_OPERATIONS.has(item.operation) && item.negativePrompt) {
    throw new ValidationError(
      'The local video workflows run distilled models at CFG 1, where a negative prompt has no effect. ' +
        'Drop negativePrompt and say what should happen instead, e.g. "her mouth stays closed", "static camera".',
    );
  }
  if (item.audioStartSeconds !== undefined && provider !== 'comfyui' && provider !== 'vast' && provider !== 'tela' && provider !== 'mock') {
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
  if (vast && item.durationSeconds === undefined && !(item.operation === 'lipSync' && item.audio)) {
    throw new ValidationError(`${resolved.model} needs durationSeconds; it would fall back to the template's length.`);
  }
  // The template renders any length, so the catalog model's limit is the only one: 10 s at 0.9 MP, 15 s in Full HD.
  if (vast && item.durationSeconds !== undefined && resolved.maxDuration && item.durationSeconds > resolved.maxDuration) {
    throw new ValidationError(
      `${item.id ?? item.role}: ${item.durationSeconds} s is longer than ${resolved.label} allows (${resolved.maxDuration} s). ` +
        'Shorten the shot or pick a vast model with a longer limit in model_choice.',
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
    !tela &&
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

  // MiniMax H3 reference-to-video renders 16:9 or 9:16, on the local Pika graph and on vast alike; tela keeps the
  // references' own aspect and sizes the clip from the master (ST-188).
  if (!tela && (item.operation === 'referenceToVideo' || pikaLipSync || (vast && item.operation === 'lipSync'))) {
    if (references.length > REF2VA_LIMITS.images) {
      throw new ValidationError(`referenceToVideo needs 1 to ${REF2VA_LIMITS.images} reference images (<Picture 1> first).`);
    }
    if (item.modules) throw new ValidationError(`"modules" are baked by Tela; this item runs ${modelName}.`);
    if (!vast && !item.h3) checkFlexPrompt(item.prompt, references.length);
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

  let telaPart: Pick<ResolvedItem, 'tela' | 'modules'> = {};
  let finalReferences = references;
  let telaDuration: number | undefined;
  let editMask: ResolvedItem['editMask'];
  const control = item.control
    ? resolveControl({ item, modelName, supported: resolved.control === true, projectRoot, seconds: item.durationSeconds })
    : undefined;
  if (tela) {
    const part = resolveTelaItem({
      item,
      resolved,
      modelName,
      params,
      references,
      exactAudioSeconds,
      master: config.formats.master,
      projectRoot,
      local: context.telaLocal?.() ?? true,
      upscale: () => quoteOperation('video_upscale', { models, config, ...(item.shot ? { shot: { id: item.shot, choice: shots[item.shot] } } : {}) }).resolved,
      lipSyncShot: item.shot !== undefined && (context.lipSyncShots ?? []).includes(item.shot),
    });
    telaDuration = part.durationSeconds;
    editMask = part.editMask;
    params = part.params;
    finalReferences = part.references;
    restore = part.restore;
    notes.push(...part.notes);
    telaPart = { tela: part.tela, ...(part.modules ? { modules: part.modules } : {}) };
    if (control && telaPart.tela) {
      // The control clip is the last reference; the patch is a model set of its own (ST-196).
      params = { ...params, control: control.params };
      finalReferences = [...finalReferences, control.path];
      telaPart.tela = { ...telaPart.tela, requires: [...telaPart.tela.requires, TELA_CONTROL_SET] };
      notes.push(control.note);
    }
  }
  if (item.h3 && resolved.h3) {
    const kinds = referenceKinds(finalReferences);
    // A lip-sync item's driving audio is its <Audio 1>, though it is no entry of `references`.
    if (item.operation === 'lipSync' && item.audio) kinds.audios += 1;
    const seconds = item.durationSeconds ?? exactAudioSeconds;
    checkH3Prompt(item.h3, {
      form: resolved.h3,
      model: modelName,
      ...(seconds !== undefined ? { seconds } : {}),
      references: kinds,
      unlabelledKeyframes: tela,
    });
    const keyframes = item.operation === 'imageToVideo' || item.operation === 'firstLastFrameToVideo';
    prompt = renderH3Prompt(item.h3, {
      ...(vast && keyframes && resolved.h3 === 'base' && item.durationSeconds !== undefined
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
    references: finalReferences,
    audio,
    prompt,
    notes,
    ...telaPart,
    ...(localVideo ? { clip } : {}),
    ...(restore ? { restore } : {}),
    ...(editMask ? { editMask } : {}),
    ...(item.audioStartSeconds !== undefined ? { audioStartSeconds: item.audioStartSeconds } : {}),
    // A local or vast lip-sync workflow sets its clip length from the driving audio, and
    // Higgsfield and Topview pick their clip length from it (fal reads the audio itself).
    durationSeconds:
      telaDuration ??
      item.durationSeconds ??
      (lengthFromAudio(provider) && item.operation === 'lipSync' && exactAudioSeconds !== undefined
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
  /**
   * The GPU Handover between the local providers before a generation (ST-184). Default: on with the real providers,
   * off with a `providerFactory` (a fake or another server), which turns it on itself when it runs on this GPU.
   */
  gpuHandover?: boolean;
  /** The handover itself, e.g. with fakes behind it; default one for the workspace when `gpuHandover` is on. */
  handover?: GpuHandover;
  /** Print the per-item and summary lines; default true. */
  log?: boolean;
  /** The tela provider's environment, server processes and local binary; default the real ones (ST-185). */
  tela?: TelaBatchDeps;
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
  // Whether the Tela of TELA_URL runs on this computer: it bakes modules and holds the model files (ST-187, ST-188).
  const telaLocal = () => {
    try {
      return isLoopbackHost(new URL(telaSettings(options.tela?.env ?? process.env).url).hostname);
    } catch {
      return true;
    }
  };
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
      { telaLocal, ...(project.lipSyncShots ? { lipSyncShots: project.lipSyncShots } : {}) },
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
  // One GPU, two local providers: the other one frees its memory before a generation (ST-184).
  const handover =
    (options.gpuHandover ?? !options.providerFactory) && resolved.some((item) => isLocalProvider(item.provider))
      ? (options.handover ?? new GpuHandover(repoRoot()))
      : undefined;
  // Tela: its files, its server and its version are checked before anything is generated (ST-185).
  const telaNeeds: TelaNeeds[] = [
    ...resolved.flatMap((item) => (item.tela ? [item.tela] : [])),
    ...resolved.flatMap((item) => (item.restore?.tela ? [item.restore.tela] : [])),
  ];
  const telaBatch = telaNeeds.length > 0 && (!options.providerFactory || options.tela) ? new TelaBatch(options.tela?.root ?? repoRoot(), {
          log,
          ...(handover ? { beforeStart: () => handover.before('tela') } : {}),
          ...options.tela,
        }) : undefined;
  const providers = new Set([...resolved.map((item) => item.provider), ...resolved.flatMap((item) => (item.restore?.provider ? [item.restore.provider] : []))]);
  for (const provider of providers) {
    const adapter = provider === 'tela' && telaBatch ? telaBatch.provider() : (options.providerFactory ?? createProvider)(provider);
    runners.set(
      provider,
      new GenerationRunner({
        provider: handover && isLocalProvider(provider) ? withGpuHandover(adapter, provider, handover) : adapter,
        cacheDir,
        manifestPath: project.paths.manifest,
        ...(options.cacheKey ? { cacheKey: options.cacheKey } : {}),
      }),
    );
  }

  await telaBatch?.preflight(telaNeeds);

  const results: BatchRunResult[] = [];
  let actualSpend = 0;
  let cacheHits = 0;
  // Tela items run grouped by their start settings: a change of checkpoint costs minutes (HS-299).
  const order = telaRunOrder(resolved.map((item) => (item.tela?.server ? telaStartKey(item.tela.start) : undefined)));
  for (const index of order) {
    const item = resolved[index]!;
    const runner = runners.get(item.provider);
    if (!runner) throw new ConfigError(`No generation runner for provider "${item.provider}".`);
    const outputDir = join(project.paths.assets, item.item.role.replaceAll('.', '/'));
    await ensureDir(outputDir);
    const request = toRequest(item, project.config.formats.master, outputDir, project.paths.root);
    if (item.editMask) {
      // The box of an edit becomes a mask of the source's size; its content is part of the cache key as the second reference (ST-192).
      const { box, size } = item.editMask;
      const mask = await boxMask(size, box, join(project.paths.assets, 'masks', `edit-${box.x}_${box.y}_${box.width}x${box.height}-${size.width}x${size.height}.png`));
      request.references = [request.references![0]!, mask, ...request.references!.slice(1)];
    }
    for (const note of item.notes ?? []) log(`[${index + 1}/${resolved.length}] ${item.item.role}: ${note} · seed ${request.seed ?? 'auto'}`);
    if (item.modules?.length && telaBatch) {
      // Each module is baked once per set of images (a cache hit after that) and passed by name (ST-188).
      const names: string[] = [];
      for (const module of item.modules) {
        const bake = await runner.run({
          operation: 'bakeReference',
          role: 'reference.module',
          model: item.model,
          prompt: bakePrompt(module.subject, module.description),
          references: module.images,
          params: bakeParams(module.subject, 'fully_preserved', module.description),
          outputDir: join(project.paths.assets, 'reference', 'module'),
          projectDir: project.paths.root,
          estimatedCostUsd: 0,
        });
        names.push(await telaBatch.placeRefmod(bake.files[0]!, bake.hash));
      }
      request.params = { ...request.params, refmods: names };
      log(`[${index + 1}/${resolved.length}] ${item.item.role}: reference module(s) ${names.join(', ')}`);
    }
    const result = await runner.run(request);
    if (item.item.operation === 'bakeReference' && telaBatch) {
      const name = await telaBatch.placeRefmod(result.files[0]!, result.hash);
      log(`[${index + 1}/${resolved.length}] ${item.item.role}: reference module ${name} in ${telaBatch.refmodPath(result.hash)}`);
    }
    let upscaled: string | undefined;
    if (item.restore) {
      const restoreRunner = runners.get(item.restore.provider ?? item.provider)!;
      try {
        upscaled = await restoreClip(restoreRunner, item, result, outputDir, project.paths.root);
      } catch (error) {
        // On tela the clip stays filed when its restore pass fails (ST-191); the item still fails with the reason.
        if (item.restore.provider !== 'tela' || !item.item.out || !result.files[0] || !(error instanceof Error)) throw error;
        const out = resolveOut(project.paths.root, item.item.out, project.paths.series);
        await ensureDir(dirname(out));
        await copyFile(result.files[0], out);
        error.message = `The restore pass failed; the clip is filed at ${item.item.out} without it: ${error.message}`;
        throw error;
      }
      log(
        `[${index + 1}/${resolved.length}] ${item.item.role}: ${item.restore.provider === 'tela' ? 'tela' : 'seedvr2'} ${item.restore.mode} x${item.restore.scale}, ` +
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
    results[index] = { resolved: item, result, ...(upscaled ? { upscaled } : {}), ...(out ? { out } : {}) };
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
    prompt: restore.provider === 'tela' ? `tela ${restore.mode} x${restore.scale}` : `SeedVR2 ${restore.mode}`,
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
