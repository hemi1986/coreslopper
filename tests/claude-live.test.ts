// The host against the installed Claude Code, for real (ADR 0070, ST-168). Opt-in, like the GPU tests: it starts the
// binary under the user's own login or key and spends one short turn. Run it with
// `CORESLOPPER_CLAUDE_LIVE_TESTS=1 npx vitest run tests/claude-live.test.ts`. What the binary sends is also recorded in
// tests/fixtures/claude-code/, which tests/board-agent-start.test.ts replays on every run.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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

  it('stops a turn that waits on a permission request, and the session takes the next message (ST-170)', async () => {
    expect(findClaude(), 'Claude Code is not installed: set CORESLOPPER_CLAUDE_BIN or put claude on the path').toBeDefined();
    // A temporary folder is untrusted, so no rule allows the call: Claude Code asks, and the turn waits.
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claude-live-'));
    roots.push(root);
    const host = agentHost({ root });
    try {
      await host.start('project', 'demo-song', 'Run this exact command with the Bash tool and nothing else: touch stop-probe.txt');
      await vi.waitFor(async () => expect((await host.summary()).waiting).toBe(1), { timeout: 90_000, interval: 500 });
      const stopped = await host.stop('demo-song');
      expect(stopped.project).toBe('demo-song');
      // The request goes with the turn, and the session is live without a running turn.
      expect((await host.summary()).waiting).toBe(0);
      expect((await host.view('demo-song'))?.state).toBe('idle');
      // Claude Code ends the turn (a cost line, no error) and answers the next message.
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.conversation.some((entry) => entry.kind === 'cost')).toBe(true), { timeout: 30_000, interval: 250 });
      await host.send('demo-song', 'Reply with the single word OK. Do not use any tool.');
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.conversation.filter((entry) => entry.kind === 'cost')).toHaveLength(2), { timeout: 90_000, interval: 500 });
      const view = (await host.view('demo-song'))!;
      expect(view.state).toBe('idle');
      expect(view.conversation.some((entry) => entry.kind === 'error')).toBe(false);
      expect(view.conversation.filter((entry) => entry.stopped)).toHaveLength(1);
    } finally {
      await host.close();
    }
  }, 240_000);
  it('writes the rule Claude Code suggests when the user allows a call always, and asks no more for the same call (ST-172)', async () => {
    expect(findClaude(), 'Claude Code is not installed: set CORESLOPPER_CLAUDE_BIN or put claude on the path').toBeDefined();
    // A temporary folder is untrusted, so no rule of settings.json allows the call – but settings.local.json holds the rule it is given.
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claude-live-'));
    roots.push(root);
    const host = agentHost({ root });
    try {
      await host.start('project', 'demo-song', 'Run this exact command with the Bash tool and nothing else: touch always-probe.txt');
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.waiting).toHaveLength(1), { timeout: 90_000, interval: 500 });
      const asked = (await host.view('demo-song'))!.waiting![0]!;
      expect(asked.rule, 'Claude Code suggested no rule').toBeDefined();
      await host.decide('demo-song', asked.request!, 'always allow');
      // The call runs, the turn ends, and Claude Code has written the suggested rule where it writes it for a terminal session.
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.state).toBe('idle'), { timeout: 90_000, interval: 500 });
      const settings = JSON.parse(await readFile(join(root, '.claude', 'settings.local.json'), 'utf8')) as { permissions: { allow: string[] } };
      expect(settings.permissions.allow).toContain(asked.rule);
      // The same call again runs without a request.
      await host.send('demo-song', 'Run this exact command with the Bash tool and nothing else: touch always-probe.txt');
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.conversation.filter((entry) => entry.kind === 'cost')).toHaveLength(2), { timeout: 90_000, interval: 500 });
      expect((await host.view('demo-song'))?.conversation.filter((entry) => entry.kind === 'permission')).toHaveLength(1);
    } finally {
      await host.close();
    }
  }, 240_000);

  it('resumes an ended session under its id with its history (ST-174)', async () => {
    expect(findClaude(), 'Claude Code is not installed: set CORESLOPPER_CLAUDE_BIN or put claude on the path').toBeDefined();
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claude-live-'));
    roots.push(root);
    const host = agentHost({ root });
    try {
      await host.start('project', 'demo-song', 'Remember the word PELICAN. Reply with the single word OK. Do not use any tool.');
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.state).toBe('idle'), { timeout: 90_000, interval: 500 });
      const id = (await host.view('demo-song'))!.session!;
      await host.endSession('demo-song');
      await vi.waitFor(async () => expect((await host.offer('demo-song')).claim).toBeNull(), { timeout: 10_000, interval: 250 });

      // Claude Code takes the session up again: live under the same id, its earlier conversation first, then "Resumed".
      const resumed = await host.resume('project', 'demo-song');
      expect(resumed.session).toBe(id);
      const view = (await host.view('demo-song'))!;
      expect(view).toMatchObject({ state: 'idle', session: id });
      expect(view.conversation.at(-1)).toMatchObject({ resumed: true });
      // And it remembers: the resumed process has the conversation.
      await host.send('demo-song', 'Which word did I ask you to remember? Reply with that word only. Do not use any tool.');
      await vi.waitFor(async () => expect((await host.view('demo-song'))?.state).toBe('idle'), { timeout: 90_000, interval: 500 });
      expect((await host.view('demo-song'))?.conversation.some((entry) => entry.kind === 'assistant' && /pelican/i.test(entry.text))).toBe(true);
      await host.endSession('demo-song');
      await vi.waitFor(async () => expect((await host.offer('demo-song')).claim).toBeNull(), { timeout: 10_000, interval: 250 });

      // An id the board never kept is refused before Claude Code is asked, and the project stays free.
      await expect(host.resume('project', 'demo-song', '11111111-2222-4333-8444-555555555555')).rejects.toMatchObject({ reason: 'no-session' });
      expect((await host.summary()).live).toBe(0);
    } finally {
      await host.close();
    }
  }, 300_000);

  it('refuses a resume of a session Claude Code no longer has, and leaves the conversation as it was (ST-174)', async () => {
    expect(findClaude(), 'Claude Code is not installed: set CORESLOPPER_CLAUDE_BIN or put claude on the path').toBeDefined();
    // A session the board kept but Claude Code does not have: its conversation file says ended, under an id Claude Code never saw.
    const root = await mkdtemp(join(tmpdir(), 'coreslopper-claude-live-'));
    roots.push(root);
    const folder = join(root, '.cache', 'agent-sessions');
    await mkdir(folder, { recursive: true });
    const view = { project: 'demo-song', scope: 'project', state: 'ended', since: '2026-12-13T14:02:00.000Z', session: '11111111-2222-4333-8444-555555555555', endedAt: '2026-12-13T14:31:00.000Z', endReason: 'user', endText: 'Ended by you.', conversation: [{ kind: 'user', text: 'Hello', at: '2026-12-13T14:02:00.000Z' }] };
    await writeFile(join(folder, 'demo-song.conversation.json'), JSON.stringify(view));
    const host = agentHost({ root });
    try {
      await expect(host.resume('project', 'demo-song')).rejects.toMatchObject({ reason: 'gone', message: 'Claude Code no longer has this session. Start a new one.' });
      expect(await host.view('demo-song')).toMatchObject({ state: 'ended', conversation: view.conversation });
      expect((await host.summary()).live).toBe(0);
    } finally {
      await host.close();
    }
  }, 60_000);
});
