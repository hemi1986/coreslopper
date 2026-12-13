// An agent session ends and frees its project (CMD-EndAgentSession, ST-171): the user's "End session" – POST
// /api/agent/(projects|series)/<slug>/end – a session that sat 60 minutes without a turn, and a Claude Code that exits all end the
// hosted session with a reason, release the project's claim and keep the conversation. Here a fake Claude Code stands behind
// the host seam; the panel's End session is in tests/board-agent-session-page.test.ts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { board, cleanup, NOW } from './helpers/agent-board.ts';

afterEach(cleanup);

const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

/** A board with a hosted session on "demo-song" whose first turn ended: idle, with its cost. `clock` is the board's time. */
async function idle(clock: { at: Date } = { at: NOW }) {
  const fixture = await board(['demo-song'], { now: () => clock.at });
  await fixture.start('projects', 'demo-song', 'Render the preview');
  const child = fixture.spawned[0]!.child;
  child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
  child.says({ type: 'user', message: { role: 'user', content: 'Render the preview' }, parent_tool_use_id: null, isReplay: true });
  child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'text', text: 'The preview is rendering.' }] }, parent_tool_use_id: null });
  child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.12 });
  await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
  child.written.length = 0;
  return { ...fixture, child, clock };
}

type Fixture = Awaited<ReturnType<typeof idle>>;
const session = async (fixture: { get: Fixture['get'] }) => (await fixture.get('/api/agent/projects/demo-song')).body.session;
const end = (fixture: { call: Fixture['call'] }, body: unknown = {}, scope = 'projects') => fixture.call('POST', `/api/agent/${scope}/demo-song/end`, body);
const written = (child: { written: string[] }) => child.written.map((line) => JSON.parse(line));
const waitEnded = (fixture: { get: Fixture['get'] }) => vi.waitFor(async () => expect((await session(fixture)).state).toBe('ended'));

