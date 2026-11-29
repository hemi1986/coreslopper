import { ConfigError } from './errors.js';
import type { LipSyncProviderKind, ModelChoice, ModelPricing, ModelRole, ModelsConfig, ProjectConfig, ProviderKind, VideoProviderKind } from './schema.js';

export interface ResolvedModelRole {
  provider: string;
  model: string;
  params: Record<string, unknown>;
  pricing?: ModelPricing;
  maxDuration?: number;
}

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * Pick the model slug, params, and price for the provider the project selected.
 *
 * The base role is written for `role.provider`. A project that selects a
 * different provider needs either an `alternatives.<provider>` entry in
 * `config/models.yaml` or an explicit `models.<role>.model` and `.pricing`
 * override in `project.yaml`.
 */
export function resolveModelRole(
  role: ModelRole,
  provider: string,
  override: Record<string, unknown> = {},
  roleName = role.model,
): ResolvedModelRole {
  const overrideParams = objectValue(override.params);
  const overrideModel = typeof override.model === 'string' ? override.model : undefined;
  const overridePricing =
    override.pricing && typeof override.pricing === 'object' && !Array.isArray(override.pricing)
      ? (override.pricing as ModelPricing)
      : undefined;

  // The mock adapter ignores the slug and costs nothing. It can run any role
  // without provider-specific configuration.
  if (provider === 'mock') {
    return {
      provider,
      model: overrideModel ?? role.model,
      params: { ...role.params, ...overrideParams },
      pricing: overridePricing ?? role.pricing,
      maxDuration: role.maxDuration,
    };
  }

  const isBaseProvider = provider === role.provider;
  const alternative = role.alternatives?.[provider];

  if (!isBaseProvider && !alternative) {
    if (!overrideModel) {
      throw new ConfigError(
        `Role "${roleName}" is configured for provider "${role.provider}", not "${provider}". ` +
          `Add alternatives.${provider} to config/models.yaml or set models.${roleName}.model in project.yaml.`,
      );
    }
    // A local backend and the rented GPU have no price per generation; everything else needs one.
    if (!overridePricing && provider !== 'comfyui' && provider !== 'vast') {
      throw new ConfigError(
        `Role "${roleName}" has no pricing for provider "${provider}". ` +
          `Add alternatives.${provider}.pricing to config/models.yaml or set models.${roleName}.pricing in project.yaml.`,
      );
    }
  }

  // Without an alternative, the base role's params and price belong to another
  // provider's model; only the project override applies.
  const source = isBaseProvider ? role : alternative;
  const params = { ...(source?.params ?? {}), ...overrideParams };
  const pricing = overridePricing ?? source?.pricing;
  const maxDuration = source?.maxDuration ?? role.maxDuration;

  return {
    provider,
    model: overrideModel ?? source?.model ?? role.model,
    params,
    pricing,
    maxDuration,
  };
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

/** The provider a role uses in a given project. */
export function providerForRole(config: Pick<ProjectConfig, 'providers'>, role: string): ProviderKind {
  if (role === 'video.lipsync') return config.providers.lipsync ?? defaultLipSyncProvider(config.providers.video);
  if (role.startsWith('audio.')) return config.providers.audio ?? 'comfyui';
  if (role.startsWith('video.')) return config.providers.video;
  return config.providers.image;
}

// ------------------------------------------------------------ model choice

/** The three purposes a project picks a model for (ADR 0060). */
export const MODEL_PURPOSES = ['keyframe', 'clip', 'lipsync'] as const;
export type ModelPurpose = (typeof MODEL_PURPOSES)[number];

/** The roles each purpose covers; `clip` also takes any further `video.image_to_video.*` (the tiers are its aliases). */
const PURPOSE_ROLES: Record<ModelPurpose, string[]> = {
  keyframe: ['image.keyframe', 'image.keyframe.budget'],
  clip: ['video.image_to_video.quality', 'video.image_to_video.fast', 'video.image_to_video.premium', 'video.image_to_video.budget'],
  lipsync: ['video.lipsync'],
};

/** The role an edit of a keyframe runs on when the chosen keyframe model takes no references. */
const EDIT_ROLE = 'image.edit';

/** Whether a role is covered by a purpose. */
export function purposeOfRole(role: string): ModelPurpose | undefined {
  if (PURPOSE_ROLES.keyframe.includes(role)) return 'keyframe';
  if (role.startsWith('video.image_to_video.')) return 'clip';
  if (role === 'video.lipsync') return 'lipsync';
  return undefined;
}

/** The local Pika H3 graph a catalog model is. */
export type PikaGraph = 'fl2va' | 'ref2va';

/** A model the catalog offers at one provider (ADR 0061). */
export interface CatalogModel {
  model: string;
  /** The name the board shows. */
  label: string;
  /** The role the entry stands for: the purpose's first role, `image.edit` for a keyframe model that takes references. */
  role: string;
  params: Record<string, unknown>;
  pricing?: ModelPricing;
  maxDuration?: number;
  /** The model a project gets for this purpose and provider when nothing picks another. */
  default: boolean;
  /** A keyframe model that takes reference images. */
  references: boolean;
  pika?: PikaGraph;
}

/**
 * What the board offers per purpose and provider: the `catalog` of `config/models.yaml`, the default first, then in
 * file order. `follow` names the model an edit (`image.edit`) and a first/last-frame clip (`video.first_last_frame`)
 * get at each provider, which follow the purposes' providers. The mock offers the fal entries, as it runs any role.
 */
export interface ModelCatalog {
  purposes: Record<ModelPurpose, Record<string, CatalogModel[]>>;
  follow: { edit: Record<string, string>; firstLastFrame: Record<string, string> };
}

/** The model a role has at a provider in `config/models.yaml`, or none. */
function roleModelAt(role: ModelRole, provider: string): string | undefined {
  if (provider === 'mock' || provider === role.provider) return role.model;
  return role.alternatives[provider]?.model;
}

export function modelCatalog(models: ModelsConfig): ModelCatalog {
  const purposes = {} as ModelCatalog['purposes'];
  for (const purpose of MODEL_PURPOSES) {
    const byProvider: Record<string, CatalogModel[]> = {};
    for (const entry of models.catalog[purpose]) {
      (byProvider[entry.provider] ??= []).push({
        model: entry.model,
        label: entry.label,
        role: entry.references ? EDIT_ROLE : PURPOSE_ROLES[purpose][0]!,
        params: { ...entry.params },
        ...(entry.pricing ? { pricing: entry.pricing } : {}),
        ...(entry.maxDuration !== undefined ? { maxDuration: entry.maxDuration } : {}),
        default: entry.default === true,
        references: entry.references === true,
        ...(entry.pika ? { pika: entry.pika } : {}),
      });
    }
    for (const list of Object.values(byProvider)) list.sort((a, b) => Number(b.default) - Number(a.default));
    if (byProvider.fal) byProvider.mock = byProvider.fal.map((entry) => ({ ...entry, params: { ...entry.params } }));
    purposes[purpose] = byProvider;
  }
  const followed = (name: string): Record<string, string> => {
    const role = models.roles[name];
    if (!role) return {};
    const providers = [role.provider, ...Object.keys(role.alternatives), 'mock'];
    return Object.fromEntries(providers.map((provider) => [provider, roleModelAt(role, provider)!]));
  };
  return { purposes, follow: { edit: followed(EDIT_ROLE), firstLastFrame: followed('video.first_last_frame') } };
}

/**
 * The models the catalog offers for a purpose at a provider. Only the catalog's own providers count, so a provider
 * named like an `Object.prototype` key (`constructor`, `__proto__`) offers none.
 */
function offeredEntries(catalog: ModelCatalog, purpose: ModelPurpose, provider: string): CatalogModel[] {
  const byProvider = catalog.purposes[purpose];
  return Object.hasOwn(byProvider, provider) ? byProvider[provider]! : [];
}

function offeredModels(catalog: ModelCatalog, purpose: ModelPurpose, provider: string): string[] {
  return offeredEntries(catalog, purpose, provider).map((entry) => entry.model);
}

/**
 * Every pick of a `model_choice` that the catalog does not offer, as a message naming the purpose, the provider,
 * and the allowed models. Empty when the choice is valid.
 */
export function modelChoiceProblems(choice: ModelChoice, catalog: ModelCatalog): string[] {
  const problems: string[] = [];
  for (const purpose of MODEL_PURPOSES) {
    const pick = choice[purpose];
    if (!pick) continue;
    const allowed = offeredModels(catalog, purpose, pick.provider);
    if (allowed.includes(pick.model)) continue;
    problems.push(
      `model_choice.${purpose}: "${pick.model}" is not a ${purpose} model at ${pick.provider} in config/models.yaml; ` +
        (allowed.length ? `allowed: ${allowed.join(', ')}` : `${pick.provider} offers no ${purpose} model`),
    );
  }
  return problems;
}

/** One purpose's pick of a model choice: a provider and a model. */
export interface ModelPick {
  provider: string;
  model: string;
}

/**
 * The pick that decides a role, and where it came from: a shot id, the project (neither set), or the catalog's
 * default for the project's provider (`fallback`).
 */
export interface RolePick {
  purpose: ModelPurpose;
  pick: ModelPick;
  shot?: string;
  fallback?: true;
}

/**
 * The pick a role runs on (ADR 0060): the shot's `model_choice.<purpose>`, else the project's, else none – a role no
 * purpose covers, or a purpose neither names, resolves as before.
 */
export function rolePick(
  role: string,
  project: ModelChoice | undefined,
  shot?: { id: string; choice?: ModelChoice },
): RolePick | undefined {
  const purpose = purposeOfRole(role);
  if (!purpose) return undefined;
  const fromShot = shot?.choice?.[purpose];
  if (fromShot) return { purpose, pick: fromShot, shot: shot!.id };
  const fromProject = project?.[purpose];
  return fromProject ? { purpose, pick: fromProject } : undefined;
}

/**
 * The catalog's default for a role's purpose at a provider (ADR 0061), the last step of shot > project > default.
 * Undefined for a role no purpose covers, for the mock, and for a provider the catalog lists nothing of that purpose at.
 */
export function defaultRolePick(models: ModelsConfig, role: string, provider: string): RolePick | undefined {
  const purpose = purposeOfRole(role);
  // The mock ignores the slug and runs any role as before.
  if (!purpose || provider === 'mock') return undefined;
  const entry = offeredEntries(modelCatalog(models), purpose, provider).find((candidate) => candidate.default);
  return entry ? { purpose, pick: { provider, model: entry.model }, fallback: true } : undefined;
}

/** The catalog entry of a pick, or none when the catalog does not offer it. */
export function catalogEntry(catalog: ModelCatalog, purpose: ModelPurpose, pick: ModelPick): CatalogModel | undefined {
  return offeredEntries(catalog, purpose, pick.provider).find((entry) => entry.model === pick.model);
}

/**
 * The problem of one pick the catalog does not offer, worded for a shot's override:
 * `model_choice.clip: fal has no clip model "unknown/model"; allowed: …`. Undefined when the catalog offers it.
 */
export function modelPickProblem(purpose: ModelPurpose, pick: ModelPick, catalog: ModelCatalog): string | undefined {
  const allowed = offeredModels(catalog, purpose, pick.provider);
  if (allowed.includes(pick.model)) return undefined;
  return (
    `model_choice.${purpose}: ${pick.provider} has no ${purpose} model "${pick.model}" in config/models.yaml; ` +
    (allowed.length ? `allowed: ${allowed.join(', ')}` : `${pick.provider} offers no ${purpose} model`)
  );
}

/** A resolved pick: the catalog entry's model and settings, and the Pika graph it is. */
export interface ResolvedRolePick extends ResolvedModelRole {
  pika?: PikaGraph;
}

export interface RolePickOptions {
  /**
   * Whether the keyframe item gives reference images. With references, a keyframe model without `references` hands
   * the item to the provider's `image.edit` model; without, a model that needs references is refused.
   */
  references?: boolean;
  /** The project's `models.image.edit` override, for that hand-over. */
  editOverride?: Record<string, unknown>;
}

/**
 * The model, params, price, and length limit a pick runs with: those of its catalog entry (ADR 0061). A pick the
 * catalog does not offer is a ConfigError, so nothing runs.
 */
export function resolveRolePick(models: ModelsConfig, rolePicked: RolePick, options: RolePickOptions = {}): ResolvedRolePick {
  const { purpose, pick, shot } = rolePicked;
  const catalog = modelCatalog(models);
  const problem = modelPickProblem(purpose, pick, catalog);
  if (problem) throw new ConfigError(shot ? `${shot}: ${problem}` : problem);
  const entry = catalogEntry(catalog, purpose, pick)!;
  if (purpose === 'keyframe' && options.references === true && !entry.references) {
    const edit = models.roles[EDIT_ROLE];
    if (!edit) throw new ConfigError(`Role "${EDIT_ROLE}" is missing from config/models.yaml.`);
    return resolveModelRole(edit, pick.provider, options.editOverride, EDIT_ROLE);
  }
  if (purpose === 'keyframe' && options.references === false && entry.references) {
    throw new ConfigError(
      `${shot ? `${shot}: ` : ''}model_choice.keyframe: ${pick.provider}/${pick.model} is an edit model and needs reference images; ` +
        'a keyframe without references needs a text-to-image model.',
    );
  }
  return {
    provider: pick.provider,
    model: entry.model,
    params: { ...entry.params },
    ...(entry.pricing ? { pricing: entry.pricing } : {}),
    ...(entry.maxDuration !== undefined ? { maxDuration: entry.maxDuration } : {}),
    ...(entry.pika ? { pika: entry.pika } : {}),
  };
}
