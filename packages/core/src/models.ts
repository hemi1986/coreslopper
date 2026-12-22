import { ConfigError } from './errors.js';
import { boardProviders, type ProviderFacts } from './provider-table.js';
import {
  MODEL_GROUP_OPERATIONS,
  MODEL_GROUPS,
  MODEL_OPERATIONS,
  settingValueProblem,
  type CatalogOperation,
  type CatalogSetting,
  type LipSyncProviderKind,
  type ModelChoice,
  type ModelGroup,
  type ModelOperation,
  type ModelPricing,
  type ModelSettingValue,
  type ModelsConfig,
  type ProjectConfig,
  type ProviderKind,
  type VideoProviderKind,
} from './schema.js';

export { MODEL_GROUP_OPERATIONS, MODEL_GROUPS, MODEL_OPERATIONS, type ModelGroup, type ModelOperation };

/**
 * The model catalog (ADR 0062). A catalog model is what the user picks – a provider and a model – and it lists the
 * operations it does. Every generation names one operation; `resolveOperation` is the one rule that turns the
 * project's and the shot's `model_choice` into the provider, slug, params, price, and length limit it runs with.
 */

/** The local provider every operation falls back to when the chosen provider has no model for it. */
export const LOCAL_PROVIDER = 'comfyui';

/** The operation a group's model is named after: the one the board shows first and the group default is judged by. */
export const GROUP_PRIMARY: Record<ModelGroup, ModelOperation> = {
  image: 'text_to_image',
  video: 'image_to_video',
  lipsync: 'lipsync',
  audio: 'voice',
};

/** The group an operation belongs to. */
export function groupOfOperation(operation: ModelOperation): ModelGroup {
  return MODEL_GROUPS.find((group) => (MODEL_GROUP_OPERATIONS[group] as readonly string[]).includes(operation))!;
}

export function isModelOperation(value: string): value is ModelOperation {
  return (MODEL_OPERATIONS as readonly string[]).includes(value);
}

/**
 * The catalog operation of a batch item, from its generation operation and its role name. A role is only a name for
 * what the item is for (a keyframe, a character sheet, a voice); it never picks a model (ADR 0062).
 */
export function operationOfItem(operation: string, role: string): ModelOperation {
  switch (operation) {
    case 'generateImage':
      return 'text_to_image';
    case 'editImage':
      if (role === 'image.background_removal') return 'background_removal';
      if (role === 'image.character_sheet') return 'character_sheet';
      return 'image_edit';
    case 'textToVideo':
      return 'text_to_video';
    case 'imageToVideo':
      return 'image_to_video';
    case 'firstLastFrameToVideo':
      return 'first_last_frame';
    case 'referenceToVideo':
      return 'reference_to_video';
    case 'lipSync':
      return 'lipsync';
    case 'upscaleVideo':
      return 'video_upscale';
    case 'rippleVideo':
      return 'video_ripple';
    case 'generateAudio':
      if (role === 'audio.music') return 'music';
      if (role === 'audio.sfx') return 'sfx';
      if (role === 'audio.voice_design') return 'voice_design';
      if (role === 'audio.voice') return 'voice';
      throw new ConfigError(`generateAudio needs the role audio.voice, audio.voice_design, audio.sfx, or audio.music, not "${role}".`);
    default:
      throw new ConfigError(`Unknown generation operation "${operation}".`);
  }
}

