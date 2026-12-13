// The user talks to the agent (CMD-SendAgentMessage, ST-169): the board's route
// POST /api/agent/(projects|series)/<slug>/messages puts the user's message into the hosted session – here a fake Claude Code
// behind the host seam – and the conversation (RM-AgentConversation) shows what the agent writes and does as it
// does it. The page's own part is in tests/board-agent-session-page.test.ts.
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AGENT_MESSAGE_MAX } from '@coreslopper/core';
import { board, cleanup, type Fixture } from './helpers/agent-board.ts';

afterEach(cleanup);

/** A board with a live hosted session on "demo-song" (a fake Claude Code that has reported its session). */
async function live(first?: string) {
  const fixture = await board(['demo-song']);
  await fixture.start('projects', 'demo-song', first);
  const child = fixture.spawned[0]!.child;
  child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
  child.written.length = 0;
  return { ...fixture, child };
}

const send = (fixture: Fixture, message: unknown, scope = 'projects', slug = 'demo-song') => fixture.call('POST', `/api/agent/${scope}/${slug}/messages`, message === undefined ? {} : { message });
const conversation = async (fixture: Fixture) => (await fixture.get('/api/agent/projects/demo-song')).body.session.conversation as Record<string, unknown>[];
const written = (child: { written: string[] }) => child.written.map((line) => JSON.parse(line));

/** The events Claude Code streams while it writes a text answer, the way the recorded turn does (tests/fixtures/claude-code/turn-ok.json). */
const streamText = (id: string, pieces: string[]) => [
  { type: 'stream_event', event: { type: 'message_start', message: { id } }, parent_tool_use_id: null, api_message_id: id },
  { type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, parent_tool_use_id: null, api_message_id: id },
  ...pieces.map((text) => ({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, parent_tool_use_id: null, api_message_id: id })),
];
const finishText = (id: string, text: string) => [
  { type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'text', text }] }, parent_tool_use_id: null },
  { type: 'stream_event', event: { type: 'content_block_stop', index: 0 }, parent_tool_use_id: null, api_message_id: id },
];
const result = (total: number) => ({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: total });

