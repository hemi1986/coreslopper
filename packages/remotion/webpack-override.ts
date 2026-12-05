import type { WebpackOverrideFn } from '@remotion/bundler';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The core package uses NodeNext-style `./x.js` imports for `.ts` sources.
 * Let webpack resolve them so the composition can import browser-safe runtime
 * helpers from `@coreslopper/core/browser`.
 *
 * `lottie-web` resolves to its light SVG player, which has no expression
 * engine: the full build runs a Lottie file's expressions through `eval`
 * (ST-090; `validate` also refuses a file with expressions).
 *
 * `@coreslopper/local-motion` and `@coreslopper/local-motion-manifest` resolve to the workspace's local motion kit,
 * `local/motion/index.ts` and `manifest.ts`, and each to an empty module while its file does not exist (ADR 0065).
 */
const LOTTIE_LIGHT = 'lottie-web/build/player/lottie_light.js';

/** The module names of the local motion kit, with the workspace file each stands for. */
const LOCAL_MOTION = {
  '@coreslopper/local-motion': 'local/motion/index.ts',
  '@coreslopper/local-motion-manifest': 'local/motion/manifest.ts',
};

/** The override of a bundle of the workspace at `root`. */
export function webpackOverrideFor(root: string): WebpackOverrideFn {
  return (config) => {
    const empty = join(root, 'packages/remotion/src/motion/no-local-motion.ts');
    const aliases: [name: string, target: string][] = [['lottie-web', LOTTIE_LIGHT]];
    for (const [name, file] of Object.entries(LOCAL_MOTION)) {
      aliases.push([name, existsSync(join(root, file)) ? join(root, file) : empty]);
    }
    return {
      ...config,
      resolve: {
        ...config.resolve,
        alias: Array.isArray(config.resolve?.alias)
          ? [...config.resolve.alias, ...aliases.map(([name, alias]) => ({ name, alias, onlyModule: true }))]
          : { ...(config.resolve?.alias ?? {}), ...Object.fromEntries(aliases.map(([name, alias]) => [`${name}$`, alias])) },
        extensionAlias: {
          ...(config.resolve?.extensionAlias ?? {}),
          '.js': ['.ts', '.tsx', '.js'],
        },
      },
    };
  };
}
