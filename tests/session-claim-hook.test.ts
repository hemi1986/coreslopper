// The workspace hook that records a terminal session's activity on a project (ST-173, CMD-RecordTerminalActivity): after a
// tool step it writes the project's session claim (origin terminal, the session, the last activity), warns a session that
// touches a project another live session holds – once in 5 minutes, never blocking – and claims nothing for a headless
// review run. The board's side of the claim is in tests/board-agent-start.test.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BOARD_ANSWER_ANNOUNCE_AFTER_MS, BoardQuestionSchema, SessionClaimSchema, TERMINAL_CLAIM_MINUTES } from '@coreslopper/core';
import { procStartTime } from '../packages/cli/src/agent-host.ts';
import { HEADLESS_REVIEW_ENV, claudeRunner } from '../packages/cli/src/claude-agent.ts';
import { NOW, board, cleanup } from './helpers/agent-board.ts';

// The hook ships at .claude/hooks/; in the upstream repository it lies in the workspace payload.
const HOOK = resolve(existsSync('workspace/.claude/hooks/session-claim.mjs') ? 'workspace/.claude/hooks/session-claim.mjs' : '.claude/hooks/session-claim.mjs');
type Hook = {
  record(
    workspace: string,
    payload: unknown,
    options?: {
      now?: Date;
      env?: Record<string, string>;
      exists?: (path: string) => boolean;
      sameFolder?: (a: string, b: string) => boolean;
      beforeRename?: () => void;
    },
  ): { claimed: string[]; warnings: string[] };
  projectsTouched(
    workspace: string,
    payload: unknown,
    exists?: (path: string) => boolean,
    sameFolder?: (a: string, b: string) => boolean,
  ): string[];
  liveClaim(workspace: string, slug: string, now: Date): Record<string, unknown> | undefined;
  sameFolderOnDisk(a: string, b: string): boolean;
  isLive(claim: Record<string, unknown>, now: Date): boolean;
  announceAnswers(workspace: string, payload: unknown, options?: { now?: Date; env?: Record<string, string> }): string[];
  TERMINAL_CLAIM_MINUTES: number;
  ANNOUNCE_AFTER_MS: number;
  HEADLESS_ENV: string;
};
const hook = (await import(HOOK)) as Hook;

