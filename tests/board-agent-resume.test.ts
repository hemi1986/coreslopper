// The user resumes an ended agent session (CMD-ResumeAgentSession, ST-174): "Resume" – POST /api/agent/(projects|series)/<slug>/resume –
// starts Claude Code again on the ended session's conversation (`--resume <id>`). Here a fake Claude Code stands behind the host seam,
// and what the installed one really sent is replayed from tests/fixtures/claude-code/ (resume-kept.json, resume-gone.json: both recorded with the `initialize` request on stdin); the opt-in
// live test (tests/claude-live.test.ts) checks both against the binary again. The panel's Resume is in tests/board-agent-resume-page.test.ts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clockTime } from '@coreslopper/core';
import { boardHandler } from '../packages/cli/src/release-board.ts';
import { board, cleanup, FakeClaude, NOW, repo } from './helpers/agent-board.ts';

afterEach(cleanup);

const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);
const ID = '5a1c4f0e-7d1b-4f6e-9c3a-2b8e6d0f1a77';

type Chunk = { stream: 'stdout' | 'stderr'; text: string };
const recorded = async (name: string): Promise<{ chunks: Chunk[]; exitCode?: number; stdin: string[] }> => JSON.parse(await readFile(join(repo, 'tests', 'fixtures', 'claude-code', `${name}.json`), 'utf8'));
const replay = (child: FakeClaude, chunks: Chunk[]) => {
  for (const chunk of chunks) child[chunk.stream].emit('data', Buffer.from(chunk.text));
};

/**
 * A board whose "demo-song" had a hosted session `ID`: it worked (a turn with its cost), then the user ended it – an ended session with its
 * conversation, no claim. `clock` is the board's time; the session ends at `endAt` minutes.
 */
async function ended(options: { clock?: { at: Date }; endAt?: number; slug?: string; id?: string } = {}) {
  const clock = options.clock ?? { at: NOW };
  const slug = options.slug ?? 'demo-song';
  const fixture = await board([slug], { now: () => clock.at });
  await fixture.start('projects', slug, 'Render the preview');
  const child = fixture.spawned.at(-1)!.child;
  child.says({ type: 'system', subtype: 'init', session_id: options.id ?? ID, apiKeySource: 'ANTHROPIC_API_KEY' });
  child.says({ type: 'user', message: { role: 'user', content: 'Render the preview' }, parent_tool_use_id: null, isReplay: true });
  child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'text', text: 'The preview is rendering.' }] }, parent_tool_use_id: null });
  child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.12 });
  await vi.waitFor(async () => expect((await panel(fixture, slug)).session.state).toBe('idle'));
  clock.at = minutes(options.endAt ?? 29);
  expect((await fixture.call('POST', `/api/agent/projects/${slug}/end`, {})).status).toBe(201);
  await vi.waitFor(async () => expect(await fixture.claim(slug)).toBeUndefined());
  return { ...fixture, clock, slug };
}

type Fixture = Awaited<ReturnType<typeof ended>>;
const panel = async (fixture: { get: Fixture['get'] }, slug = 'demo-song', query = '') => (await fixture.get(`/api/agent/projects/${slug}${query}`)).body;
const resumeCall = (fixture: { call: Fixture['call'] }, body: unknown = {}, slug = 'demo-song') => fixture.call('POST', `/api/agent/projects/${slug}/resume`, body);

/**
 * The `initialize` request the board wrote to the process that was just started, once it did. It is the one the fixtures were recorded with
 * (their `stdin`), apart from its id.
 */
async function initializeRequest(child: FakeClaude): Promise<{ request_id: string; request: { subtype: string } }> {
  await vi.waitFor(() => expect(child.written.length).toBeGreaterThan(0));
  const request = JSON.parse(child.written[0]!);
  expect({ ...request, request_id: 'req-1' }).toEqual(JSON.parse((await recorded('resume-gone')).stdin[0]!));
  expect({ ...request, request_id: 'req-1' }).toEqual(JSON.parse((await recorded('resume-kept')).stdin[0]!));
  return request;
}

/** Resume, and let the Claude Code that was started answer the way the installed one does when it has the session. */
async function resumeAnswered(fixture: Fixture, body: unknown = {}) {
  const before = fixture.spawned.length;
  const answer = resumeCall(fixture, body, fixture.slug);
  await vi.waitFor(() => expect(fixture.spawned).toHaveLength(before + 1));
  const child = fixture.spawned.at(-1)!.child;
  const { request_id } = await initializeRequest(child);
  const [{ text }] = (await recorded('resume-kept')).chunks as [Chunk];
  child.stdout.emit('data', Buffer.from(text.replace('req-1', request_id)));
  return { answered: await answer, child };
}