describe('sending a message to the hosted session (CMD-SendAgentMessage)', () => {
  it('ST-169: The user sends a message and reads the answer as it is written', async () => {
    const fixture = await live();
    const { child } = fixture;

    const sent = await send(fixture, 'Make shot 12 warmer');

    expect(sent.status).toBe(201);
    expect(sent.body).toEqual({ project: 'demo-song', session: 's-1', text: 'Make shot 12 warmer', sentAt: '2026-12-13T14:02:00.000Z', queued: false });
    // The message goes to Claude Code as one line of the protocol, and the conversation shows it as the user's.
    expect(written(child)).toEqual([{ type: 'user', message: { role: 'user', content: 'Make shot 12 warmer' }, parent_tool_use_id: null }]);
    expect(await conversation(fixture)).toMatchObject([{ kind: 'user', text: 'Make shot 12 warmer' }]);
    expect((await conversation(fixture))[0]).not.toHaveProperty('queued');

    // The agent's text appears while the turn runs: after the first piece, then after the second.
    const [start, block, first, second] = streamText('m-1', ['Warmer', ', as asked']);
    for (const event of [start, block, first]) child.says(event);
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'assistant', text: 'Warmer' }));
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('running');
    child.says(second);
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'assistant', text: 'Warmer, as asked' }));
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('running');
    for (const event of finishText('m-1', 'Warmer, as asked')) child.says(event);
    // When the turn ends the conversation shows its cost estimate.
    child.says(result(0.42));
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'cost', usd: 0.42, text: 'est. $0.42' }));
    const { session } = (await fixture.get('/api/agent/projects/demo-song')).body;
    expect(session.state).toBe('idle');
    expect(session.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'assistant', 'cost']);
    expect(session.conversation[1].text).toBe('Warmer, as asked');
  });

  it('ST-169: A message sent during a running turn is queued', async () => {
    const fixture = await live('Render the preview');
    const { child } = fixture;
    // The turn runs a tool call.
    child.says({ type: 'assistant', message: { id: 'm-1', role: 'assistant', content: [{ type: 'tool_use', id: 't-1', name: 'Bash', input: { command: 'npm run cli -- render projects/demo-song' } }] }, parent_tool_use_id: null });

    const sent = await send(fixture, 'Keep the old framing');

    // Sent at once, and shown as queued.
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ text: 'Keep the old framing', queued: true });
    expect(written(child).at(-1)).toEqual({ type: 'user', message: { role: 'user', content: 'Keep the old framing' }, parent_tool_use_id: null });
    expect(await conversation(fixture)).toMatchObject([{ kind: 'user', text: 'Render the preview' }, { kind: 'tool', tool: 'Bash' }, { kind: 'user', text: 'Keep the old framing', queued: true }]);

    // After the tool call Claude Code hands the message to the agent and echoes it: the mark goes.
    child.says({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't-1', content: 'ok' }] }, parent_tool_use_id: null });
    expect(((await conversation(fixture))[2] as { queued?: boolean }).queued).toBe(true);
    child.says({ type: 'user', message: { role: 'user', content: 'Keep the old framing' }, parent_tool_use_id: null, isReplay: true });
    await vi.waitFor(async () => expect((await conversation(fixture))[2]).not.toHaveProperty('queued'));
    expect(await conversation(fixture)).toMatchObject([{ kind: 'user' }, { kind: 'tool' }, { kind: 'user', text: 'Keep the old framing' }]);
  });

  it('ST-169: A message that is too long is refused', async () => {
    const fixture = await live();
    const before = await conversation(fixture);

    const refused = await send(fixture, 'x'.repeat(AGENT_MESSAGE_MAX + 1));

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'A message has at most 20,000 characters.', reason: 'too-long', names: [] });
    expect(fixture.spawned[0]!.child.written).toEqual([]);
    expect(await conversation(fixture)).toEqual(before);
    // The limit counts after trimming; 20,000 characters go through.
    expect((await send(fixture, `  ${'x'.repeat(AGENT_MESSAGE_MAX)}  `)).status).toBe(201);
    expect(((await conversation(fixture)).at(-1) as { text: string }).text).toHaveLength(AGENT_MESSAGE_MAX);
  });

  it('a message without a live session is refused, and nothing is started', async () => {
    const fixture = await board(['demo-song']);

    const refused = await send(fixture, 'Make shot 12 warmer');

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'No session is running. Start one first.', reason: 'no-session', names: [] });
    expect(fixture.spawned).toHaveLength(0);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session).toBeNull();
  });
});

