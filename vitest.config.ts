import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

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
    // local/ is a workspace's own folder (ADR 0065); its tests run with the rest.
    include: ['tests/**/*.test.ts', 'local/**/*.test.ts'],
    environment: 'node',
    // One temp root per run, removed at the end (tests/helpers/temp-root.ts).
    globalSetup: ['tests/helpers/temp-root.ts'],
    testTimeout: 30_000,
    // The release calendar defaults to the computer's time zone; tests pin one.
    env: { TZ: 'Europe/Berlin' },
  },
});
