import type { ModelGroup } from './schema.js';

/**
 * The provider table: every provider once, with what it is. The provider enums of `schema.ts`, the CLI's provider
 * options, the generation rules that ask "is it free", "does its length come from the audio" and the board's
 * provider lists and labels all read this table, so a provider is added here and nowhere else (HS-100, ST-178).
 * A provider's routing rules (what ComfyUI does with a negative prompt, what Pika needs) stay in `generate.ts`.
 *
 * - `kind`: `cloud` (a paid API), `local` (the user's GPU), `rented` (a GPU rental, ADR 0059) or `mock`.
 * - `freePerGeneration`: a generation on it costs nothing on its own (a rental carries its cost as a rental).
 * - `groups`: the model groups it may be picked for.
 * - `lengthFromAudio`: a lip-sync clip's length is the length of its audio, told to it as `durationSeconds`.
 * - `needsKey`: it cannot run without a secret; `env` is the `.env` name that says it is set up (the board's
 *   "no access in .env" hint). `comfyui` needs no key – `COMFYUI_URL` only says where it runs.
 *
 * The array order is the order of the schema enums; `providerChoices` lists the mock first, as the CLI and the board do.
 */
export const PROVIDER_TABLE = [
  { name: 'fal', kind: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: false, needsKey: true, env: 'FAL_KEY' },
  { name: 'higgsfield', kind: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: true, needsKey: true, env: 'HIGGSFIELD_API_KEY' },
  { name: 'topview', kind: 'cloud', freePerGeneration: false, groups: ['image', 'video', 'lipsync'], lengthFromAudio: true, needsKey: true, env: 'TOPVIEW_API_PLATFORM_KEY' },
  { name: 'comfyui', kind: 'local', freePerGeneration: true, groups: ['image', 'video', 'lipsync', 'audio'], lengthFromAudio: true, needsKey: false, env: 'COMFYUI_URL' },
  { name: 'vast', kind: 'rented', freePerGeneration: true, groups: ['video', 'lipsync'], lengthFromAudio: true, needsKey: true, env: 'VAST_API_KEY' },
  { name: 'mock', kind: 'mock', freePerGeneration: true, groups: ['image', 'video', 'lipsync', 'audio'], lengthFromAudio: false, needsKey: false },
] as const;

type Row = (typeof PROVIDER_TABLE)[number];

/** What a provider is: cloud, local, rented, or mock. */
export type ProviderRuntimeKind = Row['kind'];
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
/** The provider names of the given kinds. */
export type ProviderNameOfKind<K extends ProviderRuntimeKind> = Extract<Row, { kind: K }>['name'];

/** One row of the table, as the board gets it. */
export interface ProviderFacts {
  name: ProviderName;
  kind: ProviderRuntimeKind;
  freePerGeneration: boolean;
  groups: readonly ModelGroup[];
  lengthFromAudio: boolean;
  needsKey: boolean;
  env?: string;
}

const FACTS: readonly ProviderFacts[] = PROVIDER_TABLE;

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

/** The providers of the given kinds, mock first: `providersOfKind('mock', 'cloud')` is what `--visual` offers. */
export function providersOfKind<K extends ProviderRuntimeKind>(...kinds: K[]): ProviderNameOfKind<K>[] {
  return mockFirst(FACTS.filter((facts) => (kinds as readonly string[]).includes(facts.kind))).map((facts) => facts.name) as ProviderNameOfKind<K>[];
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
