import type { z } from 'zod';
import { ValidationError, asErrorMessage } from './errors.js';
import { renderedMotionComponents } from './motion-props.js';
import { BUILTIN_MOTION, motionDataFiles, type MotionManifest } from './motion-registry.js';
import type { Shot } from './schema.js';

/**
 * The values a workspace's local motion components get (ADR 0065): their props in `motion.local` and in the entry of a
 * local overlay in `motion.props.overlay`, and their project data files. Only the manifest's own schemas check them,
 * and `localRenderValues` is what a render hands the components.
 */

/**
 * Runs a local schema. An asynchronous one throws here and leaves promises nobody awaits; each is marked handled, so
 * one that rejects cannot end the process (a running board). Only Node has the hook; validation runs nowhere else.
 */
function withoutStrayRejections<T>(run: () => T): T {
  const v8 = globalThis.process?.getBuiltinModule?.('node:v8');
  if (!v8) return run();
  const left: Promise<unknown>[] = [];
  const stop = v8.promiseHooks.createHook({
    init: (promise: Promise<unknown>) => {
      left.push(promise);
    },
  });
  try {
    return run();
  } finally {
    (stop as () => void)();
    for (const promise of left) promise.catch(() => {});
  }
}

/**
 * A value parsed by a schema of the local manifest. The schema is the workspace's own code: one that throws, or checks
 * asynchronously, refuses the value as well (`failed` names it). `refusal` words the first issue and its path.
 */
