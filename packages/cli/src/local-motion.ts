import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BUILTIN_MOTION,
  LOCAL_MOTION_MANIFEST,
  mergeMotionRegistry,
  repoRoot,
  type MotionManifest,
} from '@coreslopper/core';

/** The motion registry of a run: the built-in components, and the workspace's local ones beside them (ADR 0065). */
export interface LoadedMotionRegistry {
  manifest: MotionManifest;
  /** The names of the local motion kit's components. */
  local: string[];
}

export async function loadMotionRegistry(root = repoRoot()): Promise<LoadedMotionRegistry> {
  const file = join(root, LOCAL_MOTION_MANIFEST);
  if (!existsSync(file)) return { manifest: BUILTIN_MOTION, local: [] };
  const local = ((await import(/* @vite-ignore */ pathToFileURL(file).href)) as { default: MotionManifest }).default;
  return { manifest: mergeMotionRegistry(BUILTIN_MOTION, local), local: Object.keys(local) };
}