describe('resuming an ended agent session (CMD-ResumeAgentSession)', () => {
  it('ST-174: The user resumes an ended session in the board', async () => {
    const clock = { at: NOW };
    const fixture = await ended({ clock, endAt: 29 });
    const before = (await panel(fixture)).session;
    expect(before).toMatchObject({ state: 'ended', session: ID, endReason: 'user', endedAt: minutes(29).toISOString() });
    expect(await fixture.claim('demo-song')).toBeUndefined();
    // The project is free: its next action offers the start, and Claude Code has not been started again.
    expect((await panel(fixture)).offer).toEqual({ startable: true, claim: null });
    expect(fixture.spawned).toHaveLength(1);

    clock.at = minutes(40);
    const { answered, child } = await resumeAnswered(fixture);

    // The board started Claude Code on that session's conversation, in the workspace root, with the arguments of ADR 0070 and `--resume <id>`.
    expect(answered.status).toBe(201);
    expect(answered.body).toEqual({ project: 'demo-song', scope: 'project', origin: 'board', session: ID, resumedAt: minutes(40).toISOString(), state: 'idle' });
    const spawned = fixture.spawned[1]!;
    expect(spawned.args.slice(-2)).toEqual(['--resume', ID]);
    expect(spawned.args).toEqual(expect.arrayContaining(['--output-format', 'stream-json', '--input-format', 'stream-json', '--permission-prompt-tool', 'stdio']));
    expect(spawned.cwd).toBe(fixture.root);
    expect(spawned.env.CLAUDECODE).toBeUndefined();
    // It opened the control protocol and sent no message: nothing was said for the user.
    expect(child.written).toHaveLength(1);
    expect(JSON.parse(child.written[0]!)).toMatchObject({ type: 'control_request', request: { subtype: 'initialize' } });

    // The session is live again under the same id and holds the project's claim, from the resume.
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toMatchObject({ project: 'demo-song', origin: 'board', session: ID, since: minutes(40).toISOString() }));
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 1, sessions: [{ slug: 'demo-song', since: minutes(40).toISOString() }] });
    expect((await panel(fixture)).offer).toMatchObject({ startable: false, claim: { origin: 'board', since: minutes(40).toISOString() } });
    // The panel shows the earlier conversation followed by "Resumed" with the time, under the same session id; what ended it is gone.
    const view = (await panel(fixture)).session;
    expect(view).toMatchObject({ state: 'idle', session: ID, resumedAt: minutes(40).toISOString(), totalUsd: 0.12 });
    expect(view.endedAt).toBeUndefined();
    expect(view.endReason).toBeUndefined();
    expect(view.conversation.slice(0, before.conversation.length)).toEqual(before.conversation);
    expect(view.conversation.at(-1)).toMatchObject({ kind: 'notice', resumed: true, text: `Resumed ${clockTime(minutes(40))}`, at: minutes(40).toISOString() });
    expect(view.conversation).toHaveLength(before.conversation.length + 1);
    // The session works like any other: a message goes to the process, a second resume finds it running.
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Go on' })).status).toBe(201);
    expect(JSON.parse(child.written.at(-1)!)).toMatchObject({ type: 'user', message: { content: 'Go on' } });
    const again = await resumeCall(fixture);
    expect(again.status).toBe(409);
    expect(again.body.reason).toBe('hosted-claim');
    expect(fixture.spawned).toHaveLength(2);
    // The resumed turn's cost is counted from zero (a resumed process starts again), and adds to the session's total.
    child.says({ type: 'user', message: { role: 'user', content: 'Go on' }, parent_tool_use_id: null, isReplay: true });
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.05 });
    await vi.waitFor(async () => expect((await panel(fixture)).session.totalUsd).toBe(0.17));
  });

  it('ST-174: A session is not resumed while another one works on the project', async () => {
    const fixture = await ended({ endAt: 29 });
    const before = await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8');
    // A terminal session was last active two minutes ago, and holds the claim.
    const claim = { project: 'demo-song', origin: 'terminal', session: 't-1', since: minutes(20).toISOString(), lastActivity: minutes(27).toISOString() };
    await writeFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.json'), JSON.stringify(claim));
    fixture.clock.at = minutes(29);

    const refused = await resumeCall(fixture);

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({
      error: 'A session is active in the terminal (last active 2 min ago). Finish it there, or wait until it has been quiet for 10 minutes.',
      reason: 'terminal-claim',
      names: ['2'],
    });
    // Nothing was started, and the claim and the conversation are as they were.
    expect(fixture.spawned).toHaveLength(1);
    expect(await fixture.claim('demo-song')).toEqual(claim);
    expect(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).toBe(before);
    expect((await panel(fixture)).session).toMatchObject({ state: 'ended', session: ID });
    expect((await fixture.get('/api/agent')).body.hosted.live).toBe(0);
  });

  it('ST-174: A session Claude Code no longer has cannot be resumed', async () => {
    const fixture = await ended({ endAt: 29 });
    const before = await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8');
    const shown = (await panel(fixture)).session;

    // Claude Code has deleted the conversation: asked to resume, it says so before anything else and exits (resume-gone.json).
    const answer = resumeCall(fixture);
    await vi.waitFor(() => expect(fixture.spawned).toHaveLength(2));
    const child = fixture.spawned[1]!.child;
    // The board asked what it asked when the fixture was recorded; Claude Code answers as it did then, with no answer to the request.
    await initializeRequest(child);
    const { chunks, exitCode } = await recorded('resume-gone');
    replay(child, chunks);
    child.ends(exitCode);
    const refused = await answer;

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Claude Code no longer has this session. Start a new one.', reason: 'gone', names: [] });
    // The panel still shows the conversation the board kept, as it ended; nothing of the failed start is in it.
    expect((await panel(fixture)).session).toEqual(shown);
    expect(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).toBe(before);
    expect(await fixture.claim('demo-song')).toBeUndefined();
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 0, sessions: [] });
    // The project is free again: a start is offered and goes through.
    expect((await panel(fixture)).offer).toEqual({ startable: true, claim: null });
    expect((await fixture.start('projects', 'demo-song', 'A new one')).status).toBe(201);
  });
});

