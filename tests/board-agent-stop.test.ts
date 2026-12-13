// The user stops the agent's turn (CMD-StopAgentTurn, ST-170): the board's route POST /api/agent/(projects|series)/<slug>/stop
// sends Claude Code's `interrupt` control request to the hosted session – here a fake Claude Code behind the host seam – and
// the session stays live. The page's Stop button is in tests/board-agent-session-page.test.ts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { board, cleanup, NOW, type Fixture } from './helpers/agent-board.ts';

afterEach(cleanup);

/** A board with a live hosted session on "demo-song" whose turn runs (it was started with a first message). */
async function running(first = 'Render the preview') {
  const fixture = await board(['demo-song']);
  await fixture.start('projects', 'demo-song', first);
  const child = fixture.spawned[0]!.child;
  child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
  // The first message reached the agent: Claude Code echoed it.
  child.says({ type: 'user', message: { role: 'user', content: first }, parent_tool_use_id: null, isReplay: true });
  child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'tool_use', id: 't-1', name: 'Bash', input: { command: 'npm run cli -- render projects/demo-song' } }] }, parent_tool_use_id: null });
  child.written.length = 0;
  return { ...fixture, child };
}

const stop = (fixture: Fixture, scope = 'projects', slug = 'demo-song') => fixture.call('POST', `/api/agent/${scope}/${slug}/stop`, {});
const session = async (fixture: Fixture) => (await fixture.get('/api/agent/projects/demo-song')).body.session;
const written = (child: { written: string[] }) => child.written.map((line) => JSON.parse(line));

/** Claude Code asks whether a tool call may run (S6): the call waits for the board's answer. */
const permissionRequest = (id: string) => ({
  type: 'control_request',
  request_id: id,
  request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ffmpeg -i renders/master.mp4 -frames:v 1 /tmp/f.png' }, tool_use_id: 't-9' },
});

/** The turn after an interrupt (S7): Claude Code answers the request and ends the turn with `error_during_execution`. */
const interrupted = (requestId: string) => [
  { type: 'control_response', response: { subtype: 'success', request_id: requestId, response: { still_queued: [] } } },
  { type: 'result', subtype: 'error_during_execution', is_error: true, terminal_reason: 'aborted_tools', result: '', total_cost_usd: 0.1 },
];

