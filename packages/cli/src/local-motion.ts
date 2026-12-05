import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BUILTIN_MOTION,
  LOCAL_MOTION_COMPONENTS,
  LOCAL_MOTION_MANIFEST,
  LOCAL_MOTION_WITHOUT_MANIFEST,
  ValidationError,
  asErrorMessage,
  localMotionManifest,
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

/**
 * Loads `local/motion/manifest.ts` of the workspace and merges it with the built-in manifest. The component module
 * beside it is React and loads in the render bundle only, which refuses one that does not fit the manifest.
 */
export async function loadMotionRegistry(root = repoRoot()): Promise<LoadedMotionRegistry> {
  const file = join(root, LOCAL_MOTION_MANIFEST);
  if (!existsSync(file)) {
    if (existsSync(join(root, LOCAL_MOTION_COMPONENTS))) throw new ValidationError(LOCAL_MOTION_WITHOUT_MANIFEST);
    return { manifest: BUILTIN_MOTION, local: [] };
  }
  const local = localMotionManifest(await defaultExport(file, root));
  return { manifest: mergeMotionRegistry(BUILTIN_MOTION, local), local: Object.keys(local) };
}

async function defaultExport(file: string, root: string): Promise<unknown> {
  // Node caches a module by its URL: the query reads a changed manifest again in a long-running process (the board).
  // No dot in it: Vite (a workspace's tests) would read what follows the last one as the file's extension.
  const url = `${pathToFileURL(file).href}?mtime=${String(statSync(file).mtimeMs).replace('.', '-')}`;
  try {
    try {
      return ((await import(/* @vite-ignore */ url)) as { default?: unknown }).default;
    } catch (error) {
      // The npx CLI runs on plain Node, which cannot load the workspace's TypeScript; the workspace's tsx can.
      const require = createRequire(join(root, 'package.json'));
      let tsx: typeof import('tsx/esm/api');
      try {
        tsx = require('tsx/esm/api') as typeof import('tsx/esm/api');
      } catch {
        throw error;
      }
      const loaded = await tsx.tsImport(url, { parentURL: url, tsconfig: join(root, 'tsconfig.json') });
      return (loaded as { default?: unknown }).default;
    }
  } catch (error) {
    throw new ValidationError(`${LOCAL_MOTION_MANIFEST} could not be loaded: ${asErrorMessage(error)}`);
  }
}
