import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import {
  LOCAL_MOTION_COMPONENTS,
  LOCAL_MOTION_MANIFEST,
  LOCAL_MOTION_WITHOUT_MANIFEST,
  ValidationError,
  localMotionManifest,
  mergeMotionRegistry,
  type MotionManifest,
  type MotionManifestEntry,
} from '@coreslopper/core/browser';
import type { ComponentType, ReactNode } from 'react';
import { NO_LOCAL_MOTION } from './no-local-motion';

/** What every motion component and overlay of the registry gets. */
export interface MotionComponentProps {
  shot: ResolvedShot;
  timing: Timing;
  style: StyleBible;
  /** The component's own props: a motion layer's keys of `motion.props`, an overlay's the props of its entry. */
  props: Record<string, unknown>;
  /** The parsed project data files of the manifest, by key. */
  localData: Readonly<Record<string, unknown>>;
  energy: number;
  beatProgress: number;
  downbeat: boolean;
  width: number;
  height: number;
  /** Drawn above media (a mixed shot's motion layer, or an overlay). */
  layer: boolean;
  children?: ReactNode;
}

export interface MotionRegistry<M extends MotionManifest = MotionManifest> {
  manifest: M;
  components: Readonly<Record<keyof M & string, ComponentType<MotionComponentProps>>>;
}

/** Pairs a manifest with its React components; the types require the same names on both sides. */
export function defineMotionComponents<M extends MotionManifest>(
  manifest: M,
  components: Record<NoInfer<keyof M & string>, ComponentType<MotionComponentProps>>,
): MotionRegistry<M> {
  return { manifest, components };
}

/** The components of what local/motion/index.ts exports by default (`defineMotionComponents`). */
function pairedComponents(kit: unknown): MotionRegistry['components'] {
  const components = (kit as { components?: unknown } | null | undefined)?.components;
  if (typeof components !== 'object' || components === null) {
    throw new ValidationError(
      `${LOCAL_MOTION_COMPONENTS} does not export its components by default (defineMotionComponents(manifest, { … })).`,
    );
  }
  return components as MotionRegistry['components'];
}

/**
 * The built-in registry with the workspace's local motion kit (ADR 0065). `manifest` and `kit` are the default exports
 * of local/motion/manifest.ts and index.ts, `NO_LOCAL_MOTION` for a file the workspace does not have. A manifest and a component
 * module that do not name the same components are refused, naming each.
 */
export function withLocalMotion(builtin: MotionRegistry, manifest: unknown, kit: unknown): MotionRegistry {
  if (manifest === NO_LOCAL_MOTION) {
    if (kit === NO_LOCAL_MOTION) return builtin;
    throw new ValidationError(LOCAL_MOTION_WITHOUT_MANIFEST);
  }
  const local = localMotionManifest(manifest);
  const merged = mergeMotionRegistry(builtin.manifest, local);
  const components = kit === NO_LOCAL_MOTION ? {} : pairedComponents(kit);
  const missing = Object.keys(local).filter((name) => !Object.hasOwn(components, name) || !components[name]);
  const unnamed = Object.keys(components).filter((name) => !Object.hasOwn(local, name));
  const problems = [
    ...missing.map((name) => `"${name}" has no component in ${LOCAL_MOTION_COMPONENTS}`),
    ...unnamed.map((name) => `"${name}" in ${LOCAL_MOTION_COMPONENTS} is not in ${LOCAL_MOTION_MANIFEST}`),
  ];
  if (problems.length > 0) {
    throw new ValidationError(`The local motion kit is refused: ${problems.join('; ')}.`);
  }
  return { manifest: merged, components: { ...builtin.components, ...components } };
}

/** The manifest entry of a name; only the manifest's own names count (not `constructor` or `toString`). */
export function manifestEntry(registry: MotionRegistry, name: string): MotionManifestEntry | undefined {
  return Object.hasOwn(registry.manifest, name) ? registry.manifest[name] : undefined;
}

/** The component a motion shot or a motion layer names, or undefined when the registry has no such motion component. */
export function motionComponent(registry: MotionRegistry, name: string): ComponentType<MotionComponentProps> | undefined {
  const entry = manifestEntry(registry, name);
  return entry && !entry.overlay ? registry.components[name] : undefined;
}

/** The component of a shot overlay, or undefined when the registry has no such overlay. */
export function overlayComponent(registry: MotionRegistry, name: string): ComponentType<MotionComponentProps> | undefined {
  return manifestEntry(registry, name)?.overlay ? registry.components[name] : undefined;
}
