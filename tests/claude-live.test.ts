// The host against the installed Claude Code, for real (ADR 0070, ST-168). Opt-in, like the GPU tests: it starts the
// binary under the user's own login or key and spends one short turn. Run it with
// `CORESLOPPER_CLAUDE_LIVE_TESTS=1 npx vitest run tests/claude-live.test.ts`. What the binary sends is also recorded in
// tests/fixtures/claude-code/, which tests/board-agent-start.test.ts replays on every run.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentHost, findClaude } from '../packages/cli/src/agent-host.ts';

const LIVE = process.env.CORESLOPPER_CLAUDE_LIVE_TESTS === '1';
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe.skipIf(!LIVE)('the installed Claude Code behind the host seam', () => {
  it('reports its session id with system/init and ends the turn with a result', async () => {
    expect(findClaude(), 'Claude Code is not installed: set CORESLOPPER_CLAUDE_BIN or put claude on the path').toBeDefined();
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claude-live-'));
    roots.push(root);
    const host = agentHost({ root });
    try {
      const started = await host.start('project', 'demo-song', 'Reply with the single word OK. Do not use any tool.');
      expect(started.state).toBe('running');
      // The turn ends with a result: the session is idle again, and Claude Code has named its session.
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.state).toBe('idle'), { timeout: 90_000, interval: 500 });
      const view = (await host.view('demo-song'))!;
      expect(view.session).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
      expect((await host.summary()).live).toBe(1);
    } finally {
      await host.close();
    }
    expect((await host.view('demo-song'))?.state).toBe('ended');
  }, 120_000);
});
