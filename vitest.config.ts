import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Tests that encode minutes of real media with ffmpeg on every core. Run beside the rest they starve the short ffmpeg
 * tests, whose one-second encodes then take over 30 s; they run as their own group after everything else.
 */
const HEAVY = ['tests/post-credits-render.test.ts', 'tests/post-credits-track.test.ts'];

export default defineConfig({
  resolve: {
    alias: {
      '@coreslopper/core/surface': fromRoot('./packages/core/src/surface.ts'),
      '@coreslopper/core/browser': fromRoot('./packages/core/src/browser.ts'),
      '@coreslopper/core': fromRoot('./packages/core/src/index.ts'),
      '@coreslopper/providers': fromRoot('./packages/providers/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    // One temp root per run, removed at the end (tests/helpers/temp-root.ts).
    globalSetup: ['tests/helpers/temp-root.ts'],
    testTimeout: 30_000,
    // The release calendar defaults to the computer's time zone; tests pin one.
    env: { TZ: 'Europe/Berlin' },
    projects: [
      {
        extends: true,
        test: {
          name: 'default',
          // local/ is a workspace's own folder (ADR 0065); its tests run with the rest.
          include: ['tests/**/*.test.ts', 'local/**/*.test.ts'],
          exclude: [...configDefaults.exclude, ...HEAVY],
          sequence: { groupOrder: 0 },
        },
      },
      { extends: true, test: { name: 'heavy', include: HEAVY, sequence: { groupOrder: 1 } } },
    ],
  },
});