describe('what a resume needs and refuses', () => {
  it('a session the user names is resumed from the last ten, and the one the panel showed stays among them', async () => {
    const clock = { at: NOW };
    const fixture = await ended({ clock, endAt: 10 });
    // A second session on the project: it began after the first ended.
    clock.at = minutes(20);
    await fixture.start('projects', 'demo-song', 'Cut the trailer');
    const second = fixture.spawned[1]!.child;
    second.says({ type: 'system', subtype: 'init', session_id: 'b2b2b2b2-0000-4000-8000-000000000002', apiKeySource: 'none' });
    await vi.waitFor(async () => expect((await panel(fixture)).session.session).toBe('b2b2b2b2-0000-4000-8000-000000000002'));
    clock.at = minutes(30);
    await fixture.call('POST', '/api/agent/projects/demo-song/end', { confirmed: true });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());

    // The panel shows the last session and lists the other: when and why it ended.
    const listed = await panel(fixture);
    expect(listed.session.session).toBe('b2b2b2b2-0000-4000-8000-000000000002');
    expect(listed.earlierSessions).toEqual([
      expect.objectContaining({ session: ID, endedAt: minutes(10).toISOString(), endReason: 'user', endText: 'Ended by you.', firstMessage: 'Render the preview' }),
    ]);
    // It opens its conversation, and the last one is then listed instead.
    const opened = await panel(fixture, 'demo-song', `?session=${ID}`);
    expect(opened.session).toMatchObject({ session: ID, state: 'ended', endReason: 'user' });
    expect(opened.session.conversation.map((entry: { text: string }) => entry.text)).toContain('The preview is rendering.');
    expect(opened.earlierSessions.map((entry: { session: string }) => entry.session)).toEqual(['b2b2b2b2-0000-4000-8000-000000000002']);

    // Resume that one: the last session stays in the list, and the resumed one's conversation is the panel's.
    clock.at = minutes(50);
    const { answered } = await resumeAnswered(fixture, { session: ID });
    expect(answered.status).toBe(201);
    expect(fixture.spawned[2]!.args.slice(-2)).toEqual(['--resume', ID]);
    const now = await panel(fixture);
    expect(now.session).toMatchObject({ session: ID, state: 'idle', resumedAt: minutes(50).toISOString() });
    expect(now.session.conversation.map((entry: { text: string }) => entry.text)).toContain('The preview is rendering.');
    expect(now.earlierSessions.map((entry: { session: string }) => entry.session)).toEqual(['b2b2b2b2-0000-4000-8000-000000000002']);
    // The session that runs is no earlier one, whatever its old line in the history says: opening the other leaves it out.
    expect((await panel(fixture, 'demo-song', '?session=b2b2b2b2-0000-4000-8000-000000000002')).earlierSessions).toEqual([]);
    // An id the panel never listed has no conversation to open.
    expect((await panel(fixture, 'demo-song', '?session=00000000-0000-4000-8000-00000000dead')).session).toBeNull();
    expect((await fixture.get('/api/agent/projects/demo-song?session=../x')).status).toBe(400);
  });

  it('a project lists its last ten hosted sessions, the oldest goes', async () => {
    const clock = { at: NOW };
    const fixture = await ended({ clock, endAt: 1, id: 'a0000000-0000-4000-8000-000000000000' });
    for (let n = 1; n <= 10; n++) {
      clock.at = minutes(10 * n);
      await fixture.start('projects', 'demo-song', `Session ${n}`);
      const child = fixture.spawned.at(-1)!.child;
      child.says({ type: 'system', subtype: 'init', session_id: `a${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`, apiKeySource: 'none' });
      await vi.waitFor(async () => expect((await panel(fixture)).session.session).toBe(`a${String(n).padStart(7, '0')}-0000-4000-8000-000000000000`));
      clock.at = minutes(10 * n + 5);
      await fixture.call('POST', '/api/agent/projects/demo-song/end', { confirmed: true });
      await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    }
    const listed = await panel(fixture);
    // Eleven sessions ran: the last is the one shown, ten are the project's last, the first is gone, and it cannot be opened or resumed.
    const sessions: string[] = listed.earlierSessions.map((entry: { session: string }) => entry.session);
    expect(sessions).toHaveLength(9);
    expect(sessions[0]).toBe('a0000009-0000-4000-8000-000000000000');
    expect(sessions).not.toContain('a0000000-0000-4000-8000-000000000000');
    expect((await panel(fixture, 'demo-song', '?session=a0000000-0000-4000-8000-000000000000')).session).toBeNull();
    const refused = await resumeCall(fixture, { session: 'a0000000-0000-4000-8000-000000000000' });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'There is no ended session to resume.', reason: 'no-session', names: [] });
  });

  it('a project without an ended session, a live one and an unknown id are refused, nothing started', async () => {
    const none = await board(['demo-song']);
    const nothing = await resumeCall(none);
    expect(nothing.status).toBe(409);
    expect(nothing.body).toEqual({ error: 'There is no ended session to resume.', reason: 'no-session', names: [] });
    expect(none.spawned).toHaveLength(0);

    // A session that never reported its id cannot be continued: Claude Code has nothing to resume.
    await none.start('projects', 'demo-song');
    none.spawned[0]!.child.ends(0);
    await vi.waitFor(async () => expect((await panel(none)).session.state).toBe('ended'));
    expect((await resumeCall(none)).body.reason).toBe('no-session');
    expect(none.spawned).toHaveLength(1);

    const fixture = await ended();
    expect((await resumeCall(fixture, { session: '11111111-2222-4333-8444-555555555555' })).body.reason).toBe('no-session');
    expect(fixture.spawned).toHaveLength(1);
    // What is no session id is a bad request, not a file name.
    for (const session of ['../../x', 'a b', 42, ['x'], 'short']) expect((await resumeCall(fixture, { session })).status).toBe(400);
    expect((await resumeCall(fixture, [])).status).toBe(400);
    expect(fixture.spawned).toHaveLength(1);
  });

  it('the same refusals as a start: hosted sessions off, no Claude Code, three sessions running, the container, a peer that is not the loopback', async () => {
    const off = await board(['demo-song'], { defaults: (await readFile(join(repo, 'config', 'defaults.yaml'), 'utf8')).replace('agent: true', 'agent: false') });
    expect(await resumeCall(off)).toMatchObject({ status: 403, body: { reason: 'off' } });
    const container = await board(['demo-song'], { container: true });
    expect(await resumeCall(container)).toMatchObject({ status: 409, body: { error: 'The board container hosts no session; copy the command into a terminal.', reason: 'container' } });
    expect(container.spawned).toHaveLength(0);

    const fixture = await ended();
    const remote = await fixture.call('POST', '/api/agent/projects/demo-song/resume', {}, { remote: '203.0.113.9' });
    expect(remote.status).toBe(403);
    expect(remote.body.error).toBe('agent sessions are resumed from the computer the board runs on only');
    expect(fixture.spawned).toHaveLength(1);

    // Three sessions run elsewhere: the limit holds for a resume too.
    for (const slug of ['demo-meme', 'demo-episode', 'demo-short']) {
      const { createProject } = await import('../packages/cli/src/new-project.ts');
      await createProject({ root: fixture.root, slug, budget: 5 });
    }
    for (const slug of ['demo-meme', 'demo-episode', 'demo-short']) expect((await fixture.start('projects', slug)).status).toBe(201);
    const limit = await resumeCall(fixture);
    expect(limit).toMatchObject({ status: 409, body: { error: 'Three sessions are already running. End one first.', reason: 'limit' } });
    expect(fixture.spawned).toHaveLength(4);

    const gone = await board(['demo-song'], { found: false });
    expect((await resumeCall(gone)).body.reason).toBe('no-claude');
  });

  it('a Claude Code that exits before it took the session up refuses with what it said, and writes nothing', async () => {
    const fixture = await ended();
    const before = await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8');
    const answer = resumeCall(fixture);
    await vi.waitFor(() => expect(fixture.spawned).toHaveLength(2));
    const child = fixture.spawned[1]!.child;
    child.complains('Error: could not read the session file\n');
    child.ends(1);
    const refused = await answer;
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Claude Code could not resume this session: Error: could not read the session file', reason: 'not-started', names: ['Error: could not read the session file'] });
    expect(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).toBe(before);
    expect(await fixture.claim('demo-song')).toBeUndefined();
  });

  it('a click is the only way a session is resumed: a board that starts over an ended session starts nothing', async () => {
    const fixture = await ended();
    await fixture.handler.close();
    const spawned: string[] = [];
    const next = boardHandler({
      root: fixture.root,
      now: () => NOW,
      refresh: async () => undefined,
      agent: { claudeBin: () => '/usr/local/bin/claude', spawn: (bin) => (spawned.push(bin), new FakeClaude()) },
    });
    try {
      await next.checkSessions();
      expect(spawned).toEqual([]);
      expect(await fixture.claim('demo-song')).toBeUndefined();
    } finally {
      next.close();
    }
  });

  /** A board over "demo-song" whose last session a dead board left unended: its conversation file says running, and its claim is left behind. */
  async function leftByDeadBoard() {
    const fixture = await ended({ endAt: 5 });
    const folder = join(fixture.root, '.cache', 'agent-sessions');
    // The ended session's last writes are done.
    await panel(fixture);
    const stale = { project: 'demo-song', scope: 'project', state: 'running', since: minutes(10).toISOString(), session: 'c3c3c3c3-0000-4000-8000-000000000003', conversation: [{ kind: 'user', text: 'Cut the trailer', at: minutes(10).toISOString() }] };
    await writeFile(join(folder, 'demo-song.conversation.json'), JSON.stringify(stale));
    await writeFile(join(folder, 'demo-song.json'), JSON.stringify({ project: 'demo-song', origin: 'board', session: stale.session, since: stale.since, pid: 999_999, board: 999_998 }));
    return { fixture, stale };
  }

  it('a session a dead board left unended reads as ended and is resumable', async () => {
    const { fixture, stale } = await leftByDeadBoard();
    expect((await panel(fixture)).session).toMatchObject({ state: 'ended', endReason: 'board stopped', session: stale.session });

    fixture.clock.at = minutes(60);
    const { answered } = await resumeAnswered(fixture);

    expect(answered.status).toBe(201);
    expect(answered.body.session).toBe(stale.session);
    expect(fixture.spawned[1]!.args.slice(-2)).toEqual(['--resume', stale.session]);
    expect((await panel(fixture)).session).toMatchObject({ state: 'idle', session: stale.session, resumedAt: minutes(60).toISOString() });
    // The conversation the dead board left is the resumed session's, the project is its own, and the earlier ended session is listed.
    expect((await panel(fixture)).session.conversation[0]).toMatchObject({ kind: 'user', text: 'Cut the trailer' });
    expect((await panel(fixture)).session.project).toBe('demo-song');
    expect((await panel(fixture)).earlierSessions.map((entry: { session: string }) => entry.session)).toEqual([ID]);
  });

  it('a session a dead board left unended joins the last sessions when the next session starts', async () => {
    const { fixture, stale } = await leftByDeadBoard();

    fixture.clock.at = minutes(60);
    expect((await fixture.start('projects', 'demo-song', 'Again')).status).toBe(201);

    const listed = (await panel(fixture)).earlierSessions.map((entry: { session: string; endReason: string }) => [entry.session, entry.endReason]);
    expect(listed).toEqual(expect.arrayContaining([[stale.session, 'board stopped'], [ID, 'user']]));
  });
});