/** The catalog operation a role name stands for when no item says more: `image.keyframe` is a text-to-image, … */
export function operationOfRole(role: string): ModelOperation | undefined {
  if (role === 'image.keyframe' || role === 'image.keyframe.budget') return 'text_to_image';
  if (role === 'image.edit') return 'image_edit';
  if (role === 'image.character_sheet') return 'character_sheet';
  if (role === 'image.background_removal') return 'background_removal';
  if (role.startsWith('video.image_to_video') || role === 'video.premium.veo' || role === 'video.wan') return 'image_to_video';
  if (role === 'video.first_last_frame') return 'first_last_frame';
  if (role === 'video.text_to_video') return 'text_to_video';
  if (role === 'video.reference_to_video') return 'reference_to_video';
  if (role === 'video.upscale') return 'video_upscale';
  if (role === 'video.ripple') return 'video_ripple';
  if (role === 'video.lipsync') return 'lipsync';
  if (role === 'audio.music') return 'music';
  if (role === 'audio.sfx') return 'sfx';
  if (role === 'audio.voice') return 'voice';
  if (role === 'audio.voice_design') return 'voice_design';
  return undefined;
}

/**
 * The lip-sync provider a project gets when `providers.lipsync` is not set: its video provider, except
 * Topview, whose Avatar 4 needs separate OpenAPI credentials (TOPVIEW_UID, TOPVIEW_OPENAPI_KEY) and so
 * stays on fal unless the project opts in. A ComfyUI project lip-syncs locally (ADR 0053), and so does a
 * vast project: lip-sync on the rental is opt-in with `providers.lipsync: vast` (ADR 0059).
 */
export function defaultLipSyncProvider(video: VideoProviderKind): LipSyncProviderKind {
  if (video === 'topview') return 'fal';
  if (video === 'vast') return 'comfyui';
  return video;
}

/** The provider a group runs on in a project: `providers.<group>`, with the lip-sync and audio defaults. */
export function groupProvider(config: Pick<ProjectConfig, 'providers'>, group: ModelGroup): ProviderKind {
  if (group === 'lipsync') return config.providers.lipsync ?? defaultLipSyncProvider(config.providers.video);
  if (group === 'audio') return config.providers.audio ?? 'comfyui';
  if (group === 'video') return config.providers.video;
  return config.providers.image;
}

/** The provider a role name's group uses in a project. */
export function providerForRole(config: Pick<ProjectConfig, 'providers'>, role: string): ProviderKind {
  const operation = operationOfRole(role);
  if (operation) return groupProvider(config, groupOfOperation(operation));
  if (role.startsWith('audio.')) return groupProvider(config, 'audio');
  if (role.startsWith('video.')) return groupProvider(config, 'video');
  return groupProvider(config, 'image');
}

// ------------------------------------------------------------ the catalog

/** A model the user picks: a provider, an id, the name the board shows, and the operations it does. */
export interface CatalogModel {
  provider: string;
  id: string;
  label: string;
  /** Time and size at a glance, shown beside the label in the board wizard. */
  hint?: string;
  /** Internal variant chosen by an item field, never offered as a user pick. */
  hidden?: boolean;
  /** What a pick of this model may set: speed or LoRA, megapixels, upscale, … (ADR 0077). */
  settings?: Record<string, CatalogSetting>;
  /** Named sets of the settings; one is the default. */
  presets?: Record<string, CatalogPreset>;
  /** Earlier catalog ids, each read as this model with one of its presets. */
  aliases?: Record<string, string>;
  operations: Partial<Record<ModelOperation, CatalogOperation>>;
}

/** A named set of a catalog model's settings. */
export interface CatalogPreset {
  label: string;
  hint?: string;
  default?: boolean;
  params: Record<string, ModelSettingValue>;
  notes?: string;
}

/** The preset a pick of a model without one runs on. */
export function defaultPreset(model: CatalogModel): string | undefined {
  return Object.entries(model.presets ?? {}).find(([, preset]) => preset.default)?.[0];
}

export interface ModelCatalog {
  models: CatalogModel[];
}

