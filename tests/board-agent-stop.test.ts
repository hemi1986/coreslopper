// The user stops the agent's turn (CMD-StopAgentTurn, ST-170): the board's route POST /api/agent/(projects|series)/<slug>/stop
// sends Claude Code's `interrupt` control request to the hosted session – here a fake Claude Code behind the host seam – and
// the session stays live. The page's Stop button is in tests/board-agent-session-page.test.ts.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { board, cleanup, NOW, repo, type Fixture } from './helpers/agent-board.ts';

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
    // The count is part of the claim: its change reaches the open pages as a `session` announcement and reloads their chip.
    await vi.waitFor(async () => expect((await fixture.claim('demo-song')).waiting).toBe(1));

    const stopped = await stop(fixture);

    expect(stopped.status).toBe(201);
    // The request is no longer waiting, and the board answers it with nothing: it goes with its turn.
    const hosted = (await fixture.get('/api/agent')).body.hosted;
    expect(hosted).toMatchObject({ live: 1, waiting: 0, sessions: [{ slug: 'demo-song', waiting: 0 }] });
    expect(written(child).map((line) => line.type)).toEqual(['control_request']);
    expect((await session(fixture)).state).toBe('idle');
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).not.toHaveProperty('waiting'));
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

  it('ignores what the stopped turn still says until its result: no line after "Stopped by you", no empty line before it', async () => {
    const fixture = await running();
    const { child } = fixture;
    child.says(permissionRequest('r-1'));
    // A text block has started and is still empty when the user clicks.
    child.says({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null, api_message_id: 'm-2' });
    await stop(fixture);
    child.says({ type: 'control_cancel_request', request_id: 'r-1' });
    child.says({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm-2' } }, parent_tool_use_id: null, api_message_id: 'm-2' });
    child.says({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null, api_message_id: 'm-2' });
    child.says({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'Too late' } }, parent_tool_use_id: null, api_message_id: 'm-2' });
    child.says({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 }, parent_tool_use_id: null, api_message_id: 'm-2' });
    child.says({ type: 'assistant', message: { id: 'm-3', role: 'assistant', content: [{ type: 'text', text: 'Also too late' }, { type: 'tool_use', id: 't-2', name: 'Bash', input: { command: 'echo late' } }] }, parent_tool_use_id: null });
    child.says({ type: 'result', subtype: 'success', is_error: false, result: '', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'cost' }));
    const view = await session(fixture);
    expect(view.state).toBe('idle');
    expect(view.conversation.map((entry: { kind: string; text: string }) => [entry.kind, entry.text])).toEqual([
      ['user', 'Render the preview'],
      ['tool', 'npm run cli -- render projects/demo-song'],
      // The request stays at its place in the conversation, no longer waiting (ST-172).
      ['permission', 'ffmpeg -i renders/master.mp4 -frames:v 1 /tmp/f.png'],
      ['notice', 'Stopped by you'],
      ['cost', expect.any(String)],
    ]);
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0);
  });

  it('a second click while the turn is being stopped sends no second interrupt and says nothing twice', async () => {
    const fixture = await running();
    const { child } = fixture;
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Keep the old framing' })).body.queued).toBe(true);
    child.written.length = 0;
    expect((await stop(fixture)).status).toBe(201);
    // A message is queued, so the session reads "running" – but the turn is already being stopped.
    expect((await session(fixture)).state).toBe('running');

    const again = await stop(fixture);

    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ reason: 'nothing-running' });
    expect(written(child).map((line) => line.request?.subtype)).toEqual(['interrupt']);
    expect((await session(fixture)).conversation.filter((entry: { stopped?: boolean }) => entry.stopped)).toHaveLength(1);
  });

  it('stops before Claude Code echoed the turn\'s own message: no queued message is waiting, so the session is idle and the next turn is not hidden', async () => {
    // The first message is in Claude Code's input while it starts up: it has not been echoed, and it is no queued message.
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song', 'Render the preview');
    const child = fixture.spawned[0]!.child;
    child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
    child.written.length = 0;

    expect((await stop(fixture)).status).toBe(201);

    let view = await session(fixture);
    expect(view.state).toBe('idle');
    expect(view.conversation.at(-1)).toMatchObject({ stopped: true });
    expect((await stop(fixture)).status).toBe(409);
    expect(written(child)).toHaveLength(1);
    // The interrupt met no turn, so no result comes for it. The message then reaches the agent: a new turn, which is not hidden.
    child.says({ type: 'user', message: { role: 'user', content: 'Render the preview' }, parent_tool_use_id: null, isReplay: true });
    child.says(permissionRequest('r-7'));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    expect((await session(fixture)).state).toBe('running');
    child.says({ type: 'assistant', message: { id: 'm-9', role: 'assistant', content: [{ type: 'text', text: 'Rendering.' }] }, parent_tool_use_id: null });
    child.says({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'The render failed', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    view = await session(fixture);
    expect(view.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'notice', 'permission', 'assistant', 'error', 'cost']);
    expect(view.conversation[4]).toMatchObject({ text: 'The render failed' });
  });

  it('keeps a message sent while the turn is still ending as queued until Claude Code echoes it', async () => {
    const fixture = await running();
    const { child } = fixture;
    await stop(fixture);

    const sent = await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Use the cached still' });

    expect(sent.body.queued).toBe(true);
    for (const event of interrupted('x')) child.says(event);
    await vi.waitFor(async () => expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'cost' }));
    // Not idle: the message waits for its turn.
    expect((await session(fixture)).state).toBe('running');
    child.says({ type: 'user', message: { role: 'user', content: 'Use the cached still' }, parent_tool_use_id: null, isReplay: true });
    await vi.waitFor(async () => expect((await session(fixture)).conversation.find((entry: { text: string }) => entry.text === 'Use the cached still')).not.toHaveProperty('queued'));
    expect((await session(fixture)).state).toBe('running');
  });

  it('a permission request is counted while it waits, and goes when Claude Code cancels it – a turn\'s result does not take it back', async () => {
    const fixture = await running();
    const { child } = fixture;
    child.says(permissionRequest('r-1'));
    child.says(permissionRequest('r-2'));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(2));
    child.says({ type: 'control_cancel_request', request_id: 'r-1' });
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    // A request waits until it is decided, cancelled, its turn stopped or its session ended: a background task may still wait on it
    // when the main turn's result arrives (ST-172).
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1);
    child.says({ type: 'control_cancel_request', request_id: 'r-2' });
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0));
  });
});

