import type { z } from 'zod';
import { ValidationError, asErrorMessage } from './errors.js';
import { renderedMotionComponents } from './motion-props.js';
import { BUILTIN_MOTION, type MotionManifest } from './motion-registry.js';
import type { Shot } from './schema.js';

/**
 * The values a workspace's local motion components get (ADR 0065): their props in `motion.local` and in the entry of a
 * local overlay in `motion.props.overlay`, and their project data files. Only the manifest's own schemas check them.
 */

/**
 * A value parsed by a schema of the local manifest. The schema is the workspace's own code: one that throws, or checks
 * asynchronously, refuses the value as well (`failed` names it). `refusal` words the first issue and its path.
 */
function parseByLocalSchema(schema: z.ZodType, value: unknown, failed: string, refusal: (path: string[], message: string) => string): unknown {
  let result;
  try {
    result = schema.safeParse(value);
  } catch (error) {
    throw new ValidationError(`${failed}: ${asErrorMessage(error)}.`);
  }
  if (result.success) return result.data;
  // A schema is only known to have `safeParse`: one that refuses without an issue is a failed schema, too.
  const issue = result.error?.issues?.[0];
  if (!issue) throw new ValidationError(`${failed}: it refused the value without an issue.`);
  throw new ValidationError(refusal((issue.path ?? []).map(String), issue.message));
}

/**
 * Checks a value against a local component's props schema; the refusal names `owner` and the field below `field`.
 * A component without a schema takes any value.
 */
export function checkLocalProps(schema: z.ZodType | undefined, value: unknown, owner: string, field: string): void {
  if (!schema) return;
  parseByLocalSchema(schema, value, `${owner} ${field}: its props schema failed`, (path, message) => `${owner} ${[field, ...path].join('.')}: ${message}.`);
}

/** A project data file's content parsed by its schema; the refusal names the file and the field. */
export function parseLocalData(schema: z.ZodType, value: unknown, file: string): unknown {
  return parseByLocalSchema(schema, value, `${file}: its schema failed`, (path, message) =>
    `${path.length ? `${file} ${path.join('.')}` : file}: ${message}.`,
  );
}

type LocalShot = Pick<Shot, 'id' | 'source' | 'motion' | 'layers'>;

/** The local components a shot renders from `motion.local`, each once. */
function renderedLocalComponents(shot: LocalShot): string[] {
  // A local component never takes a built-in name, so every other name of the registry is a local one.
  return [...new Set(renderedMotionComponents(shot))].filter((component) => !Object.hasOwn(BUILTIN_MOTION, component));
}

/** `motion.local` of a shot against the schema of every local component it renders. */
export function validateLocalProps(shot: LocalShot, registry: MotionManifest): void {
  for (const component of renderedLocalComponents(shot)) {
    checkLocalProps(registry[component]!.props, shot.motion?.local ?? {}, `Shot "${shot.id}" ${component}`, 'motion.local');
  }
}

/** What a value holds at an asset path, and the field it is in. */
export interface AssetValue {
  field: string;
  value: unknown;
}

/**
 * The values at the asset paths of `root` (`image`, `clips.*.src`), where `*` stands for every item of a list or a
 * map. A path the value does not have names no file. `field` is the name of `root` in the fields returned.
 */
export function assetValues(root: unknown, paths: readonly string[], field = ''): AssetValue[] {
  const found: AssetValue[] = [];
  const walk = (value: unknown, steps: readonly string[], at: readonly string[]): void => {
    const [step, ...rest] = steps;
    if (step === undefined) {
      if (value !== undefined) found.push({ field: at.join('.'), value });
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    const keys = step === '*' ? Object.keys(value) : Object.hasOwn(value, step) ? [step] : [];
    for (const key of keys) walk((value as Record<string, unknown>)[key], rest, [...at, key]);
  };
  for (const path of paths) walk(root, path.split('.'), field ? [field] : []);
  return found;
}

/** The entries of `motion.props.overlay` that name a local overlay, with the field their props are in. */
function localOverlays(shot: LocalShot, registry: MotionManifest): { component: string; props: unknown; field: string }[] {
  const overlay = shot.motion?.props.overlay;
  if (!Array.isArray(overlay)) return [];
  return (overlay as { component: string; props?: unknown }[]).flatMap(({ component, props }, index) =>
    Object.hasOwn(registry, component) && !Object.hasOwn(BUILTIN_MOTION, component)
      ? [{ component, props, field: `motion.props.overlay.${index}.props` }]
      : [],
  );
}

/** What the local components and overlays of a shot hold at their asset paths in their props. */
export function localShotAssets(shot: LocalShot, registry: MotionManifest): (AssetValue & { component: string })[] {
  const drawn = [
    ...renderedLocalComponents(shot).map((component) => ({ component, props: shot.motion?.local as unknown, field: 'motion.local' })),
    ...localOverlays(shot, registry),
  ];
  return drawn.flatMap(({ component, props, field }) =>
    assetValues(props, registry[component]!.assets ?? [], field).map((asset) => ({ ...asset, component })),
  );
}