describe('the conversation of a hosted session (RM-AgentConversation)', () => {
  it('shows one line per tool call with the tool and what it runs or touches, a subagent as one line with its name', async () => {
    const fixture = await live('/video-status demo-song');
    const { child } = fixture;
    const tool = (id: string, name: string, input: Record<string, unknown>, inside: string | null = null) =>
      child.says({ type: 'assistant', message: { id: `m-${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input }] }, parent_tool_use_id: inside });
    tool('t1', 'Bash', { command: 'npm run cli -- status projects/demo-song' });
    tool('t2', 'Read', { file_path: join(fixture.root, 'projects', 'demo-song', 'brief.md') });
    tool('t3', 'Edit', { file_path: '/elsewhere/notes.md' });
    tool('t4', 'Grep', { pattern: 'warm', path: 'projects' });
    tool('t5', 'Agent', { subagent_type: 'art-director', description: 'Judge the stills' });
    // What the subagent does inside is the one line of its call, and a tool call is never shown twice.
    tool('t6', 'Bash', { command: 'echo inside' }, 't5');
    tool('t1', 'Bash', { command: 'npm run cli -- status projects/demo-song' });
    tool('t7', 'Mystery', {});
    await vi.waitFor(async () => expect(await conversation(fixture)).toHaveLength(7));
    expect((await conversation(fixture)).slice(1).map((entry) => [entry.kind, entry.tool, entry.text])).toEqual([
      ['tool', 'Bash', 'npm run cli -- status projects/demo-song'],
      ['tool', 'Read', join('projects', 'demo-song', 'brief.md')],
      ['tool', 'Edit', '/elsewhere/notes.md'],
      ['tool', 'Grep', 'warm'],
      ['tool', 'Agent', 'art-director'],
      ['tool', 'Mystery', ''],
    ]);
  });

  it('shows the whole text of a message that was not streamed, and no second copy of one that was', async () => {
    const fixture = await live('hi');
    const { child } = fixture;
    child.says({ type: 'assistant', message: { id: 'a-1', role: 'assistant', content: [{ type: 'text', text: 'No partial messages here.' }] }, parent_tool_use_id: null });
    for (const event of [...streamText('a-2', ['Streamed ', 'text']), ...finishText('a-2', 'Streamed text')]) child.says(event);
    await vi.waitFor(async () => expect((await conversation(fixture)).map((entry) => entry.text)).toEqual(['hi', 'No partial messages here.', 'Streamed text']));
  });

  it('says the cost of each turn as the difference to the turn before, and that a subscription covers it', async () => {
    const fixture = await board(['demo-song', 'demo-meme']);
    await fixture.start('projects', 'demo-song', 'first');
    const [paid] = fixture.spawned.map((spawn) => spawn.child);
    paid!.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
    paid!.says(result(0.118));
    await send(fixture, 'second');
    paid!.says(result(0.137));
    await vi.waitFor(async () => expect((await conversation(fixture)).filter((entry) => entry.kind === 'cost')).toHaveLength(2));
    expect((await conversation(fixture)).filter((entry) => entry.kind === 'cost').map((entry) => [entry.text, entry.usd])).toEqual([
      ['est. $0.12', 0.118],
      ['est. $0.02', 0.019],
    ]);

    await fixture.start('projects', 'demo-meme', 'hi');
    const subscribed = fixture.spawned[1]!.child;
    subscribed.says({ type: 'system', subtype: 'init', session_id: 's-2', apiKeySource: 'none' });
    subscribed.says(result(0.2));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent/projects/demo-meme')).body.session.conversation).toHaveLength(2));
    expect((await fixture.get('/api/agent/projects/demo-meme')).body.session.conversation[1]).toMatchObject({ kind: 'cost', text: 'covered by your subscription', subscription: true });
  });

  it('shows a turn the user did not start like any other turn', async () => {
    const fixture = await live('go');
    const { child } = fixture;
    child.says(result(0.1));
    await vi.waitFor(async () => expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('idle'));
    // A background task finished: the agent writes without a message of the user's.
    for (const event of streamText('bg-1', ['The render is done.'])) child.says(event);
    await vi.waitFor(async () => expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('running'));
    for (const event of finishText('bg-1', 'The render is done.')) child.says(event);
    child.says(result(0.15));
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'cost', usd: 0.05 }));
    expect((await conversation(fixture)).map((entry) => entry.kind)).toEqual(['user', 'cost', 'assistant', 'cost']);
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('idle');
  });

  it('marks a message queued only during a running turn, and each echo clears its own message', async () => {
    const fixture = await live();
    const { child } = fixture;
    expect((await send(fixture, 'one')).body.queued).toBe(false);
    expect((await send(fixture, 'two')).body.queued).toBe(true);
    expect((await send(fixture, 'three')).body.queued).toBe(true);
    const echo = (text: string) => child.says({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, parent_tool_use_id: null, isReplay: true });
    echo('one');
    echo('two');
    await vi.waitFor(async () => expect((await conversation(fixture)).map((entry) => entry.queued ?? false)).toEqual([false, false, true]));
    // A session that ends keeps no mark of a message that never reached the agent.
    child.ends(0);
    await vi.waitFor(async () => expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    expect((await conversation(fixture)).map((entry) => entry.queued ?? false)).toEqual([false, false, false]);
  });

  it('refuses an empty message and a message that is not text', async () => {
    const fixture = await live();
    const empty = await send(fixture, '  \n ');
    expect(empty.status).toBe(409);
    expect(empty.body).toMatchObject({ reason: 'empty' });
    for (const bad of [42, { text: 'x' }, null, ['x']]) expect((await send(fixture, bad)).status).toBe(400);
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', {})).status).toBe(400);
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/messages', undefined, { raw: '[1]' })).status).toBe(400);
    expect((await send(fixture, 'hi', 'projects', 'nobody')).status).toBe(400);
    expect(fixture.spawned[0]!.child.written).toEqual([]);
  });

  it('sends a message only from the loopback, and says the board container has no session', async () => {
    const fixture = await live();
    const remote = await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'hi' }, { remote: '10.0.0.7' });
    expect(remote.status).toBe(403);
    expect(fixture.spawned[0]!.child.written).toEqual([]);
    const container = await board(['demo-song'], { container: true });
    const refused = await container.call('POST', '/api/agent/projects/demo-song/messages', { message: 'hi' }, { remote: '172.17.0.1' });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ reason: 'no-session' });
  });

  it('keeps a message to a series\' session in that series', async () => {
    const fixture = await board(['neon']);
    const { createSeries } = await import('../packages/cli/src/new-series.ts');
    await createSeries({ root: fixture.root, slug: 'drift', budget: 60 });
    await fixture.start('series', 'drift');
    expect((await send(fixture, 'Plan the pilot', 'series', 'drift')).status).toBe(201);
    expect(JSON.parse(fixture.spawned[0]!.child.written.join('')).message.content).toBe('Plan the pilot');
    expect((await send(fixture, 'Plan the pilot', 'projects', 'neon')).status).toBe(409);
  });

  it('keeps the conversation: a reload and an ended session show it, the newest 200 entries come first and the rest on request', async () => {
    const fixture = await live('start');
    const { child } = fixture;
    for (let i = 0; i < 249; i++) child.says({ type: 'assistant', message: { id: `m-${i}`, role: 'assistant', content: [{ type: 'text', text: `line ${i}` }] }, parent_tool_use_id: null });
    await vi.waitFor(async () => expect(((await fixture.get('/api/agent/projects/demo-song')).body.session as { earlier?: number }).earlier).toBe(50));
    const panel = (await fixture.get('/api/agent/projects/demo-song')).body.session;
    expect(panel.conversation).toHaveLength(200);
    expect(panel.conversation.at(-1).text).toBe('line 248');
    expect(panel.conversation[0].text).toBe('line 49');
    const more = (await fixture.get('/api/agent/projects/demo-song?entries=400')).body.session;
    expect(more.conversation).toHaveLength(250);
    expect(more).not.toHaveProperty('earlier');
    expect((await fixture.get('/api/agent/projects/demo-song?entries=nonsense')).body.session.conversation).toHaveLength(200);

    // A session that ended still shows it, all of it on request.
    child.ends(0);
    await vi.waitFor(async () => expect((await fixture.get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.earlier).toBe(50);
    expect((await fixture.get('/api/agent/projects/demo-song?entries=1000')).body.session.conversation).toHaveLength(250);
  });
});

describe('what the conversation reveals, and what it writes', () => {
  const claimFile = (fixture: Fixture) => join(fixture.root, '.cache', 'agent-sessions', 'demo-song.json');

  it('gives the conversation only to a connection from the computer the board runs on, whatever Host it sends', async () => {
    const fixture = await live('Show me the secrets in .env');
    const folder = join(fixture.root, 'projects', 'demo-song', 'review', 'questions');
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 's012-still.json'), JSON.stringify({ key: 's012-still', title: 'Shot 12: which still?', surface: [], asked_at: '2026-12-13T14:01:00.000Z', asked_by: 'board', status: 'open' }));

    const own = await fixture.get('/api/agent/projects/demo-song');
    expect(own.body.session.conversation[0].text).toBe('Show me the secrets in .env');

    // A client on the network that sends a loopback Host header gets the panel without the conversation, and the waiting questions.
    const forged = await fixture.call('GET', '/api/agent/projects/demo-song', undefined, { remote: '10.0.0.7', headers: { host: '127.0.0.1:4848' } });
    expect(forged.status).toBe(200);
    expect(forged.body.session).toBeNull();
    expect(forged.body.questions.map((question: { key: string }) => question.key)).toEqual(['s012-still']);
    expect(JSON.stringify(forged.body)).not.toContain('secrets');
    expect((await fixture.call('GET', '/api/agent/projects/demo-song?entries=1000', undefined, { remote: '10.0.0.7' })).body.session).toBeNull();
    // No peer address at all is no loopback either.
    expect((await fixture.call('GET', '/api/agent/projects/demo-song', undefined, { remote: null })).body.session).toBeNull();
  });

  it('lists the questions the agent asked, open or answered and not dismissed, for the conversation', async () => {
    const fixture = await live();
    const folder = join(fixture.root, 'projects', 'demo-song', 'review', 'questions');
    await mkdir(folder, { recursive: true });
    const write = (key: string, title: string, asked: string, extra: Record<string, unknown>) =>
      writeFile(join(folder, `${key}.json`), JSON.stringify({ key, title, surface: [], asked_at: asked, asked_by: 'board', ...extra }));
    await write('s-open', 'Which voice?', '2026-12-13T14:03:00.000Z', { status: 'open' });
    await write('s-answered', 'Which still?', '2026-12-13T14:01:00.000Z', { status: 'answered', answer: { action: 'use' }, answered_at: '2026-12-13T14:02:00.000Z' });
    await write('s-dismissed', 'Never mind', '2026-12-13T14:02:30.000Z', { status: 'dismissed', dismissed_at: '2026-12-13T14:02:40.000Z' });
    await writeFile(join(folder, 's-broken.json'), '{ nope');
    expect((await fixture.get('/api/agent/projects/demo-song')).body.asked).toEqual([
      { key: 's-answered', title: 'Which still?', askedAt: '2026-12-13T14:01:00.000Z' },
      { key: 's-open', title: 'Which voice?', askedAt: '2026-12-13T14:03:00.000Z' },
    ]);
  });

  it('writes the claim only when it changes, so a streaming answer raises conversation announcements and no session ones', async () => {
    const fixture = await live('go');
    const { child } = fixture;
    await vi.waitFor(async () => expect((await stat(claimFile(fixture))).size).toBeGreaterThan(0));
    // Claude Code reported its session in `live()`: let that write settle, then stream.
    await vi.waitFor(async () => expect(JSON.parse(await readFile(claimFile(fixture), 'utf8')).session).toBe('s-1'));
    const before = await stat(claimFile(fixture));
    const conversationFile = join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json');
    const conversationBefore = (await stat(conversationFile)).mtimeMs;
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (const event of streamText('w-1', ['one ', 'two ', 'three'])) child.says(event);
    await vi.waitFor(async () => expect(JSON.parse(await readFile(conversationFile, 'utf8')).conversation.at(-1).text).toBe('one two three'));
    const after = await stat(claimFile(fixture));
    expect(after.mtimeMs).toBe(before.mtimeMs);
    expect(after.ino).toBe(before.ino);
    expect((await stat(conversationFile)).mtimeMs).toBeGreaterThan(conversationBefore);
  });

  it('clears the queued mark first in, first out: an echo belongs to the oldest message, whatever words it comes back in', async () => {
    const fixture = await live();
    const { child } = fixture;
    const echo = (text: string) => child.says({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, isReplay: true });
    const marks = async () => (await conversation(fixture)).map((entry) => entry.queued === true);
    // "yes" sent idle, then "yes" again during the turn: the first echo is the first message's, not the second one's.
    await send(fixture, 'yes');
    await send(fixture, 'yes');
    await send(fixture, '/video-next demo-song');
    expect(await marks()).toEqual([false, true, true]);
    echo('yes');
    await vi.waitFor(async () => expect(await marks()).toEqual([false, true, true]));
    echo('yes');
    await vi.waitFor(async () => expect(await marks()).toEqual([false, false, true]));
    // A command comes back worded differently: it still clears the oldest pending mark.
    echo('<command-name>/video-next</command-name> demo-song');
    await vi.waitFor(async () => expect(await marks()).toEqual([false, false, false]));
    // An echo with nothing pending changes nothing.
    echo('stray');
    expect(await marks()).toEqual([false, false, false]);
  });

  it('clears the mark of every message an echo takes off the waiting list, also the ones before the one it names', async () => {
    const fixture = await live();
    const { child } = fixture;
    const marks = async () => (await conversation(fixture)).map((entry) => entry.queued === true);
    await send(fixture, 'one');
    await send(fixture, 'two');
    await send(fixture, 'three');
    await send(fixture, 'four');
    expect(await marks()).toEqual([false, true, true, true]);
    // Claude Code echoes the third: the second was handed over before it, the fourth still waits.
    child.says({ type: 'user', message: { role: 'user', content: 'three' }, parent_tool_use_id: null, isReplay: true });
    await vi.waitFor(async () => expect(await marks()).toEqual([false, false, false, true]));
  });

  it('cuts an agent text of more than 20,000 characters at 20,000 and marks the cut', async () => {
    const fixture = await live('go');
    fixture.child.says({ type: 'assistant', message: { id: 'long', role: 'assistant', content: [{ type: 'text', text: 'a'.repeat(AGENT_MESSAGE_MAX + 1) }] }, parent_tool_use_id: null });
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'assistant' }));
    expect(((await conversation(fixture)).at(-1) as { text: string }).text).toBe('a'.repeat(AGENT_MESSAGE_MAX) + '…');
    // The same goes for text that arrives piece by piece.
    const [start, block] = streamText('long-2', []);
    fixture.child.says(start);
    fixture.child.says(block);
    for (const piece of ['b'.repeat(AGENT_MESSAGE_MAX), 'c', 'c']) {
      fixture.child.says({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } }, parent_tool_use_id: null, api_message_id: 'long-2' });
    }
    await vi.waitFor(async () => expect(((await conversation(fixture)).at(-1) as { text: string }).text.startsWith('b')).toBe(true));
    const streamed = ((await conversation(fixture)).at(-1) as { text: string }).text;
    expect(streamed.startsWith('b'.repeat(AGENT_MESSAGE_MAX))).toBe(true);
    expect(streamed.length).toBeLessThanOrEqual(AGENT_MESSAGE_MAX + 1);
  });

  it('keeps the newest entry when the cap already dropped the text block that stops', async () => {
    const fixture = await live('go');
    const { child } = fixture;
    const [start, block] = streamText('big', []);
    child.says(start);
    child.says(block);
    for (let i = 0; i < 1000; i++) child.says({ type: 'assistant', message: { id: `t-${i}`, role: 'assistant', content: [{ type: 'tool_use', id: `tool-${i}`, name: 'Bash', input: { command: `echo ${i}` } }] }, parent_tool_use_id: null });
    child.says({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 }, parent_tool_use_id: null, api_message_id: 'big' });
    child.says(result(0.1));
    await vi.waitFor(async () => expect((await conversation(fixture)).at(-1)).toMatchObject({ kind: 'cost' }));
    const kept = (await fixture.get('/api/agent/projects/demo-song?entries=1000')).body.session.conversation;
    expect(kept).toHaveLength(1000);
    expect(kept.at(-2)).toMatchObject({ kind: 'tool', text: 'echo 999' });
  });

  it('refuses with its own reason when Claude Code cannot be written to, and keeps the conversation', async () => {
    const fixture = await live('go');
    const { child } = fixture;
    child.stdin.write = () => {
      throw new Error('write EPIPE');
    };
    const before = await conversation(fixture);
    const refused = await send(fixture, 'hello?');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'The message could not be sent to Claude Code: write EPIPE', reason: 'not-sent', names: [] });
    expect(await conversation(fixture)).toEqual(before);
  });

  it('says that a message is sent from the computer the board runs on, not that a session starts there', async () => {
    const fixture = await live();
    const remote = await fixture.call('POST', '/api/agent/projects/demo-song/messages', { message: 'hi' }, { remote: '10.0.0.7' });
    expect(remote.body).toEqual({ error: 'agent messages are sent from the computer the board runs on only' });
    const start = await fixture.call('POST', '/api/agent/projects/demo-song/sessions', {}, { remote: '10.0.0.7' });
    expect(start.body).toEqual({ error: 'agent sessions start from the computer the board runs on only' });
  });
});