function copyModel(model: CatalogModel, provider = model.provider): CatalogModel {
  return {
    provider,
    id: model.id,
    label: model.label,
    ...(model.hint ? { hint: model.hint } : {}),
    ...(model.hidden ? { hidden: true } : {}),
    ...(model.settings ? { settings: structuredClone(model.settings) } : {}),
    ...(model.presets ? { presets: structuredClone(model.presets) } : {}),
    ...(model.aliases ? { aliases: { ...model.aliases } } : {}),
    operations: Object.fromEntries(
      Object.entries(model.operations).filter(([, entry]) => entry !== undefined).map(([operation, entry]) => [operation, { ...entry!, params: { ...entry!.params } }]),
    ) as CatalogModel['operations'],
  };
}

/**
 * The catalog of `config/models.yaml`, plus the mock: it offers the fal and the local models (offline, at no cost)
 * and defaults to fal's model of an operation, else to the local one, so every operation runs in CI.
 */
export function modelCatalog(models: Pick<ModelsConfig, 'catalog'>): ModelCatalog {
  const real = models.catalog.map((model) => copyModel(model as CatalogModel));
  const mock = real.filter((model) => model.provider === 'fal' || model.provider === LOCAL_PROVIDER).map((model) => copyModel(model, 'mock'));
  const hasFalDefault = (operation: ModelOperation) => real.some((model) => model.provider === 'fal' && model.operations[operation]?.default);
  for (const model of mock) {
    const source = real.find((candidate) => candidate.id === model.id && (candidate.provider === 'fal' || candidate.provider === LOCAL_PROVIDER))!;
    for (const [operation, entry] of Object.entries(model.operations) as [ModelOperation, CatalogOperation][]) {
      entry.default = source.provider === 'fal' ? entry.default === true : entry.default === true && !hasFalDefault(operation);
    }
  }
  return { models: [...real, ...mock] };
}

/** Every provider the catalog lists a model of, in file order. */
export function catalogProviders(catalog: ModelCatalog): string[] {
  return [...new Set(catalog.models.map((model) => model.provider))];
}

/** The models of a provider that do at least one operation of a group, the group default first. */
export function groupModels(catalog: ModelCatalog, group: ModelGroup, provider: string): CatalogModel[] {
  const operations = MODEL_GROUP_OPERATIONS[group] as readonly ModelOperation[];
  const models = catalog.models.filter(
    (model) => model.provider === provider && !model.hidden && operations.some((operation) => model.operations[operation]),
  );
  const preset = groupDefault(catalog, group, provider);
  return preset ? [preset, ...models.filter((model) => model !== preset)] : models;
}

/** The providers that offer a model for an operation, in file order. */
export function providersFor(catalog: ModelCatalog, operation: ModelOperation): string[] {
  return catalogProviders(catalog).filter((provider) =>
    catalog.models.some((model) => model.provider === provider && !model.hidden && model.operations[operation]),
  );
}

/** The model a provider runs an operation on when nothing picks another (`default: true`). */
export function defaultModelAt(catalog: ModelCatalog, provider: string, operation: ModelOperation): CatalogModel | undefined {
  return catalog.models.find((model) => model.provider === provider && !model.hidden && model.operations[operation]?.default);
}

/** The model the board preselects for a group at a provider: the default of the group's primary operation, else of any. */
export function groupDefault(catalog: ModelCatalog, group: ModelGroup, provider: string): CatalogModel | undefined {
  const primary = defaultModelAt(catalog, provider, GROUP_PRIMARY[group]);
  if (primary) return primary;
  for (const operation of MODEL_GROUP_OPERATIONS[group] as readonly ModelOperation[]) {
    const model = defaultModelAt(catalog, provider, operation);
    if (model) return model;
  }
  return undefined;
}

/**
 * The catalog model a pick names, and the preset its name stands for: by its id; by an earlier id of it (`aliases`),
 * which names one of its presets; or – for picks written before ADR 0062 – by a slug or workflow one of its
 * operations sends (preferring a model that sends it for `operation`). Undefined when the provider has none.
 */