describe('what Claude Code really sent around an interrupt (recorded 2026-12-13 with claude 2.1.346, tests/fixtures/claude-code/)', () => {
  type Chunk = { stream: 'stdout' | 'stderr'; text: string };
  const recorded = async (name: string): Promise<Chunk[]> => JSON.parse(await readFile(join(repo, 'tests', 'fixtures', 'claude-code', `${name}.json`), 'utf8')).chunks;
  const lines = (chunks: Chunk[]) => chunks.map((chunk) => JSON.parse(chunk.text) as { type: string });
  const replay = (child: { stdout: { emit(event: 'data', chunk: Buffer): unknown } }, chunks: Chunk[]) => {
    for (const chunk of chunks) child.stdout.emit('data', Buffer.from(chunk.text));
  };
  /** The index of the first recorded line of this type. */
  const at = (chunks: Chunk[], type: string) => lines(chunks).findIndex((line) => line.type === type);

  it('an interrupt while a permission request waits: Claude Code withdraws the request and ends the turn', async () => {
    const chunks = await recorded('interrupt-permission');
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song', 'Run this exact command with the Bash tool and nothing else: touch stop-probe.txt');
    const child = fixture.spawned[0]!.child;
    const cancel = at(chunks, 'control_cancel_request');

    // The turn waits on the request.
    replay(child, chunks.slice(0, cancel));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
    expect((await session(fixture)).state).toBe('running');
    child.written.length = 0;
    expect((await stop(fixture)).status).toBe(201);
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0);

    // What Claude Code sends afterwards ends the turn without a second word: no error line, the cost, a live session.
    replay(child, chunks.slice(cancel));
    await vi.waitFor(async () => expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'cost' }));
    const view = await session(fixture);
    expect(view.state).toBe('idle');
    expect(view.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'tool', 'permission', 'notice', 'cost']);
    expect(view.conversation[3]).toMatchObject({ stopped: true, text: 'Stopped by you' });
    // The request Claude Code withdrew is still in the conversation, and no longer waiting.
    expect(view.conversation[2]).toMatchObject({ kind: 'permission', tool: 'Bash', text: 'touch stop-probe.txt', rule: 'Bash(touch stop-probe.txt)' });
    expect(view.conversation[2]).not.toHaveProperty('waiting');
    expect(written(child).map((line) => line.request.subtype)).toEqual(['interrupt']);
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 1, waiting: 0 });
    expect(child.killed).toEqual([]);
  });

  it('an interrupt with a message queued: it is not taken back, and Claude Code answers it in a turn of its own', async () => {
    const chunks = await recorded('interrupt-queued');
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song', 'Run this exact command with the Bash tool and nothing else: node -e "setTimeout(()=>{},40000)"');
    const child = fixture.spawned[0]!.child;
    const ended = at(chunks, 'result');
    const interruptAnswer = lines(chunks).findIndex((line, i) => line.type === 'control_response' && i > at(chunks, 'control_request') + 1);

    // The command runs; the user sends a message and stops the turn.
    replay(child, chunks.slice(0, interruptAnswer));
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'Then reply with the single word DONE.' })).body.queued).toBe(true);
    expect((await stop(fixture)).status).toBe(201);
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(0);
    expect((await session(fixture)).state).toBe('running');

    // The stopped turn ends: no error line, and the session waits for the queued message's turn.
    replay(child, chunks.slice(interruptAnswer, ended + 1));
    await vi.waitFor(async () => expect((await session(fixture)).conversation.some((entry: { kind: string }) => entry.kind === 'cost')).toBe(true));
    let view = await session(fixture);
    expect(view.state).toBe('running');
    expect(view.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'tool', 'permission', 'user', 'notice', 'cost']);
    expect(view.conversation[3]).toMatchObject({ text: 'Then reply with the single word DONE.', queued: true });

    // Claude Code echoes the message and answers it: the mark goes, the answer shows, the session is idle.
    replay(child, chunks.slice(ended + 1));
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    view = await session(fixture);
    expect(view.conversation[3]).not.toHaveProperty('queued');
    expect(view.conversation.map((entry: { kind: string; text: string }) => [entry.kind, entry.text]).slice(4)).toEqual([
      ['notice', 'Stopped by you'],
      ['cost', expect.any(String)],
      ['assistant', 'DONE'],
      ['cost', expect.any(String)],
    ]);
    expect(view.conversation.filter((entry: { kind: string }) => entry.kind === 'error')).toEqual([]);
    expect(child.killed).toEqual([]);
  });
});