describe('what Claude Code says before it answers a resume', () => {
  const hookEvent = { type: 'system', subtype: 'hook_started', hook_id: 'h-1', hook_name: 'SessionStart:resume', hook_event: 'SessionStart' };
  const statusLine = { type: 'system', subtype: 'status', status: 'requesting' };

  it('a line that is no answer does not take the session up: a hook event before the refusal does not hide it (resume-gone.json)', async () => {
    const fixture = await ended();
    const before = await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8');
    const answer = resumeCall(fixture);
    await vi.waitFor(() => expect(fixture.spawned).toHaveLength(2));
    const child = fixture.spawned[1]!.child;
    await initializeRequest(child);
    // The workspace's hooks report first, then Claude Code finds it has no such session.
    child.says(hookEvent);
    child.says(statusLine);
    const { chunks, exitCode } = await recorded('resume-gone');
    replay(child, chunks);
    child.ends(exitCode);
    const refused = await answer;

    expect(refused.status).toBe(409);
    expect(refused.body.reason).toBe('gone');
    expect(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).toBe(before);
    expect(await fixture.claim('demo-song')).toBeUndefined();
    expect((await panel(fixture)).session).toMatchObject({ state: 'ended', session: ID });
  });

  it('only the answer to the request, or system/init, takes the session up: a hook event and an answer to another request do not (resume-kept.json)', async () => {
    const fixture = await ended();
    let settled = false;
    const answer = resumeCall(fixture).then((answered) => ((settled = true), answered));
    await vi.waitFor(() => expect(fixture.spawned).toHaveLength(2));
    const child = fixture.spawned[1]!.child;
    const { request_id } = await initializeRequest(child);

    child.says(hookEvent);
    child.says({ type: 'control_response', response: { subtype: 'success', request_id: 'another-request', response: {} } });
    child.says(statusLine);
    // Nothing was decided: no answer to the click, no claim, no conversation written.
    await new Promise((done) => setTimeout(done, 100));
    expect(settled).toBe(false);
    expect(await fixture.claim('demo-song')).toBeUndefined();

    const [{ text }] = (await recorded('resume-kept')).chunks as [Chunk];
    child.stdout.emit('data', Buffer.from(text.replace('req-1', request_id)));
    const answered = await answer;
    expect(answered.status).toBe(201);
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toMatchObject({ session: ID }));
  });

  it('system/init takes it up too', async () => {
    const fixture = await ended();
    const answer = resumeCall(fixture);
    await vi.waitFor(() => expect(fixture.spawned).toHaveLength(2));
    const child = fixture.spawned[1]!.child;
    await initializeRequest(child);
    child.says({ type: 'system', subtype: 'init', session_id: ID, apiKeySource: 'none' });
    expect((await answer).status).toBe(201);
  });

  it('a Claude Code that never answers is given up after the wait: refused, the process asked to leave, nothing written, the project free', async () => {
    const fixture = await board(['demo-song'], { resumeWaitMs: 1000 });
    await fixture.start('projects', 'demo-song', 'Render the preview');
    const first = fixture.spawned[0]!.child;
    first.says({ type: 'system', subtype: 'init', session_id: ID, apiKeySource: 'none' });
    await vi.waitFor(async () => expect((await panel(fixture)).session.session).toBe(ID));
    await fixture.call('POST', '/api/agent/projects/demo-song/end', { confirmed: true });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    const before = await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8');

    // The new process starts and says nothing at all.
    const refused = await resumeCall(fixture);

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Claude Code could not resume this session: Claude Code did not answer within 1 second.', reason: 'not-started', names: ['Claude Code did not answer within 1 second.'] });
    expect(fixture.spawned[1]!.child.killed).toEqual(['SIGTERM']);
    expect(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).toBe(before);
    expect(await fixture.claim('demo-song')).toBeUndefined();
    expect((await panel(fixture)).offer).toEqual({ startable: true, claim: null });
    expect((await fixture.start('projects', 'demo-song', 'Go on')).status).toBe(201);
  });

  it('a start or resume refused while a resumed session runs names the time of the resume', async () => {
    const clock = { at: NOW };
    const fixture = await ended({ clock });
    clock.at = minutes(40);
    await resumeAnswered(fixture);
    const refused = await fixture.start('projects', 'demo-song');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: `A session is already running in the board (since ${clockTime(minutes(40))}).`, reason: 'hosted-claim', names: [clockTime(minutes(40))] });
  });
});