const temporary: string[] = [];
afterEach(async () => {
  await cleanup();
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function workspace(): Promise<string> {
  const ws = await mkdtemp(join(tmpdir(), 'coreslopper-claim-'));
  temporary.push(ws);
  await mkdir(join(ws, 'projects', 'demo-song'), { recursive: true });
  await mkdir(join(ws, 'projects', 'other'), { recursive: true });
  return ws;
}

const claimFile = (ws: string, slug: string) => join(ws, '.cache', 'agent-sessions', `${slug}.json`);
const readClaim = async (ws: string, slug: string) => JSON.parse(await readFile(claimFile(ws, slug), 'utf8'));
const minutesAfter = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const clock = (at: Date) => `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
const edit = (ws: string, file: string, session = 'terminal-1') => ({ session_id: session, cwd: ws, tool_name: 'Edit', tool_input: { file_path: join(ws, file) } });
const bash = (ws: string, command: string, session = 'terminal-1') => ({ session_id: session, cwd: ws, tool_name: 'Bash', tool_input: { command } });

/** A hosted session's claim, as the board writes it: its Claude Code process is this test's. */
async function hostedClaim(ws: string, slug: string, since: Date, session = 'hosted-1'): Promise<void> {
  await mkdir(join(ws, '.cache', 'agent-sessions'), { recursive: true });
  await writeFile(claimFile(ws, slug), JSON.stringify({ project: slug, origin: 'board', session, since: since.toISOString(), pid: process.pid, board: process.pid }));
}

/** A terminal session's live claim on `slug`, its last activity now, as the hook writes it. */
async function terminalClaim(ws: string, slug: string, session = 'terminal-1', at = new Date()): Promise<void> {
  await mkdir(join(ws, '.cache', 'agent-sessions'), { recursive: true });
  await writeFile(claimFile(ws, slug), JSON.stringify({ project: slug, origin: 'terminal', session, since: at.toISOString(), lastActivity: at.toISOString() }));
}

const questionFile = (ws: string, slug = 'demo-song', key = 's012-still') => join(ws, 'projects', slug, 'review', 'questions', `${key}.json`);

/** The question "s012-still" of `slug`, answered "use" with the candidate "b" at `answeredAt` (or dismissed then), not delivered. */
async function answeredQuestion(ws: string, answeredAt: Date, fields: Record<string, unknown> = {}, slug = 'demo-song'): Promise<void> {
  await mkdir(join(ws, 'projects', slug, 'review', 'questions'), { recursive: true });
  await writeFile(
    questionFile(ws, slug),
    JSON.stringify({
      key: 's012-still',
      title: 'Shot 12: which still?',
      surface: [],
      asked_at: new Date(answeredAt.getTime() - 40 * 60_000).toISOString(),
      asked_by: 'terminal',
      session: 'terminal-1',
      status: 'answered',
      answer: { action: 'use', context: { candidate: 'b' }, data: { candidate: 'b' } },
      answered_at: answeredAt.toISOString(),
      ...fields,
    }),
  );
}

/** One tool step through the real hook process: what it printed as context, or '' when it printed nothing. */
function step(ws: string, payload: unknown): string {
  const printed = spawnSync(process.execPath, [HOOK], { cwd: ws, input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
  expect(printed.status).toBe(0);
  return printed.stdout === '' ? '' : (JSON.parse(printed.stdout).hookSpecificOutput.additionalContext as string);
}

describe('session hook: an answer nobody waited for (CMD-AnnounceBoardAnswer)', () => {
  it('ST-175: A terminal session is told at its next tool use', async () => {
    const ws = await workspace();
    await terminalClaim(ws, 'demo-song');
    await answeredQuestion(ws, new Date(Date.now() - 60_000));

    const first = step(ws, bash(ws, 'ls'));
    const second = step(ws, bash(ws, 'ls'));

    expect(first).toBe('The user answered the board question "s012-still" (Shot 12: which still?): use {"candidate":"b"}');
    expect(second).toBe('');
    const question = JSON.parse(await readFile(questionFile(ws), 'utf8'));
    expect(question).toMatchObject({ status: 'answered', delivered_to: 'hook' });
    expect(Date.parse(question.delivered_at)).toBeGreaterThan(Date.now() - 60_000);
  });

  it('tells nothing before 5 seconds have passed, nor a session that holds no live claim of the project, a subagent or a review run', async () => {
    const ws = await workspace();
    const answeredAt = new Date(NOW.getTime() - 4_000);
    await answeredQuestion(ws, answeredAt);
    await terminalClaim(ws, 'demo-song', 'terminal-1', NOW);
    const announce = (payload: unknown, now = NOW, env: Record<string, string> = {}) => hook.announceAnswers(ws, payload, { now, env });

    expect(hook.ANNOUNCE_AFTER_MS).toBe(BOARD_ANSWER_ANNOUNCE_AFTER_MS);
    // 4 seconds after the answer an ask that waits may still take it.
    expect(announce(bash(ws, 'ls'))).toEqual([]);
    const later = new Date(NOW.getTime() + 2_000);
    // Another session, a subagent of this one, a review run: nothing; nor a claim that lapsed.
    expect(announce(bash(ws, 'ls', 'terminal-2'), later)).toEqual([]);
    expect(announce({ ...bash(ws, 'ls'), agent_id: 'a-1' }, later)).toEqual([]);
    expect(announce(bash(ws, 'ls'), later, { [hook.HEADLESS_ENV]: '1' })).toEqual([]);
    expect(announce(bash(ws, 'ls'), new Date(NOW.getTime() + TERMINAL_CLAIM_MINUTES * 60_000))).toEqual([]);
    // A hosted session's answers are the board's to send.
    await hostedClaim(ws, 'demo-song', NOW, 'terminal-1');
    expect(announce(bash(ws, 'ls'), later)).toEqual([]);
    expect(JSON.parse(await readFile(questionFile(ws), 'utf8'))).not.toHaveProperty('delivered_at');
  });

  it('tells a dismissal, passes a question whose lock another process holds and tells it at the next step, and skips a file that is no question', async () => {
    const ws = await workspace();
    await terminalClaim(ws, 'demo-song', 'terminal-1', NOW);
    await answeredQuestion(ws, new Date(NOW.getTime() - 60_000), { status: 'dismissed', answer: undefined, answered_at: undefined, dismissed_at: new Date(NOW.getTime() - 60_000).toISOString() });
    await writeFile(join(ws, 'projects', 'demo-song', 'review', 'questions', 'broken.json'), '{ nope');
    const lock = join(ws, 'projects', 'demo-song', 'review', '.questions.lock');
    await writeFile(lock, '');

    expect(hook.announceAnswers(ws, bash(ws, 'ls'), { now: NOW, env: {} })).toEqual([]);
    await rm(lock);
    expect(hook.announceAnswers(ws, bash(ws, 'ls'), { now: NOW, env: {} })).toEqual(['The user dismissed the board question "s012-still" (Shot 12: which still?).']);
    const question = JSON.parse(await readFile(questionFile(ws), 'utf8'));
    expect(question).toMatchObject({ status: 'dismissed', delivered_at: NOW.toISOString(), delivered_to: 'hook' });
    // The board reads what the hook wrote as a board question.
    expect(BoardQuestionSchema.safeParse(question).success).toBe(true);
    expect(await readdir(join(ws, 'projects', 'demo-song', 'review', 'questions'))).toEqual(['broken.json', 's012-still.json']);
    expect(existsSync(lock)).toBe(false);
  });

  it('reads only a regular question file of at most 512 KB', async () => {
    const ws = await workspace();
    await terminalClaim(ws, 'demo-song', 'terminal-1', NOW);
    await answeredQuestion(ws, new Date(NOW.getTime() - 60_000), { padding: 'x'.repeat(512 * 1024) });
    const fifo = join(ws, 'projects', 'demo-song', 'review', 'questions', 'pipe.json');
    expect(spawnSync('mkfifo', [fifo]).status).toBe(0);

    // A FIFO would block a read until the hook's timeout; a file over the board's limit is no question it reads.
    expect(hook.announceAnswers(ws, bash(ws, 'ls'), { now: NOW, env: {} })).toEqual([]);
    expect(JSON.parse(await readFile(questionFile(ws), 'utf8'))).not.toHaveProperty('delivered_at');
  });
});

describe('session-claim hook (CMD-RecordTerminalActivity)', () => {
  it("ST-173: A terminal session's edit claims the project", async () => {
    const ws = await workspace();

    const result = hook.record(ws, edit(ws, 'projects/demo-song/brief.md'), { now: NOW, env: {} });

    expect(result).toEqual({ claimed: ['demo-song'], warnings: [] });
    const claim = await readClaim(ws, 'demo-song');
    expect(claim).toEqual({ project: 'demo-song', origin: 'terminal', session: 'terminal-1', since: NOW.toISOString(), lastActivity: NOW.toISOString() });
    // The board reads it as it reads its own claims.
    expect(SessionClaimSchema.parse(claim)).toMatchObject({ origin: 'terminal', session: 'terminal-1' });
    expect(hook.TERMINAL_CLAIM_MINUTES).toBe(TERMINAL_CLAIM_MINUTES);
    // The next step of the same session refreshes the activity and keeps the start.
    hook.record(ws, edit(ws, 'projects/demo-song/brief.md'), { now: minutesAfter(4), env: {} });
    expect(await readClaim(ws, 'demo-song')).toMatchObject({ since: NOW.toISOString(), lastActivity: minutesAfter(4).toISOString() });
    // Nothing else is written beside the claim: the board's scan sees one file.
    expect(await readdir(join(ws, '.cache', 'agent-sessions'))).toEqual(['demo-song.json']);
  });

  it('ST-173: A terminal claim lapses after 10 quiet minutes', async () => {
    const { root, get, start } = await board(['demo-song']);
    hook.record(root, edit(root, 'projects/demo-song/brief.md'), { now: new Date(NOW.getTime() - 11 * 60_000), env: {} });

    const opened = await get('/api/production/projects/demo-song');

    expect(opened.body.next.session).toEqual({ startable: true, claim: null });
    expect((await start('projects', 'demo-song', 'go')).status).toBe(201);
    // A claim of 3 quiet minutes still holds the project.
    const held = await board(['demo-song']);
    hook.record(held.root, edit(held.root, 'projects/demo-song/brief.md'), { now: new Date(NOW.getTime() - 3 * 60_000), env: {} });
    expect((await held.get('/api/production/projects/demo-song')).body.next.session).toMatchObject({ startable: false, claim: { origin: 'terminal' } });
  });

  it('ST-173: A second session on a claimed project is warned once', async () => {
    const ws = await workspace();
    const since = new Date(2026, 11, 13, 14, 2);
    await hostedClaim(ws, 'demo-song', since);
    const step = bash(ws, 'npm run cli -- status projects/demo-song');
    const text = 'A board session is working on projects/demo-song (since 14:02). Stop and tell the user: two sessions on one project overwrite each other.';
    expect(clock(since)).toBe('14:02');

    const first = hook.record(ws, step, { now: since, env: {} });
    const second = hook.record(ws, step, { now: new Date(since.getTime() + 30_000), env: {} });

    expect(first.warnings).toEqual([text]);
    expect(second.warnings).toEqual([]);
    // The claim still belongs to the hosted session, and the hook printed through the real process the same way.
    expect(await readClaim(ws, 'demo-song')).toMatchObject({ origin: 'board', session: 'hosted-1' });
    const printed = spawnSync(process.execPath, [HOOK], { cwd: ws, input: JSON.stringify(bash(ws, 'ls projects/demo-song', 'terminal-2')), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
    expect(printed.status).toBe(0);
    expect(JSON.parse(printed.stdout).hookSpecificOutput).toEqual({ hookEventName: 'PostToolUse', additionalContext: expect.stringMatching(/^A board session is working on projects\/demo-song \(since \d\d:\d\d\)\. Stop and tell the user: two sessions on one project overwrite each other\.$/) });
  });

  it('ST-173: An art-director run claims nothing', async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'other', NOW);
    const read = { session_id: 'review-1', cwd: ws, tool_name: 'Read', tool_input: { file_path: join(ws, 'projects/demo-song/assets/shot-001.png') } };

    // The review runs set the variable the hook reads; the runner sets it in the environment of `claude -p`.
    expect(hook.HEADLESS_ENV).toBe(HEADLESS_REVIEW_ENV);
    const headless = { [HEADLESS_REVIEW_ENV]: '1' };
    const result = hook.record(ws, read, { now: NOW, env: headless });
    const onClaimed = hook.record(ws, bash(ws, 'cat projects/other/state.json', 'review-1'), { now: NOW, env: headless });
    const printed = spawnSync(process.execPath, [HOOK], { cwd: ws, input: JSON.stringify(read), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws, ...headless } });

    expect(result).toEqual({ claimed: [], warnings: [] });
    expect(onClaimed).toEqual({ claimed: [], warnings: [] });
    expect(printed.stdout).toBe('');
    expect(existsSync(claimFile(ws, 'demo-song'))).toBe(false);
    expect(existsSync(join(ws, '.cache', 'agent-session-warnings'))).toBe(false);
  });

  it('the real runner of the review agents starts claude with the variable the hook reads (scenario: an art-director run claims nothing)', async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'other', new Date());
    const out = await mkdtemp(join(tmpdir(), 'coreslopper-claim-run-'));
    temporary.push(out);
    // The "claude" of this test reads a project's files and a claimed project's state, as the art director does, and hands the hook
    // the payloads of those tool steps in the environment it was started with.
    const steps = [
      { session_id: 'review-1', cwd: ws, tool_name: 'Read', tool_input: { file_path: join(ws, 'projects/demo-song/assets/shot-001.png') } },
      { session_id: 'review-1', cwd: ws, tool_name: 'Bash', tool_input: { command: 'cat projects/other/state.json' } },
    ];
    await writeFile(join(out, 'steps.json'), JSON.stringify(steps));
    const script = join(out, 'claude');
    await writeFile(
      script,
      `#!/bin/sh
printf '%s' "$${HEADLESS_REVIEW_ENV}" > "${out}/env"
for n in 0 1; do
  node -e 'process.stdout.write(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[Number(process.argv[2])]))' "${out}/steps.json" $n | CLAUDE_PROJECT_DIR="${ws}" node "${HOOK}" >> "${out}/hook.out"
done
echo '{"result":"ok"}'
`,
    );
    await chmod(script, 0o755);
    const previous = { bin: process.env.CORESLOPPER_CLAUDE_BIN, headless: process.env[HEADLESS_REVIEW_ENV] };
    process.env.CORESLOPPER_CLAUDE_BIN = script;
    delete process.env[HEADLESS_REVIEW_ENV];
    try {
      await claudeRunner(ws, [], { agent: 'art-director', label: 'Art-director review' })('judge this');
    } finally {
      for (const [name, value] of [['CORESLOPPER_CLAUDE_BIN', previous.bin], [HEADLESS_REVIEW_ENV, previous.headless]] as const) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }

    // The run's environment carries the variable the hook reads, so the hook of every step stayed silent and wrote nothing.
    expect(await readFile(join(out, 'env'), 'utf8')).toBe('1');
    expect(await readFile(join(out, 'hook.out'), 'utf8')).toBe('');
    expect(existsSync(claimFile(ws, 'demo-song'))).toBe(false);
    expect(existsSync(join(ws, '.cache', 'agent-session-warnings'))).toBe(false);
  });
});

describe('session-claim hook: which project a step touches', () => {
  it('reads a file path under a project and a command that names one, each project once', async () => {
    const ws = await workspace();
    const touched = (payload: unknown) => hook.projectsTouched(ws, payload);
    expect(touched(edit(ws, 'projects/demo-song/brief.md'))).toEqual(['demo-song']);
    expect(touched({ cwd: join(ws, 'projects', 'other'), tool_input: { file_path: 'notes.md' } })).toEqual(['other']);
    expect(touched({ cwd: ws, tool_input: { path: 'projects/other' } })).toEqual(['other']);
    expect(touched(bash(ws, 'npm run cli -- status projects/demo-song'))).toEqual(['demo-song']);
    expect(touched(bash(ws, `cat ./projects/other/state.json && ls "${ws}/projects/demo-song" projects/other`))).toEqual(['other', 'demo-song']);
    // Not a project of this workspace, no folder, or no project at all.
    expect(touched(bash(ws, 'ls /elsewhere/projects/demo-song ../projects/demo-song x/projects/other'))).toEqual([]);
    expect(touched(bash(ws, 'rm -r projects/gone'))).toEqual([]);
    expect(touched(edit(ws, 'config/defaults.yaml'))).toEqual([]);
    expect(touched(edit(ws, 'projects/Demo_Song/x.md'))).toEqual([]);
    expect(touched({ cwd: ws, tool_name: 'Grep', tool_input: { pattern: 'projects/demo-song' } })).toEqual([]);
    expect(touched({ cwd: ws })).toEqual([]);
  });

  it('records each project of a step that names several', async () => {
    const ws = await workspace();
    const result = hook.record(ws, bash(ws, 'diff projects/demo-song/brief.md projects/other/brief.md'), { now: NOW, env: {} });
    expect(result.claimed).toEqual(['demo-song', 'other']);
    expect((await readClaim(ws, 'other')).session).toBe('terminal-1');
  });
});

describe('session-claim hook: the rules around the claim', () => {
  it("leaves a hosted session's own steps and its claim alone", async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'demo-song', NOW);
    const before = await readFile(claimFile(ws, 'demo-song'), 'utf8');

    const result = hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'hosted-1'), { now: minutesAfter(2), env: {} });

    expect(result).toEqual({ claimed: [], warnings: [] });
    expect(await readFile(claimFile(ws, 'demo-song'), 'utf8')).toBe(before);
  });

  it("warns a terminal session about another terminal's claim, again after 5 minutes, and never takes the claim", async () => {
    const ws = await workspace();
    hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-1'), { now: NOW, env: {} });
    const second = (minutes: number) => hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-2'), { now: minutesAfter(minutes), env: {} });

    expect(second(1).warnings).toEqual([`A terminal session is working on projects/demo-song (since ${clock(NOW)}). Stop and tell the user: two sessions on one project overwrite each other.`]);
    expect(second(2).warnings).toEqual([]);
    expect(second(5).warnings).toEqual([]);
    expect(second(6.5).warnings).toHaveLength(1);
    expect((await readClaim(ws, 'demo-song')).session).toBe('terminal-1');
    // The marker records when the session was told and who held the claim (EVT-SecondSessionWarned).
    const warned = JSON.parse(await readFile(join(ws, '.cache', 'agent-session-warnings', 'demo-song', 'terminal-2'), 'utf8'));
    expect(warned).toEqual({ warnedAt: minutesAfter(6.5).toISOString(), claimHolder: 'terminal-1' });
  });

  it('takes over a lapsed claim, a claim of a dead hosted session and an unreadable one', async () => {
    const ws = await workspace();
    hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-1'), { now: NOW, env: {} });
    expect(hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-2'), { now: minutesAfter(11), env: {} })).toEqual({ claimed: ['demo-song'], warnings: [] });
    expect(await readClaim(ws, 'demo-song')).toMatchObject({ session: 'terminal-2', since: minutesAfter(11).toISOString() });

    await writeFile(claimFile(ws, 'demo-song'), JSON.stringify({ project: 'demo-song', origin: 'board', session: 'hosted-1', since: NOW.toISOString(), pid: 2 ** 22 + 1, board: 1 }));
    expect(hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-3'), { now: NOW, env: {} }).claimed).toEqual(['demo-song']);

    await writeFile(claimFile(ws, 'demo-song'), '{ not json');
    expect(hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-4'), { now: NOW, env: {} }).claimed).toEqual(['demo-song']);
  });

  it("does not warn a subagent's step, and records nothing without a session id", async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'demo-song', NOW);
    const helper = { ...edit(ws, 'projects/demo-song/brief.md', 'terminal-1'), agent_id: 'a1' };
    expect(hook.record(ws, helper, { now: NOW, env: {} })).toEqual({ claimed: [], warnings: [] });
    // The main session's next step is the one that is told.
    expect(hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-1'), { now: NOW, env: {} }).warnings).toHaveLength(1);

    expect(hook.record(ws, { cwd: ws, tool_input: { file_path: join(ws, 'projects/other/x.md') } }, { now: NOW, env: {} })).toEqual({ claimed: [], warnings: [] });
    expect(hook.record(ws, { ...edit(ws, 'projects/other/x.md', '../../etc') }, { now: NOW, env: {} })).toEqual({ claimed: [], warnings: [] });
    expect(existsSync(claimFile(ws, 'other'))).toBe(false);
  });

  it('is registered after every tool step with a short timeout, runs from a project folder, and never fails a step', async () => {
    const ws = await workspace();
    const settingsFile = existsSync('workspace/.claude/settings.json') ? 'workspace/.claude/settings.json' : '.claude/settings.json';
    const settings = JSON.parse(await readFile(settingsFile, 'utf8')) as { hooks: { PostToolUse: Array<{ matcher: string; hooks: Array<{ command: string; timeout?: number }> }> } };
    const entry = settings.hooks.PostToolUse.find((candidate) => candidate.hooks.some((registered) => registered.command.includes('session-claim.mjs')))!;
    const registered = entry.hooks.find((candidate) => candidate.command.includes('session-claim.mjs'))!;
    expect(entry.matcher).toBe('*');
    expect(registered.timeout).toBeLessThanOrEqual(5);

    await mkdir(join(ws, '.claude', 'hooks'), { recursive: true });
    await writeFile(join(ws, '.claude', 'hooks', 'session-claim.mjs'), await readFile(HOOK, 'utf8'));
    const cwd = join(ws, 'projects', 'demo-song');
    const started = performance.now();
    const result = spawnSync('sh', ['-c', registered.command], { cwd, input: JSON.stringify({ session_id: 's1', cwd, tool_name: 'Read', tool_input: { file_path: 'brief.md' } }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
    expect(result.status).toBe(0);
    expect(performance.now() - started).toBeLessThan(2000);
    expect((await readClaim(ws, 'demo-song')).session).toBe('s1');

    const garbage = spawnSync(process.execPath, [HOOK], { cwd: ws, input: 'nope', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
    expect([garbage.status, garbage.stdout]).toEqual([0, '']);
    const broken = spawnSync(process.execPath, [HOOK], { cwd: ws, input: JSON.stringify(edit(ws, 'projects/demo-song/x.md')), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: join(ws, 'missing') } });
    expect([broken.status, broken.stdout]).toEqual([0, '']);
  });

  it('warns once when parallel tool steps run the hook at the same time', async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'demo-song', NOW);
    const run = () =>
      new Promise<string>((resolvePromise) => {
        const child = spawn(process.execPath, [HOOK], { cwd: ws, env: { ...process.env, CLAUDE_PROJECT_DIR: ws } });
        let out = '';
        child.stdout.on('data', (chunk) => (out += chunk));
        child.on('close', () => resolvePromise(out));
        child.stdin.end(JSON.stringify(edit(ws, 'projects/demo-song/brief.md', 'terminal-1')));
      });
    const outputs = await Promise.all(Array.from({ length: 8 }, run));
    expect(outputs.filter((out) => out.includes('A board session is working on projects/demo-song')).length).toBe(1);
  });
});

describe('session-claim hook: the review round 1 fixes', () => {
  it('runs as registered when the workspace is reached through a symlink', async () => {
    const ws = await workspace();
    const linkParent = await mkdtemp(join(tmpdir(), 'coreslopper-claim-link-'));
    temporary.push(linkParent);
    const link = join(linkParent, 'workspace-link');
    await symlink(ws, link);
    await mkdir(join(ws, '.claude', 'hooks'), { recursive: true });
    await writeFile(join(ws, '.claude', 'hooks', 'session-claim.mjs'), await readFile(HOOK, 'utf8'));
    const settingsFile = existsSync('workspace/.claude/settings.json') ? 'workspace/.claude/settings.json' : '.claude/settings.json';
    const settings = JSON.parse(await readFile(settingsFile, 'utf8')) as { hooks: { PostToolUse: Array<{ hooks: Array<{ command: string }> }> } };
    const command = settings.hooks.PostToolUse.flatMap((entry) => entry.hooks).find((registered) => registered.command.includes('session-claim.mjs'))!.command;

    const result = spawnSync('sh', ['-c', command], {
      cwd: join(link, 'projects', 'demo-song'),
      input: JSON.stringify({ session_id: 's1', cwd: join(link, 'projects', 'demo-song'), tool_name: 'Edit', tool_input: { file_path: join(link, 'projects', 'demo-song', 'brief.md') } }),
      encoding: 'utf8',
      env: { ...process.env, CLAUDE_PROJECT_DIR: link },
    });

    expect(result.status).toBe(0);
    expect((await readClaim(ws, 'demo-song')).session).toBe('s1');
  });

  it('finds a project by any spelling the disk accepts and claims it under its folder name', async () => {
    const ws = await workspace();
    const everything = () => true; // a disk that does not tell the case: macOS and Windows by default
    const touched = (payload: unknown) => hook.projectsTouched(ws, payload, everything);
    expect(touched(edit(ws, 'projects/DEMO-SONG/brief.md'))).toEqual(['demo-song']);
    expect(touched(edit(ws, 'Projects/Demo-Song/brief.md'))).toEqual(['demo-song']);
    expect(touched(bash(ws, 'cat PROJECTS/Demo-Song/brief.md ./Projects/OTHER/x'))).toEqual(['demo-song', 'other']);
    expect(touched(bash(ws, `ls ${ws}/Projects/Demo-Song`))).toEqual(['demo-song']);
    // A name that is no folder ignoring the case, or a folder that is no slug, names no project.
    expect(touched(edit(ws, 'projects/DEMO-SO/brief.md'))).toEqual([]);
    await mkdir(join(ws, 'projects', 'Mixed_Case'), { recursive: true });
    expect(touched(edit(ws, 'projects/mixed_case/x.md'))).toEqual([]);
    // On a disk that tells the case, a spelling that is no folder reaches nothing.
    if (!existsSync(join(ws, 'projects', 'DEMO-SONG'))) expect(hook.projectsTouched(ws, edit(ws, 'projects/DEMO-SONG/brief.md'))).toEqual([]);

    const result = hook.record(ws, edit(ws, 'projects/Demo-Song/brief.md'), { now: NOW, env: {}, exists: everything });
    expect(result.claimed).toEqual(['demo-song']);
    expect(await readdir(join(ws, '.cache', 'agent-sessions'))).toEqual(['demo-song.json']);
    // The same project under another spelling meets the claim.
    await hostedClaim(ws, 'other', NOW);
    expect(hook.record(ws, bash(ws, 'ls projects/OTHER', 'terminal-2'), { now: NOW, env: {}, exists: everything }).warnings).toHaveLength(1);
  });

  it('reaches the workspace by any spelling of its own path that leads to the same folder', async () => {
    const ws = await workspace();
    const other = (path: string) => path.replace(/[a-z]/g, (c) => c.toUpperCase()); // the workspace's path in other case
    const shouted = other(ws);
    const editAt = (file: string) => ({ session_id: 'terminal-1', cwd: ws, tool_name: 'Edit', tool_input: { file_path: file } });
    expect(shouted).not.toBe(ws);
    const caseless = { exists: () => true, sameFolder: () => true }; // a disk that does not tell the case: one folder by any spelling
    const touched = (payload: unknown) => hook.projectsTouched(ws, payload, caseless.exists, caseless.sameFolder);
    expect(touched(editAt(join(shouted, 'projects', 'demo-song', 'brief.md')))).toEqual(['demo-song']);
    expect(touched(bash(ws, `cat ${shouted}/Projects/Demo-Song/brief.md`))).toEqual(['demo-song']);
    expect(touched({ cwd: join(shouted, 'projects', 'demo-song'), tool_name: 'Bash', tool_input: { command: 'ls' } })).toEqual(['demo-song']);
    const result = hook.record(ws, editAt(join(shouted, 'projects', 'demo-song', 'brief.md')), { now: NOW, env: {}, ...caseless });
    expect(result.claimed).toEqual(['demo-song']);
    // A path that only looks like the workspace in other case, but is another folder, reaches nothing.
    const elsewhere = { exists: () => true, sameFolder: () => false };
    expect(hook.projectsTouched(ws, editAt(join(shouted, 'projects', 'demo-song', 'brief.md')), elsewhere.exists, elsewhere.sameFolder)).toEqual([]);
    expect(hook.projectsTouched(ws, bash(ws, `cat ${shouted}/projects/demo-song/brief.md`), elsewhere.exists, elsewhere.sameFolder)).toEqual([]);
    // A command's prefix is resolved first: `/./`, `//` and `/../` lead to the same workspace.
    expect(touched(bash(ws, `cat ${ws}/./projects/demo-song/brief.md`))).toEqual(['demo-song']);
    expect(touched(bash(ws, `cat ${ws.replace(/\//g, '//')}/projects/demo-song/brief.md`))).toEqual(['demo-song']);
    expect(touched(bash(ws, `cat ${join(ws, 'projects')}/../projects/demo-song/brief.md`))).toEqual(['demo-song']);
    // A sibling whose name starts like the workspace's is outside it.
    expect(touched(editAt(`${ws}2/projects/demo-song/brief.md`))).toEqual([]);
    expect(hook.projectsTouched(ws, bash(ws, `cat ${ws}2/projects/demo-song/brief.md`))).toEqual([]);
    // The real check compares the folders themselves: a link to the workspace is it, a sibling is not, a missing one is nothing.
    await symlink(ws, `${ws}-link`);
    expect(hook.sameFolderOnDisk(`${ws}-link`, ws)).toBe(true);
    expect(hook.sameFolderOnDisk(join(ws, 'projects'), ws)).toBe(false);
    expect(hook.sameFolderOnDisk(`${ws}-missing`, ws)).toBe(false);
    await rm(`${ws}-link`);
    // On this disk the real check decides: the spelling reaches the workspace only when it is that folder.
    const onDisk = existsSync(shouted) ? ['demo-song'] : [];
    expect(hook.projectsTouched(ws, editAt(join(shouted, 'projects', 'demo-song', 'brief.md')), () => true)).toEqual(onDisk);
  });

  it('reaches a workspace whose path the disk stores in another Unicode normalisation', async () => {
    const base = await mkdtemp(join(tmpdir(), 'coreslopper-claim-'));
    temporary.push(base);
    const ws = join(base, 'Vide\u0301os'); // NFD, as a macOS disk stores it
    await mkdir(join(ws, 'projects', 'demo-song'), { recursive: true });
    const typed = join(base, 'Vid\u00e9os', 'projects', 'demo-song', 'brief.md'); // NFC, as the model writes it
    const sameDisk = { exists: () => true, sameFolder: (a: string, b: string) => a.normalize('NFC') === b.normalize('NFC') };
    const step = { session_id: 'terminal-1', cwd: ws, tool_name: 'Edit', tool_input: { file_path: typed } };
    expect(hook.projectsTouched(ws, step, sameDisk.exists, sameDisk.sameFolder)).toEqual(['demo-song']);
    expect(hook.projectsTouched(ws, bash(ws, `cat ${typed}`), sameDisk.exists, sameDisk.sameFolder)).toEqual(['demo-song']);
    expect(hook.record(ws, step, { now: NOW, env: {}, ...sameDisk }).claimed).toEqual(['demo-song']);
  });

  it('names no project when two folders differ only by case', async () => {
    const ws = await workspace();
    await mkdir(join(ws, 'projects', 'abc'));
    await mkdir(join(ws, 'projects', 'ABC'));
    if ((await readdir(join(ws, 'projects'))).filter((name) => name.toLowerCase() === 'abc').length !== 2) return; // a disk that does not tell the case
    expect(hook.projectsTouched(ws, edit(ws, 'projects/abc/x.md'))).toEqual(['abc']);
    expect(hook.projectsTouched(ws, edit(ws, 'projects/Abc/x.md'), () => true)).toEqual([]);
  });

  it('counts the folder a command runs in, as a path does', async () => {
    const ws = await workspace();
    const inside = join(ws, 'projects', 'demo-song', 'assets');
    await mkdir(inside, { recursive: true });
    expect(hook.projectsTouched(ws, { cwd: inside, tool_name: 'Bash', tool_input: { command: 'ls' } })).toEqual(['demo-song']);
    expect(hook.projectsTouched(ws, { cwd: join(ws, 'projects', 'demo-song'), tool_name: 'Bash', tool_input: { command: 'cat brief.md; ls projects/other' } })).toEqual(['other', 'demo-song']);
    // A file tool names its file; the folder of the session's shell does not make it touch the project.
    expect(hook.projectsTouched(ws, { cwd: inside, tool_name: 'Read', tool_input: { file_path: join(ws, 'config', 'defaults.yaml') } })).toEqual([]);
    expect(hook.projectsTouched(ws, { cwd: ws, tool_name: 'Bash', tool_input: { command: 'ls' } })).toEqual([]);
    expect(hook.record(ws, { session_id: 's1', cwd: inside, tool_name: 'Bash', tool_input: { command: 'ls' } }, { now: NOW, env: {} }).claimed).toEqual(['demo-song']);
  });

  it('holds a warning marker that is empty or unreadable as fresh, and clears a stale one without a trace', async () => {
    const ws = await workspace();
    await hostedClaim(ws, 'demo-song', NOW);
    const markers = join(ws, '.cache', 'agent-session-warnings', 'demo-song');
    const step = (minutes: number) => hook.record(ws, edit(ws, 'projects/demo-song/brief.md', 'terminal-2'), { now: new Date(Date.now() + minutes * 60_000), env: {} });
    // A step that read the marker between its creation and its content must not warn again.
    await mkdir(markers, { recursive: true });
    await writeFile(join(markers, 'terminal-2'), '');
    expect(step(0).warnings).toEqual([]);
    await writeFile(join(markers, 'terminal-2'), '{ not json');
    expect(step(1).warnings).toEqual([]);
    // A marker that stays unreadable is old once its file is: it is replaced, and what was moved aside is gone.
    const aged = new Date(Date.now() - 6 * 60_000);
    await utimes(join(markers, 'terminal-2'), aged, aged);
    expect(step(1).warnings).toHaveLength(1);
    expect(await readdir(markers)).toEqual(['terminal-2']);
    expect(step(2).warnings).toEqual([]);
    expect(step(7).warnings).toHaveLength(1);
    expect(await readdir(markers)).toEqual(['terminal-2']);
  });

  it('writes no claim over one the board took meanwhile, and leaves no temporary file when the write fails', async () => {
    const ws = await workspace();
    const sessions = join(ws, '.cache', 'agent-sessions');
    const result = hook.record(ws, edit(ws, 'projects/demo-song/brief.md'), {
      now: NOW,
      env: {},
      beforeRename: () => {
        mkdirSync(sessions, { recursive: true });
        writeFileSync(join(sessions, 'demo-song.json'), JSON.stringify({ project: 'demo-song', origin: 'board', session: 'hosted-1', since: NOW.toISOString(), pid: process.pid, board: process.pid }));
      },
    });
    expect(result.claimed).toEqual([]);
    expect(await readClaim(ws, 'demo-song')).toMatchObject({ origin: 'board', session: 'hosted-1' });
    expect(await readdir(sessions)).toEqual(['demo-song.json']);

    // A rename that fails (here: the claim's place is a folder) leaves nothing behind.
    await rm(join(sessions, 'demo-song.json'));
    await mkdir(join(sessions, 'demo-song.json'));
    expect(() => hook.record(ws, edit(ws, 'projects/demo-song/brief.md'), { now: NOW, env: {} })).toThrow();
    expect(await readdir(sessions)).toEqual(['demo-song.json']);
  });
});

