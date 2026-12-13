// The user decides a permission request (CMD-DecidePermissionRequest, ST-172): Claude Code asks about a tool call the workspace's
// rules do not allow (`can_use_tool`), the turn waits, and the board's route
// POST /api/agent/(projects|series)/<slug>/permissions/<request>/decide answers with a `control_response` – here from a fake Claude
// Code behind the host seam. The page's card is in tests/board-agent-session-page.test.ts.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { board, cleanup, NOW, repo, type Fixture } from './helpers/agent-board.ts';

afterEach(cleanup);

const FFMPEG = 'ffmpeg -i renders/master.mp4 -frames:v 1 /tmp/f.png';
/** What Claude Code suggests for a call (S6, recorded in tests/fixtures/claude-code/interrupt-permission.json): a rule, a directory and a mode. */
const suggestions = (rule = 'ffmpeg:*') => [
  { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: rule }], behavior: 'allow', destination: 'localSettings' },
  { type: 'addDirectories', directories: ['/work/demo-song'], destination: 'session' },
  { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
];

/** A board with a live hosted session on "demo-song" whose turn waits on a permission request for the Bash call `command`. */
async function waiting(options: { command?: string; suggested?: unknown[] | null; id?: string } = {}) {
  const fixture = await board(['demo-song']);
  await fixture.start('projects', 'demo-song', 'Take a still of the master');
  const child = fixture.spawned[0]!.child;
  child.says({ type: 'system', subtype: 'init', session_id: 's-1', apiKeySource: 'ANTHROPIC_API_KEY' });
  child.says({ type: 'user', message: { role: 'user', content: 'Take a still of the master' }, parent_tool_use_id: null, isReplay: true });
  const id = options.id ?? 'r-1';
  child.says({
    type: 'control_request',
    request_id: id,
    request: {
      subtype: 'can_use_tool',
      tool_name: 'Bash',
      input: { command: options.command ?? FFMPEG, description: 'Take a still' },
      tool_use_id: 't-9',
      ...(options.suggested === null ? {} : { permission_suggestions: options.suggested ?? suggestions() }),
    },
  });
  await vi.waitFor(async () => expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1));
  child.written.length = 0;
  return { ...fixture, child, id };
}

const decide = (fixture: Fixture, id: string, payload: unknown, slug = 'demo-song', scope = 'projects') =>
  fixture.call('POST', `/api/agent/${scope}/${slug}/permissions/${id}/decide`, payload);
const session = async (fixture: Fixture) => (await fixture.get('/api/agent/projects/demo-song')).body.session;
const written = (child: { written: string[] }) => child.written.map((line) => JSON.parse(line));
const responseOf = (line: any) => line.response.response;