export function findCatalogPick(
  catalog: ModelCatalog,
  provider: string,
  model: string,
  operation?: ModelOperation,
): { model: CatalogModel; preset?: string } | undefined {
  const own = catalog.models.filter((candidate) => candidate.provider === provider);
  const byId = own.find((candidate) => candidate.id === model);
  if (byId) return { model: byId };
  const byAlias = own.find((candidate) => candidate.aliases?.[model] !== undefined);
  if (byAlias) return { model: byAlias, preset: byAlias.aliases![model]! };
  const bySlug = own.filter((candidate) => Object.values(candidate.operations).some((entry) => entry?.model === model));
  const found = (operation ? bySlug.find((candidate) => candidate.operations[operation]?.model === model) : undefined) ?? bySlug[0];
  return found ? { model: found } : undefined;
}

/** The catalog model a pick names (`findCatalogPick` without the preset). */
export function findCatalogModel(
  catalog: ModelCatalog,
  provider: string,
  model: string,
  operation?: ModelOperation,
): CatalogModel | undefined {
  return findCatalogPick(catalog, provider, model, operation)?.model;
}

/** A pick of a model choice: a provider and a catalog model id, and for a model with settings a preset and settings. */
export interface ModelPick {
  provider: string;
  model: string;
  preset?: string;
  settings?: Record<string, ModelSettingValue>;
}

/** Why a pick's preset or settings do not fit its catalog model, or undefined when they do. */
export function pickSettingsProblem(model: CatalogModel, pick: Pick<ModelPick, 'preset' | 'settings'>): string | undefined {
  const name = `${model.provider}/${model.id}`;
  const presets = Object.keys(model.presets ?? {});
  if (pick.preset !== undefined && !presets.includes(pick.preset)) {
    return presets.length ? `${name} has no preset "${pick.preset}"; allowed: ${presets.join(', ')}` : `${name} has no presets`;
  }
  const settings = model.settings ?? {};
  for (const [key, value] of Object.entries(pick.settings ?? {})) {
    const setting = settings[key];
    if (!setting) {
      const allowed = Object.keys(settings);
      return allowed.length ? `${name} has no setting "${key}"; allowed: ${allowed.join(', ')}` : `${name} has no settings`;
    }
    const problem = settingValueProblem(setting, value);
    if (problem) return `${name} setting ${key}: ${String(value)} is not allowed; ${problem}`;
  }
  return undefined;
}

/** The problem of one pick, or none: an unknown model, or a model that does none of the key's operations. */
/** The keys of a model choice that hold a hard pick, by the group they replace for a hard shot. */
export const HARD_PICKS = { video: 'video_hard', lipsync: 'lipsync_hard' } as const;
export type HardPickKey = (typeof HARD_PICKS)[keyof typeof HARD_PICKS];

/** The group a key of a model choice picks for: a group, a hard pick's group, or an operation's. */
function keyOperations(key: ModelGroup | ModelOperation | HardPickKey): ModelOperation[] {
  if (key === 'video_hard') return [...MODEL_GROUP_OPERATIONS.video];
  if (key === 'lipsync_hard') return [...MODEL_GROUP_OPERATIONS.lipsync];
  return isModelOperation(key) && key !== 'lipsync' ? [key] : ([...MODEL_GROUP_OPERATIONS[key as ModelGroup]] as ModelOperation[]);
}

/**
 * The model choice a shot's operations resolve under before the project's: the shot's own `model_choice`, and for a
 * shot marked `hard` the project's hard picks in place of the groups the shot does not pick itself.
 */
export function effectiveShotChoice(
  shot: { model_choice?: ModelChoice; hard?: boolean },
  project: ModelChoice | undefined,
): ModelChoice {
  const own: ModelChoice = { ...(shot.model_choice ?? {}) };
  delete own.video_hard;
  delete own.lipsync_hard;
  if (!shot.hard || !project) return own;
  const hard: ModelChoice = {};
  if (project.video_hard && !own.video) hard.video = project.video_hard;
  if (project.lipsync_hard && !own.lipsync) hard.lipsync = project.lipsync_hard;
  return { ...hard, ...own };
}