describe('session-claim hook: the same liveness as the board', () => {
  // Each row is a claim file and the answer the board gives for it: the next action offers a start exactly when no claim is live.
  const startOf = (pid: number): string | undefined => {
    try {
      return procStartTime(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    } catch {
      return undefined;
    }
  };
  const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
  const real = process.pid;
  const rows: Array<[string, Record<string, unknown>]> = [
    ['terminal, 11 minutes quiet', { origin: 'terminal', session: 't', since: ago(30), lastActivity: ago(11) }],
    ['terminal, 10 minutes quiet', { origin: 'terminal', session: 't', since: ago(30), lastActivity: ago(10) }],
    ['terminal, 9 minutes quiet', { origin: 'terminal', session: 't', since: ago(30), lastActivity: ago(9) }],
    ['terminal, 9 minutes and 59 seconds quiet', { origin: 'terminal', session: 't', since: ago(30), lastActivity: new Date(NOW.getTime() - 599_000).toISOString() }],
    ['terminal, activity in the future', { origin: 'terminal', session: 't', since: ago(30), lastActivity: new Date(NOW.getTime() + 60_000).toISOString() }],
    ['terminal, no activity, started 3 minutes ago', { origin: 'terminal', session: 't', since: ago(3) }],
    ['terminal, no activity, started 11 minutes ago', { origin: 'terminal', session: 't', since: ago(11) }],
    ['terminal, unparseable activity', { origin: 'terminal', session: 't', since: ago(30), lastActivity: 'garbage' }],
    ['terminal, activity without a zone', { origin: 'terminal', session: 't', since: ago(30), lastActivity: '2026-12-13T14:01:00' }],
    ['terminal, activity that is no text', { origin: 'terminal', session: 't', since: ago(30), lastActivity: 5 }],
    ['terminal, empty session', { origin: 'terminal', session: '', since: ago(3) }],
    ['board, its process runs', { origin: 'board', session: 'h', since: ago(30), pid: real, board: 1 }],
    ['board, its process runs and started as written', { origin: 'board', session: 'h', since: ago(30), pid: real, pidStart: startOf(real) ?? '1', board: 1 }],
    ['board, a reused pid', { origin: 'board', session: 'h', since: ago(30), pid: real, pidStart: `${startOf(real) ?? '1'}0`, board: 1 }],
    ['board, no board id', { origin: 'board', session: 'h', since: ago(30), pid: real }],
    ['board, no pid', { origin: 'board', session: 'h', since: ago(30), board: 1 }],
    ['board, its process is gone', { origin: 'board', session: 'h', since: ago(30), pid: 2 ** 22 + 1, board: 1 }],
    ['board, session not known yet', { origin: 'board', session: null, since: ago(30), pid: real, board: 1 }],
  ];

  it.each(rows)('%s', async (_name, claim) => {
    const { root, get } = await board(['demo-song'], { boardPid: 2, processStart: startOf });
    await mkdir(join(root, '.cache', 'agent-sessions'), { recursive: true });
    await writeFile(claimFile(root, 'demo-song'), JSON.stringify({ project: 'demo-song', ...claim }));

    const boardSays = (await get('/api/production/projects/demo-song')).body.next.session.claim !== null;

    expect(hook.liveClaim(root, 'demo-song', NOW) !== undefined).toBe(boardSays);
  });
});