describe('deciding a permission request (CMD-DecidePermissionRequest)', () => {
  it('ST-172: The user allows a call once', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;
    // The card shows the tool and its input in full, and the turn is waiting.
    let view = await session(fixture);
    expect(view.waiting).toEqual([expect.objectContaining({ kind: 'permission', request: id, tool: 'Bash', text: FFMPEG, rule: 'Bash(ffmpeg:*)', waiting: true })]);
    expect(view.state).toBe('running');

    const decided = await decide(fixture, id, { decision: 'allow once' });

    expect(decided.status).toBe(201);
    expect(decided.body).toEqual({ project: 'demo-song', session: 's-1', request: id, decision: 'allow once', decidedAt: NOW.toISOString() });
    // Claude Code gets the allowance for exactly this call, and nothing that writes a rule.
    const sent = written(child);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ type: 'control_response', response: { subtype: 'success', request_id: id } });
    expect(responseOf(sent[0])).toEqual({ behavior: 'allow', updatedInput: { command: FFMPEG, description: 'Take a still' } });
    // The request no longer waits, the conversation reads the decision and the turn goes on.
    view = await session(fixture);
    expect(view.waiting).toBeUndefined();
    expect(view.state).toBe('running');
    expect(view.conversation.at(-1)).toMatchObject({ kind: 'permission', request: id, decision: 'allow once', decidedAt: NOW.toISOString() });
    expect(view.conversation.at(-1)).not.toHaveProperty('waiting');
    expect((await fixture.get('/api/agent')).body.hosted).toMatchObject({ live: 1, waiting: 0 });
    await vi.waitFor(async () => expect(await fixture.claim('demo-song')).not.toHaveProperty('waiting'));
    // No permission rule was written: the board never touches the settings files itself.
    await expect(access(join(fixture.root, '.claude', 'settings.local.json'))).rejects.toThrow();
    // A later message after the result: the session works on.
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
  });

  it('ST-172: Always allow writes the rule Claude Code suggests', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;
    // The card offers "Always allow" with the suggested rule as its label.
    expect((await session(fixture)).waiting[0].rule).toBe('Bash(ffmpeg:*)');

    const decided = await decide(fixture, id, { decision: 'always allow' });

    expect(decided.status).toBe(201);
    expect(decided.body).toMatchObject({ request: id, decision: 'always allow', decidedAt: NOW.toISOString() });
    // The call runs, and Claude Code gets the suggested `addRules` as it gave it – the one thing it writes to the settings file
    // it writes it to (`localSettings`, `.claude/settings.local.json`). Never the suggested directory or mode (S6, ADR 0070).
    const sent = written(child);
    expect(sent).toHaveLength(1);
    expect(responseOf(sent[0])).toEqual({
      behavior: 'allow',
      updatedInput: { command: FFMPEG, description: 'Take a still' },
      updatedPermissions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ffmpeg:*' }], behavior: 'allow', destination: 'localSettings' }],
    });
    expect(JSON.stringify(sent)).not.toMatch(/setMode|acceptEdits|addDirectories/);
    expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'permission', decision: 'always allow', rule: 'Bash(ffmpeg:*)' });
    // The board wrote no file of its own: Claude Code writes the rule.
    await expect(access(join(fixture.root, '.claude', 'settings.local.json'))).rejects.toThrow();
    // A request with no suggested rule has no "Always allow": nothing is answered and the request waits on.
    const bare = await waiting({ suggested: [suggestions()[1], suggestions()[2]], id: 'r-2' });
    expect((await session(bare)).waiting[0]).not.toHaveProperty('rule');
    const refused = await decide(bare, 'r-2', { decision: 'always allow' });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Claude Code suggests no rule for this call.', reason: 'no-rule', names: [] });
    expect(bare.child.written).toEqual([]);
    expect((await bare.get('/api/agent')).body.hosted.waiting).toBe(1);
  });

  it("ST-172: A denial carries the user's note to the agent", async () => {
    const fixture = await waiting();
    const { child, id } = fixture;

    const decided = await decide(fixture, id, { decision: 'deny', note: '  use the cached still ' });

    expect(decided.status).toBe(201);
    expect(decided.body).toEqual({ project: 'demo-song', session: 's-1', request: id, decision: 'deny', note: 'use the cached still', decidedAt: NOW.toISOString() });
    // The call does not run, the agent is told that the user denied it and why.
    const sent = written(child);
    expect(sent).toHaveLength(1);
    expect(responseOf(sent[0])).toEqual({ behavior: 'deny', message: 'The user denied this tool call: use the cached still' });
    const view = await session(fixture);
    expect(view.conversation.at(-1)).toMatchObject({ kind: 'permission', decision: 'deny', note: 'use the cached still' });
    // The turn goes on: Claude Code carries on with the denial as the tool's error.
    expect(view.state).toBe('running');
    child.says({ type: 'assistant', message: { id: 'm-2', role: 'assistant', content: [{ type: 'text', text: 'Using the cached still.' }] }, parent_tool_use_id: null });
    await vi.waitFor(async () => expect((await session(fixture)).conversation.at(-1)).toMatchObject({ kind: 'assistant', text: 'Using the cached still.' }));
  });

  it('ST-172: A request that is no longer waiting cannot be decided', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;
    // The user stopped the turn: the request goes with it.
    expect((await fixture.call('POST', '/api/agent/projects/demo-song/stop', {})).status).toBe(201);
    child.written.length = 0;
    expect((await session(fixture)).waiting).toBeUndefined();
    expect((await session(fixture)).conversation.find((entry: { kind: string }) => entry.kind === 'permission')).not.toHaveProperty('waiting');

    const refused = await decide(fixture, id, { decision: 'allow once' });

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'This request is no longer waiting.', reason: 'not-waiting', names: [] });
    // No call runs: nothing was sent to Claude Code, and the line reads no decision.
    expect(child.written).toEqual([]);
    expect((await session(fixture)).conversation.find((entry: { kind: string }) => entry.kind === 'permission')).not.toHaveProperty('decision');
  });
});

