import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Vitest global setup: one temporary root per test run. Every `tmpdir()` in a test, a worker, or a child process
 * (ffmpeg, the CLI) lands under it through TMPDIR, and the run removes it at the end – a test that forgets to clean up,
 * or times out mid-write, leaves nothing behind in the system's temp folder.
 */
export default function setup(): () => void {
  const root = mkdtempSync(join(tmpdir(), 'coreslopper-test-'));
  const previous = process.env.TMPDIR;
  process.env.TMPDIR = root;
  return () => {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
    if (process.env.CORESLOPPER_KEEP_TEST_TMP) return;
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  };
}