describe('stopping the agent\'s turn (CMD-StopAgentTurn)', () => {
  it('ST-170: The user stops a running turn and the session stays', async () => {
    const fixture = await running();
    const { child } = fixture;
    const folder = join(fixture.root, 'projects', 'demo-song', 'review', 'questions');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 's012-still.json'), JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: [], asked_at: '2026-12-13T14:01:00.000Z', asked_by: 'board', status: 'open' }));
    expect((await session(fixture)).state).toBe('running');

    const stopped = await stop(fixture);

    expect(stopped.status).toBe(201);
    expect(stopped.body).toEqual({ project: 'demo-song', session: 's-1', stoppedAt: NOW.toISOString() });
    // Claude Code gets the interrupt as one control request of the protocol, and nothing else.
    const sent = written(child);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'control_request', request: { subtype: 'interrupt' } });
    expect(typeof sent[0].request_id).toBe('string');
    // The turn has ended, the conversation says who stopped it and the session is live without a running turn.
    let view = await session(fixture);
    expect(view.state).toBe('idle');
    expect(view.conversation.at(-1)).toMatchObject({ kind: 'notice', text: 'Stopped by you' });
    expect(child.killed).toEqual([]);

    // What Claude Code reports afterwards is no second word about it: no error line, the turn's cost, still live.
    for (const event of interrupted(sent[0].request_id)) child.says(event);
    await vi.waitFor(async () => expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'cost' }));
    view = await session(fixture);
    expect(view.state).toBe('idle');
    expect(view.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'tool', 'notice', 'cost']);
    expect((await fixture.claim('demo-song')).origin).toBe('board');
    expect((await fixture.get('/api/agent')).body.hosted.live).toBe(1);

    // The board question stays open.
    expect(JSON.parse(await readFile(join(folder, 's012-still.json'), 'utf8')).status).toBe('open');
    expect((await fixture.get('/api/agent')).body.total).toBe(1);

    // The session takes the next message like any other: a new turn.
    const next = await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Use the cached still' });
    expect(next.status).toBe(201);
    expect(next.body.queued).toBe(false);
    expect((await session(fixture)).state).toBe('running');
  });

  it('ST-170: A waiting permission request goes with its turn', async () => {
    const fixture = await running();
    const { child } = fixture;
    child.says(permissionRequest('r-1'));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 1, waiting: 1, sessions: [{ slug: 'demo-song', waiting: 1 }] });

    const stopped = await stop(fixture);

    expect(stopped.status).toBe(201);
    // The request is no longer waiting, and the board answers it with nothing: it goes with its turn.
    const hosted = (await fixture.get('/api/agent')).body.hosted;
    expect(hosted).toMatchObject({ live: 1, waiting: 0, sessions: [{ slug: 'demo-song', waiting: 0 }] });
    expect(written(child).map((line) => line.type)).toEqual(['control_request']);
    expect((await session(fixture)).state).toBe('idle');
  });

  it('ST-170: A stop with nothing running changes nothing', async () => {
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song');
    const child = fixture.spawned[0]!.child;
    child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
    child.written.length = 0;
    const before = await session(fixture);
    expect(before.state).toBe('idle');

    const refused = await stop(fixture);

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Nothing is running.', reason: 'nothing-running', names: [] });
    expect(child.written).toEqual([]);
    expect(await session(fixture)).toEqual(before);
    expect((await fixture.get('/api/agent')).body.hosted.live).toBe(1);
  });

  it('answers a stop with no session, an ended session and the board container the same: nothing is running', async () => {
    const fixture = await board(['demo-song']);
    expect((await stop(fixture)).body).toEqual({ error: 'Nothing is running.', reason: 'nothing-running', names: [] });
    expect(fixture.spawned).toHaveLength(0);

    await fixture.start('projects', 'demo-song', 'Render the preview');
    fixture.spawned[0]!.child.ends(0);
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('ended'));
    expect((await stop(fixture)).status).toBe(409);

    const container = await board(['demo-song'], { container: true });
    expect((await stop(container)).body).toEqual({ error: 'Nothing is running.', reason: 'nothing-running', names: [] });
  });

  it('stops only from the computer the board runs on, and only a hosted session of its own project', async () => {
    const fixture = await running();
    const forged = await fixture.call('POST', '/api/agent/projects/demo-song/stop', {}, { remote: '10.0.0.7' });
    expect(forged.status).toBe(403);
    expect(fixture.spawned[0]!.child.written).toEqual([]);
    expect((await session(fixture)).state).toBe('running');
  });

  it('keeps the messages still queued: they reach the agent after the stop, and the session works on', async () => {
    const fixture = await running();
    const { child } = fixture;
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Keep the old framing' })).body.queued).toBe(true);
    child.written.length = 0;

    await stop(fixture);

    // The queued message is not taken back and keeps its mark until Claude Code hands it to the agent.
    const view = await session(fixture);
    expect(view.state).toBe('running');
    expect(view.conversation.find((entry: { text: string }) => entry.text === 'Keep the old framing').queued).toBe(true);
    for (const event of interrupted(JSON.parse(child.written[0]!).request_id)) child.says(event);
    child.says({ type: 'user', message: { role: 'user', content: 'Keep the old framing' }, parent_tool_use_id: null, isReplay: true });
    await vi.waitFor(async () => expect((await session(fixture)).conversation.find((entry: { text: string }) => entry.text === 'Keep the old framing')).not.toHaveProperty('queued'));
    expect((await session(fixture)).state).toBe('running');
  });

  it('ignores what the stopped turn still says until its result, and a request it had open is not counted again', async () => {
    const fixture = await running();
    const { child } = fixture;
    child.says(permissionRequest('r-1'));
    await stop(fixture);
    child.says({ type: 'control_cancel_request', request_id: 'r-1' });
    child.says({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm-2' } }, parent_tool_use_id: null, api_message_id: 'm-2' });
    expect((await session(fixture)).state).toBe('idle');
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0);
  });

  it('a permission request is counted while its turn waits, and goes when the turn ends or Claude Code cancels it', async () => {
    const fixture = await running();
    const { child } = fixture;
    child.says(permissionRequest('r-1'));
    child.says(permissionRequest('r-2'));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(2));
    child.says({ type: 'control_cancel_request', request_id: 'r-1' });
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0));
  });
});