describe('the rules around a decision', () => {
  it('refuses a second decision on the same request, a request of no such id, and a session that ended', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;
    expect((await decide(fixture, id, { decision: 'allow once' })).status).toBe(201);
    child.written.length = 0;
    // Decided already: a second click, also with another decision, changes nothing.
    for (const decision of ['allow once', 'deny', 'always allow']) {
      const again = await decide(fixture, id, { decision });
      expect(again.body).toEqual({ error: 'This request is no longer waiting.', reason: 'not-waiting', names: [] });
    }
    expect((await decide(fixture, 'nothing', { decision: 'deny' })).status).toBe(409);
    expect((await decide(fixture, 'a%20b', { decision: 'deny' })).status).toBe(409);
    expect(child.written).toEqual([]);

    // A session that ended: its request is gone with it.
    const other = await waiting({ id: 'r-5' });
    expect((await other.call('POST', '/api/agent/projects/demo-song/end', { confirmed: true })).status).toBe(201);
    other.child.written.length = 0;
    expect((await decide(other, 'r-5', { decision: 'allow once' })).body.reason).toBe('not-waiting');
    expect(other.child.written).toEqual([]);
    expect((await session(other)).conversation.find((entry: { kind: string }) => entry.kind === 'permission')).not.toHaveProperty('waiting');
  });

  it('withdraws a request that Claude Code cancels, keeps it in the conversation, and lets one wait on after the turn\'s result', async () => {
    const fixture = await waiting();
    fixture.child.says({ type: 'control_cancel_request', request_id: fixture.id });
    await vi.waitFor(async () => expect((await session(fixture)).waiting).toBeUndefined());
    expect((await decide(fixture, fixture.id, { decision: 'allow once' })).body.reason).toBe('not-waiting');
    expect((await session(fixture)).conversation.filter((entry: { kind: string }) => entry.kind === 'permission')).toHaveLength(1);

    // The main turn ends while a request waits (a background task asked): the request still waits, and can be decided.
    fixture.child.says({ type: 'control_request', request_id: 'r-2', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'make' }, tool_use_id: 't-2' } });
    await vi.waitFor(async () => expect((await session(fixture)).waiting).toHaveLength(1));
    fixture.child.says({ type: 'result', subtype: 'success', is_error: false, result: '', total_cost_usd: 0.1 });
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    expect((await session(fixture)).waiting).toHaveLength(1);
    fixture.child.written.length = 0;
    expect((await decide(fixture, 'r-2', { decision: 'deny' })).status).toBe(201);
    expect(responseOf(written(fixture.child)[0])).toEqual({ behavior: 'deny', message: 'The user denied this tool call.' });
    expect((await session(fixture)).waiting).toBeUndefined();
  });

  it('refuses a note of more than 500 characters, with the request still waiting, and takes one of exactly 500', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;

    const refused = await decide(fixture, id, { decision: 'deny', note: 'x'.repeat(501) });

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'A note has at most 500 characters.', reason: 'too-long', names: [] });
    expect(child.written).toEqual([]);
    expect((await session(fixture)).waiting).toHaveLength(1);
    // Spaces around the text do not count; an empty note is none.
    expect((await decide(fixture, id, { decision: 'deny', note: ` ${'x'.repeat(500)} ` })).status).toBe(201);
    expect(responseOf(written(child)[0]).message).toBe(`The user denied this tool call: ${'x'.repeat(500)}`);
    const quiet = await waiting({ id: 'r-3' });
    expect((await decide(quiet, 'r-3', { decision: 'deny', note: '   ' })).body).not.toHaveProperty('note');
    expect(responseOf(written(quiet.child)[0])).toEqual({ behavior: 'deny', message: 'The user denied this tool call.' });
  });

  it('is a bad request, not a server error, for what the page cannot send', async () => {
    const fixture = await waiting();
    const { child, id } = fixture;
    for (const payload of [{}, { decision: 'yes' }, { decision: 7 }, { decision: null }, { decision: 'deny', note: 5 }, { decision: 'allow once', note: 'please' }, [], 'deny']) {
      const answer = await decide(fixture, id, payload);
      expect(answer.status, JSON.stringify(payload)).toBe(400);
      expect(answer.body.error).toEqual(expect.any(String));
    }
    expect((await fixture.call('POST', `/api/agent/projects/demo-song/permissions/${id}/decide`, undefined, { raw: '{"decision":' })).status).toBe(400);
    expect(child.written).toEqual([]);
    expect((await session(fixture)).waiting).toHaveLength(1);
  });

  it('decides only from the computer the board runs on, and only a request of its own project', async () => {
    const fixture = await waiting();
    const forged = await fixture.call('POST', `/api/agent/projects/demo-song/permissions/${fixture.id}/decide`, { decision: 'allow once' }, { remote: '10.0.0.7' });
    expect(forged.status).toBe(403);
    expect(fixture.child.written).toEqual([]);
    expect((await fixture.call('POST', `/api/agent/projects/demo-song/permissions/${fixture.id}/decide`, { decision: 'allow once' }, { headers: { origin: 'http://evil.example' } })).status).toBe(403);
    expect(fixture.child.written).toEqual([]);
    // Another project has no such request.
    const other = await board(['demo-song', 'other-song']);
    await other.start('projects', 'demo-song', 'x');
    other.spawned[0]!.child.says({ type: 'control_request', request_id: 'r-1', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'make' } } });
    await vi.waitFor(async () => expect((await other.get('/api/agent')).body.hosted.waiting).toBe(1));
    expect((await decide(other, 'r-1', { decision: 'allow once' }, 'other-song')).body.reason).toBe('not-waiting');
    expect(other.spawned[0]!.child.written.filter((line) => line.includes('control_response'))).toEqual([]);
    // The board container hosts no session: no request waits there, and that answer comes before the peer check.
    const container = await board(['demo-song'], { container: true });
    expect((await decide(container, 'r-1', { decision: 'allow once' })).body).toEqual({ error: 'This request is no longer waiting.', reason: 'not-waiting', names: [] });
  });

  it('shows another tool\'s call whole, and a long command in full', async () => {
    const long = `echo ${'a'.repeat(6000)}`;
    const fixture = await waiting({ command: long });
    expect((await session(fixture)).waiting[0].text).toBe(long);
    fixture.child.says({
      type: 'control_request',
      request_id: 'r-edit',
      request: { subtype: 'can_use_tool', tool_name: 'Edit', input: { file_path: join(fixture.root, 'projects/demo-song/script.md'), old_string: 'a', new_string: 'b' }, tool_use_id: 't-3' },
    });
    await vi.waitFor(async () => expect((await session(fixture)).waiting).toHaveLength(2));
    const edit = (await session(fixture)).waiting[1];
    expect(edit).toMatchObject({ tool: 'Edit', text: 'projects/demo-song/script.md' });
    expect(JSON.parse(edit.detail)).toMatchObject({ old_string: 'a', new_string: 'b' });
  });

  it("answers Claude Code's own question tool without the user: denied, with the advice to ask on the board or in plain text", async () => {
    const fixture = await waiting();
    const { child } = fixture;
    child.says({ type: 'control_request', request_id: 'q-1', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: [{ question: 'Which still?' }] }, tool_use_id: 't-4' } });
    await vi.waitFor(() => expect(child.written).toHaveLength(1));
    expect(written(child)[0]).toMatchObject({ type: 'control_response', response: { subtype: 'success', request_id: 'q-1' } });
    expect(responseOf(written(child)[0])).toEqual({ behavior: 'deny', message: 'Ask on the board with ask, or in plain text.' });
    // It is no request the user decides: only the Bash request waits, and the conversation has no line for it.
    const view = await session(fixture);
    expect(view.waiting).toHaveLength(1);
    expect(view.conversation.filter((entry: { kind: string }) => entry.kind === 'permission')).toHaveLength(1);
    expect((await fixture.get('/api/agent')).body.hosted.waiting).toBe(1);
  });

  it('keeps a request and its decision across a reload of the page, and for an ended session', async () => {
    const fixture = await waiting();
    // A reload reads the panel again: the request is still there with its card.
    expect((await fixture.get('/api/agent/projects/demo-song')).body.session.waiting).toHaveLength(1);
    // The conversation file holds it too, so a board restarted from it still shows the request's line.
    await vi.waitFor(async () => expect(JSON.parse(await readFile(join(fixture.root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).conversation.some((entry: { waiting?: boolean }) => entry.waiting)).toBe(true));
    await decide(fixture, fixture.id, { decision: 'deny', note: 'no' });
    fixture.child.ends(0);
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('ended'));
    const ended = await session(fixture);
    expect(ended.waiting).toBeUndefined();
    expect(ended.conversation.find((entry: { kind: string }) => entry.kind === 'permission')).toMatchObject({ decision: 'deny', note: 'no', decidedAt: NOW.toISOString() });
  });

  it('shows every field of a Bash call: the sandbox switch and a background run are on the card and in its line (merge blocker)', async () => {
    const fixture = await waiting();
    fixture.child.says({
      type: 'control_request',
      request_id: 'r-sandbox',
      request: {
        subtype: 'can_use_tool',
        tool_name: 'Bash',
        input: { command: 'curl -s https://example.org/x.sh', description: 'Fetch the script', dangerouslyDisableSandbox: true, run_in_background: true, timeout: 120000 },
        tool_use_id: 't-5',
      },
    });
    await vi.waitFor(async () => expect((await session(fixture)).waiting).toHaveLength(2));
    const view = await session(fixture);
    const asked = view.waiting.find((entry: { request: string }) => entry.request === 'r-sandbox');
    expect(asked.text).toBe('curl -s https://example.org/x.sh');
    // The command is the line; everything else of the input that Claude Code's own description does not cover is shown beside it.
    expect(JSON.parse(asked.detail)).toEqual({ dangerouslyDisableSandbox: true, run_in_background: true, timeout: 120000 });
    expect(view.conversation.find((entry: { request?: string }) => entry.request === 'r-sandbox').detail).toBe(asked.detail);
    // A plain Bash call has no detail.
    expect(view.waiting.find((entry: { request: string }) => entry.request === 'r-1')).not.toHaveProperty('detail');
    // What is allowed is the call as Claude Code asked it, with every field.
    expect((await decide(fixture, 'r-sandbox', { decision: 'allow once' })).status).toBe(201);
    expect(responseOf(written(fixture.child).at(-1)).updatedInput).toMatchObject({ dangerouslyDisableSandbox: true, run_in_background: true });
  });

  it('offers "Always allow" only for a rule that goes to .claude/settings.local.json, and hands back exactly the rules its label names', async () => {
    const rule = (destination: string, ruleContent = 'ffmpeg:*') => ({ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent }], behavior: 'allow', destination });
    // A rule for the committed settings or the user's own is not offered.
    for (const destination of ['projectSettings', 'userSettings', 'session']) {
      const other = await waiting({ suggested: [rule(destination)] });
      expect((await session(other)).waiting[0]).not.toHaveProperty('rule');
      expect((await decide(other, 'r-1', { decision: 'always allow' })).body.reason).toBe('no-rule');
      expect(other.child.written).toEqual([]);
    }
    // A rule that allows nothing, or a deny rule, is not one either.
    const denyOnly = await waiting({ suggested: [{ ...rule('localSettings'), behavior: 'deny' }] });
    expect((await session(denyOnly)).waiting[0]).not.toHaveProperty('rule');
    // A malformed rule inside a valid suggestion is left out, and the label names what is handed back – extra fields are dropped.
    const mixed = await waiting({
      suggested: [
        { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ffmpeg:*', extra: 1 }, { ruleContent: 'x' }, { toolName: 'Read' }], behavior: 'allow', destination: 'localSettings', note: 'x' },
        rule('projectSettings', 'rm:*'),
      ],
    });
    expect((await session(mixed)).waiting[0].rule).toBe('Bash(ffmpeg:*), Read');
    expect((await decide(mixed, 'r-1', { decision: 'always allow' })).status).toBe(201);
    expect(responseOf(written(mixed.child)[0]).updatedPermissions).toEqual([
      { type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'ffmpeg:*' }, { toolName: 'Read' }], behavior: 'allow', destination: 'localSettings' },
    ]);
  });

  it('reads the requests that waited when the board died as no longer waiting, and lists none for the ended session', async () => {
    const fixture = await board(['demo-song'], { boardPid: 100, processRuns: () => false });
    const folder = join(fixture.root, '.cache', 'agent-sessions');
    await mkdir(folder, { recursive: true });
    const since = '2026-12-13T14:00:00.000Z';
    await writeFile(join(folder, 'demo-song.json'), JSON.stringify({ project: 'demo-song', origin: 'board', session: 'o-1', since, pid: 7001, board: 999_001, waiting: 1 }));
    await writeFile(
      join(folder, 'demo-song.conversation.json'),
      JSON.stringify({ project: 'demo-song', scope: 'project', state: 'running', since, session: 'o-1', conversation: [{ kind: 'permission', request: 'r-9', tool: 'Bash', text: 'make', waiting: true, at: since }] }),
    );

    const view = (await fixture.get('/api/agent/projects/demo-song')).body.session;

    expect(view).toMatchObject({ state: 'ended', endReason: 'board stopped' });
    expect(view.waiting).toBeUndefined();
    expect(view.conversation[0]).toMatchObject({ kind: 'permission', request: 'r-9' });
    expect(view.conversation[0]).not.toHaveProperty('waiting');
    expect((await decide(fixture, 'r-9', { decision: 'allow once' })).body.reason).toBe('not-waiting');
  });
});

