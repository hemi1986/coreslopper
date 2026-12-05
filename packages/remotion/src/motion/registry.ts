import type { ResolvedShot, StyleBible, Timing } from '@coreslopper/core';
import type { MotionManifest, MotionManifestEntry } from '@coreslopper/core/browser';
import type { ComponentType, ReactNode } from 'react';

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
