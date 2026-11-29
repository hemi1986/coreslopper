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

/** The roles each purpose covers, default role first; `clip` also takes any further `video.image_to_video.*`. */
const PURPOSE_ROLES: Record<ModelPurpose, string[]> = {
  keyframe: ['image.keyframe', 'image.keyframe.budget'],
  clip: ['video.image_to_video.quality', 'video.image_to_video.fast', 'video.image_to_video.premium', 'video.image_to_video.budget'],
  lipsync: ['video.lipsync'],
};

/** Whether a role is covered by a purpose. */
export function purposeOfRole(role: string): ModelPurpose | undefined {
  if (PURPOSE_ROLES.keyframe.includes(role)) return 'keyframe';
  if (role.startsWith('video.image_to_video.')) return 'clip';
  if (role === 'video.lipsync') return 'lipsync';
  return undefined;
}

function purposeRoles(models: ModelsConfig, purpose: ModelPurpose): string[] {
  const named = PURPOSE_ROLES[purpose].filter((role) => models.roles[role]);
  const further = Object.keys(models.roles).filter((role) => purposeOfRole(role) === purpose && !named.includes(role)).sort();
  return [...named, ...further];
}

/** A model the catalog offers: its slug, the params and price of the first role that names it, and that role. */
export interface CatalogModel {
  model: string;
  role: string;
  params: Record<string, unknown>;
  pricing?: ModelPricing;
}

/**
 * What the wizard offers per purpose and provider, from `config/models.yaml`: every distinct model the purpose's
 * roles name for that provider, the default role's model first. `follow` names the model an edit (`image.edit`) and a
 * first/last-frame clip (`video.first_last_frame`) get at each provider, which follow the purposes' providers.
 * The mock runs any role with its base model, as `resolveModelRole` does.
 */
export interface ModelCatalog {
  purposes: Record<ModelPurpose, Record<string, CatalogModel[]>>;
  follow: { edit: Record<string, string>; firstLastFrame: Record<string, string> };
}

/** The model, params, and price a role has at a provider in `config/models.yaml`, or none. */
function variantAt(role: ModelRole, provider: string): Omit<CatalogModel, 'role'> | undefined {
  if (provider === 'mock' || provider === role.provider) return { model: role.model, params: role.params, pricing: role.pricing };
  const alternative = role.alternatives[provider];
  return alternative ? { model: alternative.model, params: alternative.params, pricing: alternative.pricing } : undefined;
}

function providersOf(role: ModelRole): string[] {
  return [role.provider, ...Object.keys(role.alternatives), 'mock'];
}

export function modelCatalog(models: ModelsConfig): ModelCatalog {
  const purposes = {} as ModelCatalog['purposes'];
  for (const purpose of MODEL_PURPOSES) {
    const byProvider: Record<string, CatalogModel[]> = {};
    for (const name of purposeRoles(models, purpose)) {
      const role = models.roles[name]!;
      for (const provider of providersOf(role)) {
        const variant = variantAt(role, provider);
        if (!variant) continue;
        const list = (byProvider[provider] ??= []);
        if (!list.some((entry) => entry.model === variant.model)) list.push({ ...variant, role: name });
      }
    }
    purposes[purpose] = byProvider;
  }
  const followed = (name: string): Record<string, string> => {
    const role = models.roles[name];
    if (!role) return {};
    return Object.fromEntries(providersOf(role).map((provider) => [provider, variantAt(role, provider)!.model]));
  };
  return { purposes, follow: { edit: followed('image.edit'), firstLastFrame: followed('video.first_last_frame') } };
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
    const allowed = (catalog.purposes[purpose][pick.provider] ?? []).map((entry) => entry.model);
    if (allowed.includes(pick.model)) continue;
    problems.push(
      `model_choice.${purpose}: "${pick.model}" is not a ${purpose} model at ${pick.provider} in config/models.yaml; ` +
        (allowed.length ? `allowed: ${allowed.join(', ')}` : `${pick.provider} offers no ${purpose} model`),
    );
  }
  return problems;
}