describe('ending an agent session (CMD-EndAgentSession)', () => {
  it('ST-171: The user ends an idle session', async () => {
    const fixture = await idle();
    const { child } = fixture;
    expect((await fixture.claim('demo-song')).origin).toBe('board');
    const before = await session(fixture);

    const ended = await end(fixture);

    expect(ended.status).toBe(201);
    expect(ended.body).toEqual({ project: 'demo-song', session: 's-1', endedAt: NOW.toISOString(), reason: 'user' });
    // The process is gone: Claude Code was asked to leave, and a turn that does not run is not interrupted first.
    expect(child.killed).toEqual(['SIGTERM']);
    expect(child.written).toEqual([]);
    // The session is ended with its reason, and the project has no live claim.
    const view = await session(fixture);
    expect(view).toMatchObject({ state: 'ended', endReason: 'user', endText: 'Ended by you.', endedAt: NOW.toISOString() });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 0, waiting: 0, sessions: [] });
    // The panel still shows the conversation, with the session's total cost estimate; the next action offers "Start in board" again.
    expect(view.conversation).toEqual(before.conversation);
    expect(view.totalUsd).toBe(0.12);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.offer).toEqual({ startable: true, claim: null });
    const again = await fixture.start('projects', 'demo-song', 'Go on');
    expect(again.status).toBe(201);
  });

  it("ST-171: Ending during a running turn needs the user's confirmation", async () => {
    const fixture = await idle();
    const { child } = fixture;
    const folder = join(fixture.root, 'projects', 'demo-song', 'review', 'questions');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 's012-still.json'), JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: [], asked_at: '2026-12-13T14:01:00.000Z', asked_by: 'board', status: 'open' }));
    // A turn is running, and it waits on a permission request.
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Render the final' })).status).toBe(201);
    child.says({ type: 'user', message: { role: 'user', content: 'Render the final' }, parent_tool_use_id: null, isReplay: true });
    child.says({ type: 'control_request', request_id: 'r-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'npm run cli -- render projects/demo-song' }, tool_use_id: 't-1' } });
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    child.written.length = 0;

    // Without the user's confirmation the board asks and ends nothing.
    const asked = await end(fixture);
    expect(asked.status).toBe(409);
    expect(asked.body).toEqual({ error: 'The agent is still working. End anyway?', reason: 'confirm', names: [] });
    expect(child.killed).toEqual([]);
    expect(child.written).toEqual([]);
    expect((await session(fixture)).state).toBe('running');
    // Something that is not the confirmation is no confirmation.
    expect((await end(fixture, { confirmed: 'yes' })).status).toBe(409);
    expect((await end(fixture, { confirmed: false })).status).toBe(409);

    const ended = await end(fixture, { confirmed: true });

    expect(ended.status).toBe(201);
    expect(ended.body).toEqual({ project: 'demo-song', session: 's-1', endedAt: NOW.toISOString(), reason: 'user' });
    // The turn is stopped – Claude Code gets the interrupt, then leaves – and the session is ended by the user.
    const sent = written(child);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'control_request', request: { subtype: 'interrupt' } });
    expect(child.killed).toEqual(['SIGTERM']);
    expect(await session(fixture)).toMatchObject({ state: 'ended', endReason: 'user', endText: 'Ended by you.' });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    // Its waiting permission request is gone, and the open board question stays open.
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 0, waiting: 0 });
    expect(JSON.parse(await readFile(join(folder, 's012-still.json'), 'utf8')).status).toBe('open');
    expect((await fixture.get('/api/agent')).body.total).toBe(1);
  });

  it('ST-171: A session without activity for 60 minutes ends by itself', async () => {
    const clock = { at: NOW };
    const fixture = await idle(clock);
    const { child } = fixture;

    // Not yet: 59 minutes after the last turn ended.
    clock.at = minutes(59);
    await fixture.handler.checkSessions();
    expect((await session(fixture)).state).toBe('idle');
    expect(child.killed).toEqual([]);

    // 60 minutes after the last turn ended, the board's next check ends the session.
    clock.at = minutes(60);
    await fixture.handler.checkSessions();

    expect(await session(fixture)).toMatchObject({ state: 'ended', endReason: 'idle 60 min', endText: 'Ended after 60 minutes without activity.', endedAt: minutes(60).toISOString() });
    expect(child.killed).toEqual(['SIGTERM']);
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    expect((await fixture.get('/api/agent')).body.hosted.live).toBe(0);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.offer).toEqual({ startable: true, claim: null });
  });

  it('ST-171: A session whose Claude Code exits is ended and named', async () => {
    const fixture = await idle();
    const { child } = fixture;
    const before = await session(fixture);
    expect((await fixture.claim('demo-song')).origin).toBe('board');

    child.complains('Error: connection to the API was lost\n');
    child.ends(1);
    await waitEnded(fixture);

    const view = await session(fixture);
    expect(view).toMatchObject({ state: 'ended', endReason: 'Claude Code exited', endCode: 1, endText: 'Claude Code exited (code 1).', endDetail: 'Error: connection to the API was lost' });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
    // The panel still shows the conversation.
    expect(view.conversation.slice(0, before.conversation.length)).toEqual(before.conversation);
    expect(view.conversation.length).toBeGreaterThan(0);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.offer.startable).toBe(true);
  });
});

