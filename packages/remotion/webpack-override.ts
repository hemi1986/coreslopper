import type { WebpackOverrideFn } from '@remotion/bundler';

/**
 * The core package uses NodeNext-style `./x.js` imports for `.ts` sources.
 * Let webpack resolve them so the composition can import browser-safe runtime
 * helpers from `@coreslopper/core/browser`.
 *
 * `lottie-web` resolves to its light SVG player, which has no expression
 * engine: the full build runs a Lottie file's expressions through `eval`
 * (ST-090; `validate` also refuses a file with expressions).
 */
const LOTTIE_LIGHT = 'lottie-web/build/player/lottie_light.js';

export const webpackOverride: WebpackOverrideFn = (config) => ({
  ...config,
  resolve: {
    ...config.resolve,
    alias: Array.isArray(config.resolve?.alias)
      ? [...config.resolve.alias, { name: 'lottie-web', alias: LOTTIE_LIGHT, onlyModule: true }]
      : { ...(config.resolve?.alias ?? {}), 'lottie-web$': LOTTIE_LIGHT },
    extensionAlias: {
      ...(config.resolve?.extensionAlias ?? {}),
      '.js': ['.ts', '.tsx', '.js'],
    },
  },
});
