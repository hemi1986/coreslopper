// The workspace hook that brings a new review round into a running session (ST-086): after a tool step of the main
// session it prints each open round once as additionalContext and records it in .claude/state/announced-rounds.json;
// a subagent's tool step and a workspace without an open round print nothing.
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The hook ships at .claude/hooks/; in the upstream repository it lies in the workspace payload.
const HOOK = resolve(existsSync('workspace/.claude/hooks/announce-rounds.mjs') ? 'workspace/.claude/hooks/announce-rounds.mjs' : '.claude/hooks/announce-rounds.mjs');

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-announce-'));
  temporary.push(ws);
  await mkdir(join(ws, 'projects', 'demo', 'review', 'rounds'), { recursive: true });
  return ws;
}

const rounds = (ws: string) => join(ws, 'projects', 'demo', 'review', 'rounds');

async function shotRound(ws: string, n: number): Promise<void> {
  await writeFile(join(rounds(ws), `${String(n).padStart(3, '0')}.json`), JSON.stringify({
    version: 1, round: n, source: 'contact-sheet', submitted_at: '2026-11-29T10:00:00.000Z',
    notes: [{ id: 'n1', shot: 'shot-004', section: 'intro', text: 'darker' }],
  }));
}

async function renderRound(ws: string, n: number, answered: boolean): Promise<void> {
  const name = String(n).padStart(3, '0');
  await writeFile(join(rounds(ws), `${name}.json`), JSON.stringify({
    version: 1, round: n, video: '16x9.mp4', fps: 30, submitted_at: '2026-11-20T10:00:00.000Z',
    notes: [{ id: `r${n}`, frame: 30, seconds: 1, time: '00:01.000', shots: ['shot-001'], text: 'earlier' }],
  }));
  if (answered) {
    await writeFile(join(rounds(ws), `${name}.replies.json`), JSON.stringify({ version: 1, round: n, answered_at: '2026-11-20T11:00:00.000Z', notes: [{ id: `r${n}`, status: 'fixed', reply: 'Done.' }] }));
  }
}

/** One tool step: the hook with its payload on stdin, in the workspace. */
function toolStep(ws: string, payload: Record<string, unknown> = {}): { stdout: string; status: number | null; ms: number } {
  const started = performance.now();
  const result = spawnSync(process.execPath, [HOOK], {
    cwd: ws,
    input: JSON.stringify({ session_id: 's1', hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: ws, ...payload }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: ws },
  });
  return { stdout: result.stdout, status: result.status, ms: performance.now() - started };
}

describe('announce-rounds hook', () => {
  it('prints an open round once in the main session and nothing on the next tool step', async () => {
    const ws = await workspace();
    await renderRound(ws, 1, true);
    await renderRound(ws, 2, true);
    await shotRound(ws, 3);

    const first = toolStep(ws);
    expect(first.status).toBe(0);
    const output = JSON.parse(first.stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(output.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(output.hookSpecificOutput.additionalContext).toBe(
      'Review round 3 of demo from the contact sheet is open: answer it after your current step, as /video-next describes.',
    );
    expect(JSON.parse(await readFile(join(ws, '.claude', 'state', 'announced-rounds.json'), 'utf8'))).toEqual({ version: 1, announced: { demo: [3] } });

    const second = toolStep(ws);
    expect([second.status, second.stdout]).toEqual([0, '']);

    // A later round is new again; the announced one stays quiet.
    await renderRound(ws, 4, false);
    expect(JSON.parse(toolStep(ws).stdout).hookSpecificOutput.additionalContext).toBe(
      'Review round 4 of demo on 16x9.mp4 is open: answer it after your current step, as /video-next describes.',
    );
  });

  it("prints nothing for a subagent's tool step and nothing without an open round", async () => {
    const ws = await workspace();
    await renderRound(ws, 1, true);
    expect(toolStep(ws).stdout).toBe('');

    await shotRound(ws, 2);
    const subagent = toolStep(ws, { agent_id: 'a1b2c3', agent_type: 'stage-runner' });
    expect([subagent.status, subagent.stdout]).toEqual([0, '']);
    expect(existsSync(join(ws, '.claude', 'state', 'announced-rounds.json'))).toBe(false);

    // The main session still gets it: the subagent's step did not use it up.
    expect(toolStep(ws).stdout).toContain('Review round 2 of demo from the contact sheet is open');
  });

  it('counts a round open until its replies answer every note, and an unreadable round as open', async () => {
    const ws = await workspace();
    await writeFile(join(rounds(ws), '001.json'), JSON.stringify({
      version: 1, round: 1, source: 'contact-sheet', submitted_at: '2026-11-29T10:00:00.000Z',
      notes: [{ id: 'n1', shot: 'shot-004', section: 'intro', text: 'a' }, { id: 'n2', shot: 'shot-005', section: 'intro', text: 'b' }],
    }));
    await writeFile(join(rounds(ws), '001.replies.json'), JSON.stringify({ version: 1, round: 1, answered_at: 'x', notes: [{ id: 'n1', status: 'fixed', reply: 'Done.' }] }));
    await writeFile(join(rounds(ws), '002.json'), '{ not json');
    const context = JSON.parse(toolStep(ws).stdout).hookSpecificOutput.additionalContext as string;
    expect(context.split('\n')).toEqual([
      'Review round 1 of demo from the contact sheet is open: answer it after your current step, as /video-next describes.',
      'Review round 2 of demo (its file cannot be read) is open: answer it after your current step, as /video-next describes.',
    ]);
  });

  it('stays under 100 ms and ignores a payload that is not JSON', async () => {
    const ws = await workspace();
    for (let n = 1; n <= 30; n++) await renderRound(ws, n, true);
    const { announce } = (await import(HOOK)) as { announce: (workspace: string, payload: unknown) => string[] };
    announce(ws, {});
    // The hook's own work, without the node start: a few directory listings and file reads.
    const timings = [0, 1, 2].map(() => {
      const started = performance.now();
      announce(ws, {});
      return performance.now() - started;
    });
    expect(Math.min(...timings)).toBeLessThan(100);

    const garbage = spawnSync(process.execPath, [HOOK], { cwd: ws, input: 'nope', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
    expect([garbage.status, garbage.stdout]).toEqual([0, '']);
  });
});