/** Which pick a shot's group runs on and why, for `models --shot`: its own, the hard pick, or the project's. */
export function shotPickReason(
  shot: { id: string; model_choice?: ModelChoice; hard?: boolean; hard_reason?: string },
  project: ModelChoice | undefined,
  group: 'video' | 'lipsync',
): string {
  const label = group === 'video' ? 'video' : 'lip-sync';
  if (shot.model_choice?.[group]) return `${shot.id} runs ${label} on its own model_choice.${group}`;
  const reason = shot.hard_reason ? ` (${shot.hard_reason})` : '';
  if (shot.hard && project?.[HARD_PICKS[group]]) return `${shot.id} is hard${reason}: ${label} runs on model_choice.${HARD_PICKS[group]}`;
  if (shot.hard) return `${shot.id} is hard${reason}, but the project has no model_choice.${HARD_PICKS[group]}: ${label} runs on the basic pick`;
  return `${shot.id} is not hard: ${label} runs on the basic pick`;
}

export function modelPickProblem(key: ModelGroup | ModelOperation | HardPickKey, pick: ModelPick, catalog: ModelCatalog): string | undefined {
  const operations = keyOperations(key);
  const model = findCatalogModel(catalog, pick.provider, pick.model, operations[0]);
  const offered = catalog.models
    .filter((candidate) => candidate.provider === pick.provider && !candidate.hidden && operations.some((operation) => candidate.operations[operation]))
    .map((candidate) => candidate.id);
  if (model && !model.hidden && operations.some((operation) => model.operations[operation])) {
    const problem = pickSettingsProblem(model, pick);
    return problem ? `model_choice.${key}: ${problem}` : undefined;
  }
  const what = operations.length === 1 ? operations[0]! : `${key.replace(/_hard$/, '')} model`;
  return (
    `model_choice.${key}: ${pick.provider} has no ${what} "${pick.model}" in config/models.yaml; ` +
    (offered.length ? `allowed: ${offered.join(', ')}` : `${pick.provider} offers no ${what}`)
  );
}

/** Every pick of a `model_choice` the catalog does not offer, as a message. Empty when the choice is valid. */
export function modelChoiceProblems(choice: ModelChoice | undefined, catalog: ModelCatalog): string[] {
  if (!choice) return [];
  const problems: string[] = [];
  for (const [key, pick] of Object.entries(choice) as [ModelGroup | ModelOperation | HardPickKey, ModelPick | undefined][]) {
    if (!pick) continue;
    const problem = modelPickProblem(key, pick, catalog);
    if (problem) problems.push(problem);
  }
  return problems;
}

// ------------------------------------------------------------ resolution

/** Where a resolved operation's model came from. */
export type ResolutionSource = 'shot' | 'project' | 'override' | 'default' | 'local';

export interface OperationResolution {
  operation: ModelOperation;
  provider: string;
  /** The catalog model. */
  model: CatalogModel;
  entry: CatalogOperation;
  source: ResolutionSource;
  /** The shot whose `model_choice` decided it. */
  shot?: string;
  /** The model's preset the operation runs with: the pick's, else the model's default. */
  preset?: string;
  /** The pick's own settings, over the preset's. */
  settings?: Record<string, ModelSettingValue>;
}

export interface ResolveOperationInput {
  operation: ModelOperation;
  config: Pick<ProjectConfig, 'providers'> & { model_choice?: ModelChoice };
  /** The storyboard shot the item belongs to, with its own `model_choice`. */
  shot?: { id: string; choice?: ModelChoice };
  /** A batch's provider override (`--provider`, `--lipsync-provider`): the operation runs at that provider. */
  provider?: ProviderKind;
}