describe('ending in the other ways the story names', () => {
  it('names a Claude Code that could not log in, with the line it gave, and ends the process', async () => {
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song', 'Render the preview');
    const child = fixture.spawned[0]!.child;
    child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'none' });
    child.says({ type: 'result', subtype: 'success', is_error: true, api_error_status: 401, result: 'Invalid API key · Please run /login', total_cost_usd: 0 });
    await waitEnded(fixture);

    expect(await session(fixture)).toMatchObject({ endReason: 'Claude Code exited', endLogin: true, endText: 'Claude Code could not log in.', endDetail: 'Invalid API key · Please run /login' });
    expect(child.killed).toEqual(['SIGTERM']);
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
  });

  it('names an exit by signal, and an exit that gave no error line has no detail', async () => {
    const fixture = await idle();
    fixture.child.ends(null, 'SIGKILL');
    await waitEnded(fixture);
    const view = await session(fixture);
    expect(view).toMatchObject({ endReason: 'Claude Code exited', endText: 'Claude Code exited (signal SIGKILL).' });
    expect(view).not.toHaveProperty('endDetail');
    expect(view).not.toHaveProperty('endCode');
  });

  it('keeps only the last error line, cut to a length the panel can show', async () => {
    const fixture = await idle();
    fixture.child.complains('first line\n' + 'x'.repeat(900) + '\n');
    fixture.child.ends(2);
    await waitEnded(fixture);
    const detail = (await session(fixture)).endDetail as string;
    expect(detail.startsWith('xxx')).toBe(true);
    expect(detail.length).toBeLessThanOrEqual(501);
  });

  it('ends with the board: the sessions end with the reason "board stopped" and the claim goes', async () => {
    const fixture = await idle();
    await fixture.handler.close();
    expect(await session(fixture)).toMatchObject({ state: 'ended', endReason: 'board stopped', endText: 'Ended because the board stopped.' });
    // Stopping the board waits until Claude Code has gone, so the claim is released when it returns.
    expect(await fixture.claim('demo-song')).toBeUndefined();
  });

  it('counts a claim whose board process is gone as ended with "board stopped"', async () => {
    const fixture = await board(['demo-song'], { boardPid: 100, processRuns: () => false });
    const folder = join(fixture.root, '.cache', 'agent-sessions');
    await mkdir(folder, { recursive: true });
    // What a board that died left: a claim, and a conversation that never saw the session end.
    const since = '2026-12-13T14:00:00.000Z';
    await writeFile(join(folder, 'demo-song.json'), JSON.stringify({ project: 'demo-song', origin: 'board', session: 'o-1', since, pid: 7001, board: 999_001 }));
    await writeFile(join(folder, 'demo-song.conversation.json'), JSON.stringify({ project: 'demo-song', scope: 'project', state: 'idle', since, session: 'o-1', conversation: [{ kind: 'user', text: 'Hi', at: since }] }));

    const panel = (await fixture.get('/api/agent/projects/demo-song')).body;

    expect(panel.session).toMatchObject({ state: 'ended', endReason: 'board stopped', endText: 'Ended because the board stopped.' });
    expect(panel.session.conversation).toHaveLength(1);
    expect(panel.offer).toEqual({ startable: true, claim: null });
  });

  it('is refused with nothing changed: no session, an ended one, the board container, a peer that is not this computer', async () => {
    const none = await board(['demo-song']);
    expect((await end(none)).body).toEqual({ error: 'No session is running.', reason: 'no-session', names: [] });
    expect(none.spawned).toHaveLength(0);

    const fixture = await idle();
    expect((await end(fixture, {}, 'projects')).status).toBe(201);
    const view = await session(fixture);
    const again = await end(fixture);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: 'No session is running.', reason: 'no-session', names: [] });
    expect(await session(fixture)).toEqual(view);
    expect(fixture.child.killed).toEqual(['SIGTERM']);

    const container = await board(['demo-song'], { container: true });
    expect((await end(container)).body).toEqual({ error: 'No session is running.', reason: 'no-session', names: [] });

    const live = await idle();
    const forged = await live.call('POST', '/api/agent/projects/demo-song/end', {}, { remote: '10.0.0.7' });
    expect(forged.status).toBe(403);
    expect(live.child.killed).toEqual([]);
    expect((await session(live)).state).toBe('idle');
    expect((await live.call('POST', '/api/agent/projects/demo-song/end', [])).status).toBe(400);
    expect((await live.call('POST', '/api/agent/projects/nope/end', {})).status).toBe(400);
  });

  it('ends only the session of its own project', async () => {
    const fixture = await board(['demo-song', 'demo-meme']);
    await fixture.start('projects', 'demo-song');
    await fixture.start('projects', 'demo-meme');
    expect((await end(fixture)).status).toBe(201);
    expect(fixture.spawned[0]!.child.killed).toEqual(['SIGTERM']);
    expect(fixture.spawned[1]!.child.killed).toEqual([]);
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 1, sessions: [{ slug: 'demo-meme' }] });
  });

  it('does not end a session that works: a running turn is never idle, and a turn that a stop left to its queue is running', async () => {
    const clock = { at: NOW };
    const fixture = await idle(clock);
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Render the final' })).status).toBe(201);
    clock.at = minutes(300);
    await fixture.handler.checkSessions();
    expect((await session(fixture)).state).toBe('running');
    expect(fixture.child.killed).toEqual([]);
    // The turn ends: the 60 minutes count from then on, not from the start of the session.
    fixture.child.says({ type: 'user', message: { role: 'user', content: 'Render the final' }, parent_tool_use_id: null, isReplay: true });
    fixture.child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.2 });
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    clock.at = minutes(359);
    await fixture.handler.checkSessions();
    expect((await session(fixture)).state).toBe('idle');
    clock.at = minutes(360);
    await fixture.handler.checkSessions();
    expect((await session(fixture)).endReason).toBe('idle 60 min');
  });

  it('holds the project until Claude Code has gone: the session reads ended at once, no second one starts, and a process that stays is killed after 5 seconds', async () => {
    const fixture = await idle();
    const { child } = fixture;
    // A Claude Code that ignores SIGTERM.
    child.kill = (signal: NodeJS.Signals = 'SIGTERM') => (child.killed.push(signal), true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      expect((await end(fixture)).status).toBe(201);

      // It reads ended, and the chip no longer counts it – but its process runs, so the claim stays and nothing else starts there.
      expect(await session(fixture)).toMatchObject({ state: 'ended', endReason: 'user', endText: 'Ended by you.' });
      expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 0, sessions: [] });
      expect((await fixture.claim('demo-song')).origin).toBe('board');
      expect((await fixture.get('/api/agent/projects/demo-song')).body.offer.startable).toBe(false);
      const refused = await fixture.start('projects', 'demo-song', 'Go on');
      expect(refused.status).toBe(409);
      expect(refused.body.reason).toBe('hosted-claim');
      expect(fixture.spawned).toHaveLength(1);
      // The end is not repeated meanwhile, and an idle check does not touch it.
      expect((await end(fixture)).status).toBe(409);
      await fixture.handler.checkSessions();

      vi.advanceTimersByTime(4999);
      expect(child.killed).toEqual(['SIGTERM']);
      vi.advanceTimersByTime(1);
      expect(child.killed).toEqual(['SIGTERM', 'SIGKILL']);

      // Once the process has closed, the claim is released and the project is free.
      child.ends(null, 'SIGKILL');
      await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
      expect((await session(fixture)).endReason).toBe('user');
      expect((await fixture.get('/api/agent/projects/demo-song')).body.offer).toEqual({ startable: true, claim: null });
      expect((await fixture.start('projects', 'demo-song', 'Go on')).status).toBe(201);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not kill a Claude Code that left after SIGTERM', async () => {
    const fixture = await idle();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      expect((await end(fixture)).status).toBe(201);
      await vi.waitFor(async () => expect(await fixture.claim('demo-song')).toBeUndefined());
      vi.advanceTimersByTime(60_000);
      expect(fixture.child.killed).toEqual(['SIGTERM']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names no error line that an earlier turn or a harmless warning left: a turn that ends without error clears it', async () => {
    const fixture = await idle();
    const { child } = fixture;
    child.complains('(node:1) DeprecationWarning: something old\n');
    child.says({ type: 'user', message: { role: 'user', content: 'Again' }, parent_tool_use_id: null, isReplay: true });
    child.says({ type: 'result', subtype: 'success', is_error: true, result: 'Overloaded, try again', total_cost_usd: 0.2 });
    child.says({ type: 'user', message: { role: 'user', content: 'And again' }, parent_tool_use_id: null, isReplay: true });
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.3 });
    await vi.waitFor(async () => expect((await session(fixture)).totalUsd).toBe(0.3));

    child.ends(0);
    await waitEnded(fixture);

    const view = await session(fixture);
    expect(view).toMatchObject({ endReason: 'Claude Code exited', endText: 'Claude Code exited (code 0).' });
    expect(view).not.toHaveProperty('endDetail');
  });

  it('adds up the turns\' cost estimates: only the total of the session is kept, not a figure for a turn it did not finish', async () => {
    const fixture = await idle();
    fixture.child.says({ type: 'user', message: { role: 'user', content: 'Again' }, parent_tool_use_id: null, isReplay: true });
    fixture.child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.3 });
    await vi.waitFor(async () => expect((await session(fixture)).totalUsd).toBe(0.3));
    await end(fixture);
    expect((await session(fixture)).totalUsd).toBe(0.3);
    // A session without a finished turn has no estimate.
    const quiet = await board(['demo-meme']);
    await quiet.start('projects', 'demo-meme');
    await quiet.call('POST', '/api/agent/projects/demo-meme/end', {});
    expect((await quiet.get('/api/agent/projects/demo-meme')).body.session).not.toHaveProperty('totalUsd');
  });
});