function parseByLocalSchema(schema: z.ZodType, value: unknown, failed: string, refusal: (path: string[], message: string) => string): unknown {
  let result;
  try {
    result = withoutStrayRejections(() => schema.safeParse(value));
  } catch (error) {
    throw new ValidationError(`${failed}: ${asErrorMessage(error).replace(/\.$/, '')}.`);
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

/**
 * The local components a shot renders from `motion.local`, each once. A name the registry does not hold – a planned
 * component the assets stage has not built yet (ST-153) – is none.
 */
function renderedLocalComponents(shot: LocalShot, registry: MotionManifest): string[] {
  // A local component never takes a built-in name, so every other name of the registry is a local one.
  return [...new Set(renderedMotionComponents(shot))].filter(
    (component) => Object.hasOwn(registry, component) && !Object.hasOwn(BUILTIN_MOTION, component),
  );
}

/** `motion.local` of a shot against the schema of every local component it renders. */
export function validateLocalProps(shot: LocalShot, registry: MotionManifest): void {
  for (const component of renderedLocalComponents(shot, registry)) {
    checkLocalProps(registry[component]!.props, shot.motion?.local ?? {}, `Shot "${shot.id}" ${component}`, 'motion.local');
  }
}

/** What a value holds at an asset path, and the field it is in. */
export interface AssetValue {
  field: string;
  value: unknown;
}

/** The keys of `value` one step of an asset path names: `*` stands for every item of a list or a map. */
function keysAt(value: unknown, step: string): string[] {
  if (typeof value !== 'object' || value === null) return [];
  if (step === '*') return Object.keys(value);
  return Object.hasOwn(value, step) ? [step] : [];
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
    for (const key of keysAt(value, step)) walk((value as Record<string, unknown>)[key], rest, [...at, key]);
  };
  for (const path of paths) walk(root, path.split('.'), field ? [field] : []);
  return found;
}

/**
 * A copy of `root` with `map` of the value at each asset path. `root` stays as it is, and a value two paths name is
 * mapped once, from the value `root` holds.
 */
function mapAssets(root: unknown, paths: readonly string[], map: (value: unknown) => unknown): unknown {
  const replace = (original: unknown, copy: unknown, steps: readonly string[]): unknown => {
    const [step, ...rest] = steps;
    if (step === undefined) return original === undefined ? copy : map(original);
    const keys = keysAt(original, step);
    if (keys.length === 0) return copy;
    const next = (Array.isArray(copy) ? [...copy] : { ...(copy as object) }) as Record<string, unknown>;
    for (const key of keys) next[key] = replace((original as Record<string, unknown>)[key], next[key], rest);
    return next;
  };
  return paths.reduce((copy, path) => replace(root, copy, path.split('.')), root);
}

/** The props of each local component a shot renders, by shot id and component name. */
export type LocalShotProps = Record<string, Record<string, Record<string, unknown>>>;

/** What a render hands the local motion components and overlays; a value that would be empty is left out. */
export interface LocalRenderValues {
  /** The project data files, parsed, by key. */
  localData?: Record<string, unknown>;
  /** Each component's `staticProps`, overridden by the shot's `motion.local`. */
  localProps?: LocalShotProps;
  /** The public paths of the project files these values name. */
  localFiles?: string[];
}

/**
 * The local values of a validated project's render. The files a local component's `assets` name, in `motion.local`, in
 * the entry of a local overlay and in the data files, become what `publicPath` makes of them, in the returned shots as
 * well. An overlay may stand in a shot more than once, so its `staticProps` go into each entry's props, not into
 * `localProps`.
 */
export function localRenderValues<S extends LocalShot>(
  shots: readonly S[],
  registry: MotionManifest,
  data: Readonly<Record<string, unknown>>,
  publicPath: (file: string) => string,
): LocalRenderValues & { shots: S[] } {
  const files = new Set<string>();
  // Validation has checked that every value at an asset path names a project file.
  const serve = (value: unknown) => {
    const path = publicPath(value as string);
    files.add(path);
    return path;
  };
  const localProps: [string, LocalShotProps[string]][] = [];
  /** The shot with the props each of its local overlays gets: `staticProps`, overridden by the entry's. */
  const withOverlayProps = (shot: S): S => {
    const overlays = localOverlays(shot, registry);
    if (overlays.length === 0) return shot;
    const overlay = [...(shot.motion!.props.overlay as object[])];
    for (const { component, props, index } of overlays) {
      const { assets = [], staticProps } = registry[component]!;
      overlay[index] = { component, props: { ...staticProps, ...(mapAssets(props ?? {}, assets, serve) as object) } };
    }
    return { ...shot, motion: { ...shot.motion!, props: { ...shot.motion!.props, overlay } } };
  };
  const served = shots.map(withOverlayProps).map((shot) => {
    const components = renderedLocalComponents(shot, registry);
    if (components.length === 0) return shot;
    // The components of a shot share `motion.local`: a file one of them names is public for all of them.
    const assets = components.flatMap((component) => registry[component]!.assets ?? []);
    const local = shot.motion?.local && (mapAssets(shot.motion.local, assets, serve) as Record<string, unknown>);
    localProps.push([
      shot.id,
      Object.fromEntries(components.map((component) => [component, { ...registry[component]!.staticProps, ...local }])),
    ]);
    return local ? { ...shot, motion: { ...shot.motion!, local } } : shot;
  });
  const localData = motionDataFiles(registry).flatMap(([key, { assets }]) =>
    Object.hasOwn(data, key) ? [[key, mapAssets(data[key], assets ?? [], serve)] as const] : [],
  );
  return {
    shots: served,
    ...(localData.length > 0 ? { localData: Object.fromEntries(localData) } : {}),
    ...(localProps.length > 0 ? { localProps: Object.fromEntries(localProps) } : {}),
    ...(files.size > 0 ? { localFiles: [...files].sort() } : {}),
  };
}

/** The entries of `motion.props.overlay` that name a local overlay, with their place and the field their props are in. */
function localOverlays(shot: LocalShot, registry: MotionManifest): { component: string; props: unknown; index: number; field: string }[] {
  const overlay = shot.motion?.props.overlay;
  if (!Array.isArray(overlay)) return [];
  return (overlay as { component: string; props?: unknown }[]).flatMap(({ component, props }, index) =>
    Object.hasOwn(registry, component) && !Object.hasOwn(BUILTIN_MOTION, component)
      ? [{ component, props, index, field: `motion.props.overlay.${index}.props` }]
      : [],
  );
}

/** What the local components and overlays of a shot hold at their asset paths in their props. */
export function localShotAssets(shot: LocalShot, registry: MotionManifest): (AssetValue & { component: string })[] {
  const drawn = [
    ...renderedLocalComponents(shot, registry).map((component) => ({ component, props: shot.motion?.local as unknown, field: 'motion.local' })),
    ...localOverlays(shot, registry),
  ];
  return drawn.flatMap(({ component, props, field }) =>
    assetValues(props, registry[component]!.assets ?? [], field).map((asset) => ({ ...asset, component })),
  );
}