/**
 * The model an operation runs on (ADR 0062), in this order: the shot's pick for the operation, then for its group;
 * the project's pick for the operation, then for its group; the provider's default for the operation; the local
 * default when that provider has none. A group pick whose model lacks the operation hands it to its provider's
 * default. A batch's provider override keeps a pick at that provider and else takes the provider's default.
 * Lip-sync without a lip-sync pick runs on the video pick when that model lip-syncs at the lip-sync provider, so a
 * lip-sync shot keeps the model and settings the user picked for clips (ADR 0077).
 * Throws a ConfigError naming the providers that offer the operation when nothing can run it.
 */
export function resolveOperation(catalog: ModelCatalog, input: ResolveOperationInput): OperationResolution {
  const { operation, config, shot, provider: forced } = input;
  const group = groupOfOperation(operation);
  const candidates: { pick: ModelPick; source: 'shot' | 'project'; exact: boolean }[] = [];
  const add = (choice: ModelChoice | undefined, source: 'shot' | 'project') => {
    if (!choice) return;
    const own = operation === 'lipsync' ? undefined : (choice as Record<string, ModelPick | undefined>)[operation];
    if (own) candidates.push({ pick: own, source, exact: true });
    // A choice that did not pass the schema may still carry the keys of ADR 0060.
    const legacy = group === 'image' ? 'keyframe' : group === 'video' ? 'clip' : undefined;
    const byGroup = (choice as Record<string, ModelPick | undefined>)[group] ?? (legacy ? (choice as Record<string, ModelPick | undefined>)[legacy] : undefined);
    if (byGroup) candidates.push({ pick: byGroup, source, exact: false });
  };
  add(shot?.choice, 'shot');
  add(config.model_choice, 'project');
  // The video pick stands in for a missing lip-sync pick, after every lip-sync pick.
  const standIns: typeof candidates = [];
  if (operation === 'lipsync') {
    const lipSyncProvider = forced ?? groupProvider(config, 'lipsync');
    for (const [choice, source] of [[shot?.choice, 'shot'], [config.model_choice, 'project']] as const) {
      const video = (choice as Record<string, ModelPick | undefined> | undefined)?.video;
      if (!video || video.provider !== lipSyncProvider) continue;
      if (!findCatalogPick(catalog, video.provider, video.model, operation)?.model.operations[operation]) continue;
      standIns.push({ pick: video, source, exact: false });
    }
    if (candidates.length === 0) candidates.push(...standIns);
  }

  const unknown = (pick: ModelPick, source: string) =>
    new ConfigError(`${source === 'shot' && shot ? `${shot.id}: ` : ''}${modelPickProblem(group, pick, catalog) ?? `unknown model ${pick.provider}/${pick.model}`}`);
  const at = (
    model: CatalogModel,
    provider: string,
    source: ResolutionSource,
    shotId?: string,
    picked?: Pick<ModelPick, 'preset' | 'settings'>,
  ): OperationResolution => {
    const preset = picked?.preset ?? defaultPreset(model);
    return {
      operation,
      provider,
      model,
      entry: model.operations[operation]!,
      source,
      ...(shotId ? { shot: shotId } : {}),
      ...(preset ? { preset } : {}),
      ...(picked?.settings && Object.keys(picked.settings).length > 0 ? { settings: { ...picked.settings } } : {}),
    };
  };

  // A pick whose model does the operation wins, in order; an unknown model is an error, never skipped.
  let groupFallback: { pick: ModelPick; shotId?: string } | undefined;
  for (const candidate of candidates) {
    const { pick, source } = candidate;
    if (forced && pick.provider !== forced) continue;
    const found = findCatalogPick(catalog, pick.provider, pick.model, operation);
    if (!found) throw unknown(pick, source);
    const { model } = found;
    const shotId = source === 'shot' ? shot?.id : undefined;
    if (model.operations[operation]) {
      const problem = pickSettingsProblem(model, pick);
      if (problem) throw new ConfigError(`${shotId ? `${shotId}: ` : ''}${problem}`);
      // A pick's own preset wins over the one its name stands for (an earlier id of the model).
      const preset = pick.preset ?? found.preset;
      return at(model, pick.provider, source, shotId, {
        ...(preset ? { preset } : {}),
        ...(pick.settings ? { settings: pick.settings } : {}),
      });
    }
    if (candidate.exact) throw unknown(pick, source);
    groupFallback ??= { pick, ...(shotId ? { shotId } : {}) };
  }
  // The group's model lacks the operation: its provider's default runs it, else the local one.
  if (groupFallback) {
    const fallback = defaultModelAt(catalog, groupFallback.pick.provider, operation);
    if (fallback) return at(fallback, groupFallback.pick.provider, 'default', groupFallback.shotId);
    const local = forced ? undefined : defaultModelAt(catalog, LOCAL_PROVIDER, operation);
    if (local) return at(local, LOCAL_PROVIDER, 'local', groupFallback.shotId);
  }

  const provider = forced ?? groupFallback?.pick.provider ?? groupProvider(config, group);
  const preset = defaultModelAt(catalog, provider, operation);
  if (preset) return at(preset, provider, forced ? 'override' : 'default');
  if (!forced) {
    const local = defaultModelAt(catalog, LOCAL_PROVIDER, operation);
    if (local) return at(local, LOCAL_PROVIDER, 'local');
  }
  const offering = providersFor(catalog, operation);
  throw new ConfigError(
    `${provider} has no ${operation} model in config/models.yaml` +
      (offering.length ? `; pick one of ${offering.join(', ')} in model_choice.${operation}.` : '.'),
  );
}

