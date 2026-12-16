import type { ModelGroup } from './schema.js';

/**
 * The provider table: every provider once, with what it is. The provider enums of `schema.ts`, the CLI's provider
 * options, the generation rules that ask "is it free", "does its length come from the audio" and the board's
 * provider lists and labels all read this table, so a provider is added here and nowhere else (HS-100, ST-178).
 * A provider's routing rules (what ComfyUI does with a negative prompt, what Pika needs) stay in `generate.ts`.
 *
 * - `hosting`: where it runs: `cloud` (a paid API), `local` (the user's GPU), `rented` (a GPU rental, ADR 0059) or `mock`.
 * - `label`: its name for a person (the `init` prompt).
 * - `freePerGeneration`: a generation on it costs nothing on its own (a rental carries its cost as a rental).
 * - `groups`: the model groups it may be picked for.
 * - `lengthFromAudio`: a lip-sync clip's length is the length of its audio, told to it as `durationSeconds`.
 * - `plainH3`: it runs plain MiniMax H3 models, whose catalog operations may name an **H3 Prompt** form (`h3`): vast's
 *   template graphs on the rental, and the same graphs on the local `comfyui` server (ST-209); the Pika models of
 *   `comfyui` take a Flex or FL2VA prompt instead.
 * - `needsKey`: it cannot run without a secret; `env` is the `.env` name that says it is set up (the board's
 *   "no access in .env" hint). `comfyui` needs no key – `COMFYUI_URL` only says where it runs.
 *
 * The array order is the order of the schema enums; `providerChoices` lists the mock first, as the CLI and the board do.
 */
export const PROVIDER_TABLE = [
  { name: 'fal', label: 'fal.ai', hosting: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: false, needsKey: true, plainH3: false, env: 'FAL_KEY' },
  { name: 'higgsfield', label: 'Higgsfield', hosting: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: true, needsKey: true, plainH3: false, env: 'HIGGSFIELD_API_KEY' },
  { name: 'topview', label: 'Topview', hosting: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: true, needsKey: true, plainH3: false, env: 'TOPVIEW_API_PLATFORM_KEY' },
  { name: 'comfyui', label: 'ComfyUI', hosting: 'local', freePerGeneration: true, groups: ['image', 'video', 'lipsync', 'audio'], lengthFromAudio: true, needsKey: false, plainH3: true, env: 'COMFYUI_URL' },
  { name: 'vast', label: 'vast.ai', hosting: 'rented', freePerGeneration: true, groups: ['video', 'lipsync'], lengthFromAudio: true, needsKey: true, plainH3: true, env: 'VAST_API_KEY' },
  { name: 'mock', label: 'Mock provider', hosting: 'mock', freePerGeneration: true, groups: ['image', 'video', 'lipsync', 'audio'], lengthFromAudio: false, needsKey: false, plainH3: false },
] as const;

type Row = (typeof PROVIDER_TABLE)[number];

/** What a provider is: cloud, local, rented, or mock. */
export type ProviderHosting = Row['hosting'];
/** Every provider name. */
export type ProviderName = Row['name'];
/** The provider names that may be picked for a model group. */
export type ProviderNameFor<G extends ModelGroup> = Row extends infer R
  ? R extends { name: infer N; groups: readonly (infer X)[] }
    ? G extends X
      ? N
      : never
    : never
  : never;
/** The provider names of the given hostings. */
export type ProviderNameOfHosting<K extends ProviderHosting> = Extract<Row, { hosting: K }>['name'];

/** One row of the table, as the board gets it. */
export interface ProviderFacts {
  name: ProviderName;
  label: string;
  hosting: ProviderHosting;
  freePerGeneration: boolean;
  groups: readonly ModelGroup[];
  lengthFromAudio: boolean;
  plainH3: boolean;
  needsKey: boolean;
  env?: string;
}

const FACTS: readonly ProviderFacts[] = PROVIDER_TABLE;

/**
 * Providers coreslopper had and removed, with what to choose instead (ST-207). A workspace file, a CLI option or a
 * wizard answer that still names one gets this message, not the bare list of valid names.
 */
const REMOVED_PROVIDERS: Readonly<Record<string, string>> = {
  tela:
    'the provider "tela" was removed from coreslopper (ADR 0071, rejected): choose comfyui for your own GPU, vast for a rented GPU, or a cloud provider instead',
};

/** What to tell a user who names a removed provider; `undefined` for every other value. */
export function removedProviderMessage(name: unknown): string | undefined {
  return typeof name === 'string' && Object.hasOwn(REMOVED_PROVIDERS, name) ? REMOVED_PROVIDERS[name] : undefined;
}

/** Whether a message is one of `removedProviderMessage`'s. */
export function isRemovedProviderMessage(message: string): boolean {
  return Object.values(REMOVED_PROVIDERS).includes(message);
}

/** The facts of one provider. */
export function providerFacts(name: ProviderName): ProviderFacts {
  return FACTS.find((facts) => facts.name === name)!;
}

/** Every row, in table order. */
export function providerTable(): readonly ProviderFacts[] {
  return FACTS;
}

/** The provider names that may be picked for a group, in table order (the order of the schema enums). */
export function providerNames<G extends ModelGroup>(group: G): [ProviderNameFor<G>, ...ProviderNameFor<G>[]] {
  return FACTS.filter((facts) => facts.groups.includes(group)).map((facts) => facts.name) as [ProviderNameFor<G>, ...ProviderNameFor<G>[]];
}

/** The mock first, then the rest in table order: the order the CLI's options and the board's lists show. */
function mockFirst<T extends { name: string }>(rows: readonly T[]): T[] {
  return [...rows.filter((row) => row.name === 'mock'), ...rows.filter((row) => row.name !== 'mock')];
}

/** `providerNames`, mock first: what `--image-provider` and the wizard's provider lists offer. Without a group: every provider. */
export function providerChoices(): ProviderName[];
export function providerChoices<G extends ModelGroup>(group: G): ProviderNameFor<G>[];
export function providerChoices(group?: ModelGroup): ProviderName[] {
  return mockFirst(FACTS.filter((facts) => !group || facts.groups.includes(group))).map((facts) => facts.name);
}

/** The providers of the given hostings, mock first: `providersOfHosting('mock', 'cloud')` is what `--visual` offers. */
export function providersOfHosting<K extends ProviderHosting>(...hostings: K[]): ProviderNameOfHosting<K>[] {
  return mockFirst(FACTS.filter((facts) => (hostings as readonly string[]).includes(facts.hosting))).map((facts) => facts.name) as ProviderNameOfHosting<K>[];
}

/** The whole table for the board, mock first. */
export function boardProviders(): ProviderFacts[] {
  return mockFirst(FACTS);
}

/** A generation on this provider costs nothing on its own. */
export function isFreePerGeneration(name: ProviderName): boolean {
  return providerFacts(name).freePerGeneration;
}

/** A lip-sync clip on this provider is as long as its audio. */
export function lengthFromAudio(name: ProviderName): boolean {
  return providerFacts(name).lengthFromAudio;
}