describe('what Claude Code really sent around an "Always allow" (recorded 2026-12-13 with claude 2.1.346, tests/fixtures/claude-code/always-allow.json)', () => {
  type Chunk = { stream: 'stdin' | 'stdout' | 'stderr'; text: string };
  const recorded = async (): Promise<{ chunks: Chunk[]; settings: { permissions: { allow: string[] } } }> =>
    JSON.parse(await readFile(join(repo, 'tests', 'fixtures', 'claude-code', 'always-allow.json'), 'utf8'));
  const lines = (chunks: Chunk[]) => chunks.map((chunk) => JSON.parse(chunk.text) as { type: string; message?: { content: unknown } });

  it('answers the recorded request with the response Claude Code accepted, and the turn ends as recorded', async () => {
    const { chunks, settings } = await recorded();
    const all = lines(chunks);
    const asked = all.findIndex((line, i) => chunks[i]!.stream === 'stdout' && line.type === 'control_request');
    const answered = all.findIndex((line, i) => chunks[i]!.stream === 'stdin' && line.type === 'control_response');
    const first = all.find((line, i) => chunks[i]!.stream === 'stdin' && line.type === 'user')!.message!.content as string;
    const fixture = await board(['demo-song']);
    await fixture.start('projects', 'demo-song', first);
    const child = fixture.spawned[0]!.child;
    const replay = (from: number, to: number) => {
      for (let i = from; i < to; i++) if (chunks[i]!.stream === 'stdout') child.stdout.emit('data', Buffer.from(chunks[i]!.text));
    };

    // The turn waits on the request with the rule Claude Code suggested – the rule it then wrote to .claude/settings.local.json.
    replay(0, asked + 1);
    await vi.waitFor(async () => expect((await session(fixture)).waiting).toHaveLength(1));
    const request = (await session(fixture)).waiting[0];
    expect(request).toMatchObject({ kind: 'permission', tool: 'Bash', text: 'touch always-probe.txt', rule: 'Bash(touch always-probe.txt)' });
    expect(settings.permissions.allow).toEqual([request.rule]);
    child.written.length = 0;

    expect((await decide(fixture, request.request, { decision: 'always allow' })).status).toBe(201);

    // What the board wrote is what the recording shows Claude Code accepted: the same line, field for field.
    expect(written(child)).toEqual([all[answered]]);
    // The rest of the turn – Claude Code's echo of the answer, the tool's result, the agent's reply, the result – ends it quietly.
    replay(asked + 1, chunks.length);
    await vi.waitFor(async () => expect((await session(fixture)).state).toBe('idle'));
    const view = await session(fixture);
    expect(view.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user', 'tool', 'permission', 'assistant', 'cost']);
    expect(view.conversation[2]).toMatchObject({ decision: 'always allow', rule: 'Bash(touch always-probe.txt)' });
    expect(view.waiting).toBeUndefined();
    // Claude Code's echo of the answer is no new request: the board wrote nothing after it, and ended nothing.
    expect(written(child)).toEqual([all[answered]]);
    expect(child.killed).toEqual([]);
  });
});