/** A resolved operation as the generator runs it: provider, slug or workflow, params, price, limit, graph. */
export interface ResolvedModel {
  provider: string;
  model: string;
  params: Record<string, unknown>;
  pricing?: ModelPricing;
  maxDuration?: number;
  wan?: boolean;
  /** A plain MiniMax H3 model and the H3 Prompt form it takes (ST-186). */
  h3?: 'base' | 'ref';
  /** The MiniMax H3 Ultimate Max graph (ST-232). */
  h3Max?: boolean;
  /** The catalog model's id and label, for logs and the board. */
  catalogId: string;
  label: string;
  /** The model's preset the params come from, and the pick's own settings over it. */
  preset?: string;
  settings?: Record<string, ModelSettingValue>;
  operation: ModelOperation;
  source: ResolutionSource;
}

export function resolvedModel(resolution: OperationResolution): ResolvedModel {
  const { entry } = resolution;
  const preset = resolution.preset ? resolution.model.presets?.[resolution.preset] : undefined;
  return {
    provider: resolution.provider,
    model: entry.model,
    // The preset, then the pick's settings; what an operation fixes itself (a Ripple's size) stays.
    params: { ...(preset?.params ?? {}), ...(resolution.settings ?? {}), ...entry.params },
    ...(entry.pricing ? { pricing: entry.pricing } : {}),
    ...(entry.maxDuration !== undefined ? { maxDuration: entry.maxDuration } : {}),
    ...(entry.wan ? { wan: true } : {}),
    ...(entry.h3 ? { h3: entry.h3 } : {}),
    ...(entry.h3Max ? { h3Max: true } : {}),
    catalogId: resolution.model.id,
    label: preset ? `${resolution.model.label} · ${preset.label}` : resolution.model.label,
    ...(resolution.preset ? { preset: resolution.preset } : {}),
    ...(resolution.settings ? { settings: { ...resolution.settings } } : {}),
    operation: resolution.operation,
    source: resolution.source,
  };
}

/** Resolve an operation straight to what the generator runs. */
export function resolveModel(catalog: ModelCatalog, input: ResolveOperationInput): ResolvedModel {
  return resolvedModel(resolveOperation(catalog, input));
}

/**
 * A production's model choice with a pick for every group, so a form can show and write it: a group without a pick gets
 * the model its primary operation runs on today, and an operation that pick would move keeps the model it has.
 */
export function explicitChoice(catalog: ModelCatalog, config: Pick<ProjectConfig, 'providers'> & { model_choice?: ModelChoice }): ModelChoice {
  const pickFor = (choice: ModelChoice | undefined, operation: ModelOperation): ModelPick | undefined => {
    try {
      const found = resolveOperation(catalog, { operation, config: { providers: config.providers, ...(choice ? { model_choice: choice } : {}) } });
      return {
        provider: found.provider,
        model: found.model.id,
        ...(found.preset ? { preset: found.preset } : {}),
        ...(found.settings ? { settings: found.settings } : {}),
      };
    } catch {
      return undefined; // nothing runs this operation; the form shows the group without it
    }
  };
  const out: Record<string, ModelPick> = { ...(config.model_choice as Record<string, ModelPick> | undefined) };
  for (const group of MODEL_GROUPS) {
    if (out[group]) continue;
    const pick = pickFor(config.model_choice, GROUP_PRIMARY[group]);
    // A group's pick runs on the group's provider; an operation that falls back to the local default is no group pick.
    const own = pick && pick.provider === groupProvider(config, group) ? pick : undefined;
    if (own) out[group] = own;
  }
  for (const operation of MODEL_OPERATIONS) {
    if (operation === 'lipsync' || out[operation]) continue;
    const before = pickFor(config.model_choice, operation);
    if (before && JSON.stringify(before) !== JSON.stringify(pickFor(out as ModelChoice, operation))) out[operation] = before;
  }
  return out as ModelChoice;
}

/** One row of `operationTable`: what an operation resolves to in a project, or why nothing can run it. */
export interface OperationRow {
  operation: ModelOperation;
  group: ModelGroup;
  resolution?: OperationResolution;
  problem?: string;
}

/** What every operation resolves to for a project (and optionally a shot): the table `validate` and the board show. */
export function operationTable(
  catalog: ModelCatalog,
  config: ResolveOperationInput['config'],
  shot?: ResolveOperationInput['shot'],
): OperationRow[] {
  return MODEL_OPERATIONS.map((operation) => {
    const group = groupOfOperation(operation);
    try {
      return { operation, group, resolution: resolveOperation(catalog, { operation, config, ...(shot ? { shot } : {}) }) };
    } catch (error) {
      return { operation, group, problem: error instanceof Error ? error.message : String(error) };
    }
  });
}

/** The catalog as the board's scripts take it (`packages/cli/src/board/models.js`). */
export interface BoardCatalog {
  models: CatalogModel[];
  groups: typeof MODEL_GROUP_OPERATIONS;
  primary: typeof GROUP_PRIMARY;
  local: string;
  /** The provider table, mock first (`provider-table.ts`): what each provider is, for the board's lists and labels. */
  providers: ProviderFacts[];
}

export function boardCatalog(catalog: ModelCatalog): BoardCatalog {
  return {
    models: catalog.models.filter((model) => !model.hidden),
    groups: MODEL_GROUP_OPERATIONS,
    primary: GROUP_PRIMARY,
    local: LOCAL_PROVIDER,
    providers: boardProviders(),
  };
}

/** The least a local generation may take before it counts as hung: one hour, as `COMFYUI_TIMEOUT_MS` always was. */
export const MIN_GENERATION_SECONDS = 3600;

/**
 * Seconds a local generation may run before it counts as hung, from its clip length and size: eight minutes per
 * second of clip and megapixel, at least an hour. A 9 s clip at 2.0 MP (57–70 min on a 16 GB card) gets 2.4 h.
 */
export function generationTimeoutSeconds(clipSeconds: number | undefined, megapixels: number | undefined): number {
  const seconds = clipSeconds !== undefined && clipSeconds > 0 ? clipSeconds : 0;
  const size = megapixels !== undefined && megapixels > 0 ? megapixels : 1;
  return Math.max(MIN_GENERATION_SECONDS, Math.ceil(seconds * size * 480));
}
