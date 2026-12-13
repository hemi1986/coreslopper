// Starting an agent session on the board (CMD-StartAgentSession, ST-168): the board's route
// POST /api/agent/(projects|series)/<slug>/sessions starts the installed Claude Code – here a fake one behind the host
// seam (`options.agent.spawn`) – and holds the project's session claim, or refuses with nothing started
// (EVT-AgentSessionRefused). The page's own part is in tests/board-agent-session-page.test.ts.
import { EventEmitter } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createProject } from '../packages/cli/src/new-project.ts';
import { createSeries } from '../packages/cli/src/new-series.ts';
import { CLAUDE_HOST_ARGS, TRUST_HINT, findClaude, hostEnv, procStartTime, type HostChild } from '../packages/cli/src/agent-host.ts';
import { boardHandler } from '../packages/cli/src/release-board.ts';

const repo = process.cwd();
const temporary: string[] = [];
const handlers: { close(): unknown }[] = [];
afterEach(async () => {
  await Promise.all(handlers.splice(0).map((handler) => handler.close()));
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const NOW = new Date('2026-12-13T14:02:00.000Z');

/** A Claude Code that runs: what the board wrote to its stdin, and a way to make it speak and exit. */
class FakeClaude extends EventEmitter implements HostChild {
  written: string[] = [];
  killed: string[] = [];
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  stdinEvents = new EventEmitter();
  stdin = { write: (chunk: string) => this.written.push(chunk), end: () => undefined, on: (event: 'error', listener: (error: Error) => void) => this.stdinEvents.on(event, listener) };
  constructor(public pid: number | undefined = 4242) {
    super();
  }
  /** Claude Code ends: its process exits and its streams close. */
  ends(code: number | null = 0, signal: NodeJS.Signals | null = null) {
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
  kill(signal: NodeJS.Signals = 'SIGTERM') {
    this.killed.push(signal);
    queueMicrotask(() => this.ends(null, signal));
    return true;
  }
  says(event: unknown) {
    this.stdout.emit('data', Buffer.from(JSON.stringify(event) + '\n'));
  }
  complains(text: string) {
    this.stderr.emit('data', Buffer.from(text));
  }
}

/** What a request may differ in: the peer's address (`null`: none), headers, and a body sent as it is. */
interface CallExtra {
  remote?: string | null;
  headers?: Record<string, string>;
  raw?: string;
}

interface Fixture {
  root: string;
  spawned: { bin: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; child: FakeClaude }[];
  handler: ReturnType<typeof boardHandler>;
  /** The board with Claude Code installed, unless `found` is false. */
  start(scope: 'projects' | 'series', slug: string, message?: unknown): Promise<{ status: number; body: any }>;
  get(url: string, extra?: CallExtra): Promise<{ status: number; body: any }>;
  /** Any request, with its own peer address, headers or raw body. */
  call(method: string, url: string, payload?: unknown, extra?: CallExtra): Promise<{ status: number; body: any }>;
  claim(slug: string): Promise<any>;
}

/** A workspace with the given projects, each at its first stage, and a board over it. */
async function board(
  slugs: string[],
  options: { found?: boolean; defaults?: string; container?: boolean; env?: NodeJS.ProcessEnv; boardPid?: number; processRuns?: (pid: number) => boolean; processStart?: (pid: number) => string | undefined } = {},
): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-agent-'));
  temporary.push(root);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(root, folder), { recursive: true });
  for (const slug of slugs) await createProject({ root, slug, budget: 25 });
  // Written after the projects: creating one reads the defaults, and a defaults file the board cannot read is a case here.
  if (options.defaults !== undefined) await writeFile(join(root, 'config', 'defaults.yaml'), options.defaults);
  const spawned: Fixture['spawned'] = [];
  const handler = boardHandler({
    root,
    now: () => NOW,
    refresh: async () => undefined,
    agent: {
      env: { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ANTHROPIC_API_KEY: 'sk-test', ...options.env },
      claudeBin: () => (options.found === false ? undefined : '/usr/local/bin/claude'),
      container: options.container ?? false,
      ...(options.boardPid === undefined ? {} : { boardPid: options.boardPid }),
      ...(options.processRuns === undefined ? {} : { processRuns: options.processRuns }),
      ...(options.processStart === undefined ? {} : { processStart: options.processStart }),
      spawn: (bin, args, spawnOptions) => {
        const child = new FakeClaude(4200 + spawned.length);
        spawned.push({ bin, args, cwd: spawnOptions.cwd, env: spawnOptions.env, child });
        return child;
      },
    },
  });
  handlers.push(handler);
  const call = (method: string, url: string, payload?: unknown, extra: CallExtra = {}) => {
    const text = extra.raw ?? (payload === undefined ? undefined : JSON.stringify(payload));
    const req = Object.assign(Readable.from(text === undefined ? [] : [Buffer.from(text)]), {
      method,
      url,
      headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', 'content-type': 'application/json', ...extra.headers },
      // The address of the connection: the board's own page comes from the loopback.
      socket: extra.remote === null ? {} : { remoteAddress: extra.remote ?? '127.0.0.1' },
    });
    return new Promise<{ status: number; body: any }>((done) => {
      const chunks: Buffer[] = [];
      const res = {
        statusCode: 200,
        setHeader() {},
        writeHead(status: number) { this.statusCode = status; return this; },
        write(chunk: Buffer | string) { chunks.push(Buffer.from(chunk)); return true; },
        end(chunk?: Buffer | string) {
          if (chunk) chunks.push(Buffer.from(chunk));
          done({ status: this.statusCode, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        },
      };
      void handler(req as never, res as never);
    });
  };
  return {
    root,
    spawned,
    handler,
    start: (scope, slug, message) => call('POST', `/api/agent/${scope}/${slug}/sessions`, message === undefined ? {} : { message }),
    get: (url, extra) => call('GET', url, undefined, extra),
    call,
    claim: async (slug) => {
      const file = join(root, '.cache', 'agent-sessions', `${slug}.json`);
      return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : undefined;
    },
  };
}

/** A terminal session's claim, as the session hook writes it (ST-173). */
async function terminalClaim(root: string, slug: string, lastActivity: string): Promise<void> {
  await mkdir(join(root, '.cache', 'agent-sessions'), { recursive: true });
  await writeFile(
    join(root, '.cache', 'agent-sessions', `${slug}.json`),
    JSON.stringify({ project: slug, origin: 'terminal', session: 'terminal-1', since: lastActivity, lastActivity }),
  );
}

describe('starting an agent session (CMD-StartAgentSession)', () => {
  it('ST-168: The user starts the next step in the board', async () => {
    const { root, spawned, start, get, claim } = await board(['demo-song']);
    const overview = await get('/api/production');
    const next = overview.body.projects[0].next;
    expect(next).toMatchObject({ command: '/new-video demo-song', session: { startable: true, claim: null } });

    const started = await start('projects', 'demo-song', next.command);

    expect(started.status).toBe(201);
    expect(started.body).toEqual({ project: 'demo-song', scope: 'project', origin: 'board', since: NOW.toISOString(), firstMessage: '/new-video demo-song', state: 'running' });
    // The installed Claude Code runs in the workspace root, on the protocol of ADR 0070, and gets the first message on stdin.
    expect(spawned).toHaveLength(1);
    expect(spawned[0]).toMatchObject({ bin: '/usr/local/bin/claude', args: CLAUDE_HOST_ARGS, cwd: root });
    expect(JSON.parse(spawned[0]!.child.written.join(''))).toEqual({ type: 'user', message: { role: 'user', content: '/new-video demo-song' }, parent_tool_use_id: null });
    // The project holds the claim with the origin "board"; Claude Code reports its session id with its first event.
    expect(await claim('demo-song')).toEqual({ project: 'demo-song', origin: 'board', session: null, since: NOW.toISOString(), pid: 4200, board: process.pid });
    spawned[0]!.child.says({ type: 'system', subtype: 'init', session_id: 'f3a1c9d2-7b40-4e8a-9c11-2d5e6f708192' });
    await vi.waitFor(async () => expect((await claim('demo-song')).session).toBe('f3a1c9d2-7b40-4e8a-9c11-2d5e6f708192'));
    // The next action reads the claim instead of the start, and the chip counts the session.
    const running = await get('/api/production/projects/demo-song');
    expect(running.body.next.session).toEqual({ startable: false, claim: { origin: 'board', since: NOW.toISOString() } });
    const summary = await get('/api/agent');
    expect(summary.body.hosted).toEqual({ available: true, live: 1, sessions: [{ scope: 'project', slug: 'demo-song', since: NOW.toISOString() }] });
    // The agent panel opens with the first message and the session's state.
    const panel = await get('/api/agent/projects/demo-song');
    expect(panel.body.offer.startable).toBe(false);
    expect(panel.body.session).toMatchObject({
      state: 'running',
      session: 'f3a1c9d2-7b40-4e8a-9c11-2d5e6f708192',
      firstMessage: '/new-video demo-song',
      conversation: [{ kind: 'user', text: '/new-video demo-song' }],
    });
  });

  it('ST-168: A project a terminal session works on is not started twice', async () => {
    const { root, spawned, start, get, claim } = await board(['demo-song']);
    await terminalClaim(root, 'demo-song', new Date(NOW.getTime() - 3 * 60_000).toISOString());
    const before = await claim('demo-song');

    const refused = await start('projects', 'demo-song', '/new-video demo-song');

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({
      error: 'A session is active in the terminal (last active 3 min ago). Finish it there, or wait until it has been quiet for 10 minutes.',
      reason: 'terminal-claim',
      names: ['3'],
    });
    expect(await claim('demo-song')).toEqual(before);
    expect(spawned).toHaveLength(0);
    // The next action shows the claim instead of the start.
    expect((await get('/api/production/projects/demo-song')).body.next.session).toMatchObject({ startable: false, claim: { origin: 'terminal' } });
  });

  it('ST-168: A fourth hosted session is refused', async () => {
    const { spawned, start, claim, get } = await board(['demo-song', 'demo-meme', 'demo-episode', 'demo-short']);
    for (const slug of ['demo-song', 'demo-meme', 'demo-episode']) expect((await start('projects', slug, '/video-next ' + slug)).status).toBe(201);

    const refused = await start('projects', 'demo-short', '/video-next demo-short');

    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Three sessions are already running. End one first.', reason: 'limit', names: [] });
    expect(await claim('demo-short')).toBeUndefined();
    expect(spawned).toHaveLength(3);
    expect((await get('/api/agent')).body.hosted.live).toBe(3);
  });

  it('ST-168: With hosted sessions off the board offers only the command', async () => {
    const { spawned, start, get, claim } = await board(['demo-song'], { defaults: (await readFile(join(repo, 'config', 'defaults.yaml'), 'utf8')).replace('agent: true', 'agent: false') });

    const overview = await get('/api/production');
    expect(overview.body.projects[0].next).toMatchObject({ command: '/new-video demo-song', session: { startable: false, claim: null } });
    expect((await get('/api/agent')).body.hosted).toMatchObject({ available: false, live: 0 });
    expect((await get('/api/agent/projects/demo-song')).body.offer).toEqual({ startable: false, claim: null });

    const refused = await start('projects', 'demo-song', '/new-video demo-song');
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: 'Hosted sessions are switched off (board.agent).', reason: 'off', names: [] });
    expect(spawned).toHaveLength(0);
    expect(await claim('demo-song')).toBeUndefined();
  });
});

describe('starting an agent session: what else holds', () => {
  it('refuses a second session on a project the board runs, and starts again once Claude Code exited', async () => {
    const { spawned, start, claim } = await board(['demo-song']);
    expect((await start('projects', 'demo-song', 'one')).status).toBe(201);

    const second = await start('projects', 'demo-song', 'two');
    expect(second.status).toBe(409);
    expect(second.body).toEqual({ error: 'A session is already running in the board (since 15:02).', reason: 'hosted-claim', names: ['15:02'] });

    spawned[0]!.child.ends(0);
    await vi.waitFor(async () => expect(await claim('demo-song')).toBeUndefined());
    expect((await start('projects', 'demo-song', 'three')).status).toBe(201);
    expect(spawned).toHaveLength(2);
  });

  it('refuses a start without the installed Claude Code', async () => {
    const { spawned, start, get } = await board(['demo-song'], { found: false });
    const refused = await start('projects', 'demo-song', '/new-video demo-song');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({
      error: 'Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN; until then copy the command into a terminal.',
      reason: 'no-claude',
      names: [],
    });
    expect(spawned).toHaveLength(0);
    expect((await get('/api/production')).body.projects[0].next.session.startable).toBe(false);
  });

  it('says the board container hosts no session, not that Claude Code was not found', async () => {
    const { spawned, start, get } = await board(['demo-song'], { container: true });
    const refused = await start('projects', 'demo-song', '/new-video demo-song');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'The board container hosts no session; copy the command into a terminal.', reason: 'container', names: [] });
    expect(spawned).toHaveLength(0);
    expect((await get('/api/production')).body.projects[0].next.session.startable).toBe(false);
  });

  it('answers a start in the container with the container refusal, also to a peer that is not the loopback', async () => {
    const { spawned, call } = await board(['demo-song'], { container: true });
    const refused = await call('POST', '/api/agent/projects/demo-song/sessions', { message: 'hi' }, { remote: '172.17.0.1' });
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'The board container hosts no session; copy the command into a terminal.', reason: 'container', names: [] });
    expect(spawned).toHaveLength(0);
  });

  it('says a defaults.yaml it cannot read is the cause, not that sessions are switched off', async () => {
    const { spawned, start, get } = await board(['demo-song'], { defaults: 'board: [unclosed\n' });
    const refused = await start('projects', 'demo-song', '/new-video demo-song');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({
      error: 'config/defaults.yaml cannot be read, so hosted sessions are not available. Fix the file, or copy the command into a terminal.',
      reason: 'config',
      names: ['config/defaults.yaml'],
    });
    expect(spawned).toHaveLength(0);
    expect((await get('/api/production')).body.projects[0].next.session.startable).toBe(false);
  });

  it('starts a series, and a session without a first message sends none', async () => {
    const { root, spawned, start, get, claim } = await board(['neon']);
    await createSeries({ root, slug: 'drift', budget: 60 });
    expect((await get('/api/production/series/drift')).body.next).toMatchObject({ command: '/new-series drift', session: { startable: true, claim: null } });
    const series = await start('series', 'drift', '/new-series drift');
    expect(series.status).toBe(201);
    expect(series.body).toMatchObject({ project: 'drift', scope: 'series', origin: 'board' });
    expect(await claim('drift')).toMatchObject({ project: 'drift', origin: 'board' });
    expect((await get('/api/production/series/drift')).body.next.session.claim).toMatchObject({ origin: 'board' });

    const started = await start('projects', 'neon');
    expect(started.status).toBe(201);
    expect(started.body).not.toHaveProperty('firstMessage');
    expect(spawned[1]!.child.written).toEqual([]);
    expect((await get('/api/agent/projects/neon')).body.session).toMatchObject({ state: 'idle', conversation: [] });
  });

  it('checks the first message: text of at most 20,000 characters, else none', async () => {
    const { spawned, start } = await board(['demo-song', 'demo-meme', 'demo-episode']);
    for (const bad of [42, { text: 'x' }, ['x'], 'x'.repeat(20_001)]) {
      const refused = await start('projects', 'demo-song', bad);
      expect(refused.status).toBe(400);
    }
    expect(spawned).toHaveLength(0);
    const blank = await start('projects', 'demo-song', '   ');
    expect(blank.status).toBe(201);
    expect(spawned[0]!.child.written).toEqual([]);
    // The length counts after trimming, and the trimmed text is what is sent: a leading space is no slash command.
    const padded = await start('projects', 'demo-meme', `  /new-video demo-meme${' '.repeat(30_000)}\n`);
    expect(padded.status).toBe(201);
    expect(padded.body.firstMessage).toBe('/new-video demo-meme');
    expect(JSON.parse(spawned[1]!.child.written.join('')).message.content).toBe('/new-video demo-meme');
    expect((await start('projects', 'demo-episode', ' ' + 'x'.repeat(20_000) + ' ')).status).toBe(201);
  });

  it('refuses an unknown project and starts nothing', async () => {
    const { spawned, start } = await board(['demo-song']);
    expect((await start('projects', 'nobody', 'hi')).status).toBe(400);
    expect((await start('series', 'demo-song', 'hi')).status).toBe(400);
    expect(spawned).toHaveLength(0);
  });

  it('a terminal claim lapses after ten quiet minutes', async () => {
    const { root, start, get } = await board(['demo-song']);
    await terminalClaim(root, 'demo-song', new Date(NOW.getTime() - 11 * 60_000).toISOString());
    expect((await get('/api/production/projects/demo-song')).body.next.session).toEqual({ startable: true, claim: null });
    expect((await start('projects', 'demo-song', 'go')).status).toBe(201);
  });
});

describe('a hosted session: Claude Code runs under the user\'s own setup', () => {
  it('passes the board\'s environment minus the calling Claude Code\'s, with the long Bash wait', async () => {
    const { spawned, start } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const env = spawned[0]!.env;
    expect(env).not.toHaveProperty('CLAUDECODE');
    expect(env).not.toHaveProperty('CLAUDE_CODE_ENTRYPOINT');
    expect(env).toMatchObject({ PATH: '/usr/bin', ANTHROPIC_API_KEY: 'sk-test', BASH_DEFAULT_TIMEOUT_MS: '600000' });
    // Board started inside a Claude Code session: that session's variables go. Otherwise the user's own CLAUDE_CODE_* setup stays.
    expect(hostEnv({ CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CODE_ENTRYPOINT: 'cli', KEEP: 'yes' })).toEqual({ KEEP: 'yes', BASH_DEFAULT_TIMEOUT_MS: '600000' });
    expect(hostEnv({ CLAUDE_CODE_OAUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', KEEP: 'yes' })).toEqual({
      CLAUDE_CODE_OAUTH_TOKEN: 't',
      CLAUDE_CODE_USE_BEDROCK: '1',
      KEEP: 'yes',
      BASH_DEFAULT_TIMEOUT_MS: '600000',
    });
  });

  it('finds Claude Code by CORESLOPPER_CLAUDE_BIN, else on the path', () => {
    const installed = new Set(['/opt/bin/claude', '/custom/claude-x']);
    const executable = (path: string) => installed.has(path);
    expect(findClaude({ PATH: '/usr/bin:/opt/bin' }, executable)).toBe('/opt/bin/claude');
    expect(findClaude({ PATH: '/usr/bin' }, executable)).toBeUndefined();
    expect(findClaude({ PATH: '/opt/bin', CORESLOPPER_CLAUDE_BIN: '/custom/claude-x' }, executable)).toBe('/custom/claude-x');
    expect(findClaude({ PATH: '/opt/bin', CORESLOPPER_CLAUDE_BIN: '/custom/gone' }, executable)).toBeUndefined();
    expect(findClaude({ PATH: '/opt/bin', CORESLOPPER_CLAUDE_BIN: 'claude' }, executable)).toBe('/opt/bin/claude');
  });

  it('shows the warning that the workspace is not trusted, with how to trust it, and goes on', async () => {
    const { spawned, start, get } = await board(['demo-song']);
    await start('projects', 'demo-song', '/new-video demo-song');
    const warning = 'Ignoring 2 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run Claude Code interactively here once and accept the trust dialog.';
    // A line arrives in two chunks, and another warning follows: both show as Claude Code words them.
    spawned[0]!.child.complains(warning.slice(0, 40));
    spawned[0]!.child.complains(warning.slice(40) + '\nclaude.ai connectors are disabled because ANTHROPIC_API_KEY takes precedence\n');
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.conversation).toHaveLength(3));
    const { session } = (await get('/api/agent/projects/demo-song')).body;
    expect(session.state).toBe('running');
    expect(session.conversation.slice(1).map((entry: { kind: string; text: string; hint?: string }) => ({ kind: entry.kind, text: entry.text, hint: entry.hint }))).toEqual([
      { kind: 'notice', text: warning, hint: TRUST_HINT },
      { kind: 'notice', text: 'claude.ai connectors are disabled because ANTHROPIC_API_KEY takes precedence', hint: undefined },
    ]);
    expect(TRUST_HINT).toBe(
      'Open this workspace once in Claude Code (run claude here) and accept the trust dialog. Until then its CLAUDE.md and the allow rules of .claude/settings.json do not apply.',
    );
  });

  it('ends a session whose turn failed on the login or key, and shows Claude Code\'s words with what to do', async () => {
    const { spawned, start, get, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const child = spawned[0]!.child;
    child.says({ type: 'system', subtype: 'init', session_id: 's-1' });
    child.says({ type: 'result', subtype: 'success', is_error: true, result: 'Invalid API key · Fix external API key' });
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    const { session, offer } = (await get('/api/agent/projects/demo-song')).body;
    expect(child.killed).toEqual(['SIGTERM']);
    expect(session.conversation.at(-1)).toMatchObject({ kind: 'error', text: 'Invalid API key · Fix external API key', hint: 'Open a terminal, run claude and log in, then start again.' });
    expect(session.endReason).toBe('Claude Code exited');
    await vi.waitFor(async () => expect(await claim('demo-song')).toBeUndefined());
    expect(offer.startable).toBe(true);
  });

  it('keeps a session whose turn failed for another reason, and ends with the board', async () => {
    const { spawned, start, get, claim, handler } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const child = spawned[0]!.child;
    child.says({ type: 'result', subtype: 'success', is_error: true, result: 'Overloaded, try again' });
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('idle'));
    expect(child.killed).toEqual([]);
    expect(await claim('demo-song')).toMatchObject({ origin: 'board' });
    await handler.close();
    expect(child.killed).toEqual(['SIGTERM']);
    expect(await claim('demo-song')).toBeUndefined();
    // A board that starts later finds the session ended, its conversation kept.
    expect((await get('/api/agent/projects/demo-song')).body.session).toMatchObject({ state: 'ended', endReason: 'board stopped' });
  });

  it('ends the session when Claude Code cannot be started', async () => {
    const { spawned, start, get } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    spawned[0]!.child.emit('error', new Error('spawn claude ENOENT'));
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    expect((await get('/api/agent/projects/demo-song')).body.session.conversation.at(-1)).toMatchObject({ kind: 'error', text: 'Claude Code could not be started: spawn claude ENOENT' });
  });
});

describe('who may start a session, and what a request may be', () => {
  it('refuses a start unless the connection itself comes from the loopback, whatever the headers say', async () => {
    const { spawned, call, claim } = await board(['demo-song']);
    for (const remote of ['192.168.1.20', '10.0.0.5', '::ffff:192.168.1.20', '2001:db8::1', null]) {
      const refused = await call('POST', '/api/agent/projects/demo-song/sessions', { message: '/new-video demo-song' }, { remote });
      expect(refused.status).toBe(403);
      expect(refused.body).toEqual({ error: 'agent sessions start from the computer the board runs on only' });
    }
    expect(spawned).toHaveLength(0);
    expect(await claim('demo-song')).toBeUndefined();
  });

  it('accepts the loopback addresses: 127.0.0.0/8, ::1 and ::ffff:127.x', async () => {
    const slugs = ['demo-song', 'demo-meme', 'demo-episode', 'demo-short'];
    const { call } = await board(slugs);
    const started = [];
    for (const [index, remote] of ['127.0.0.1', '127.8.9.10', '::1', '::ffff:127.0.0.1'].entries()) {
      started.push((await call('POST', `/api/agent/projects/${slugs[index]}/sessions`, {}, { remote })).status);
    }
    // Three sessions at most: the fourth start came from a loopback address and was refused for the limit, not the address.
    expect(started).toEqual([201, 201, 201, 409]);
  });

  it('answers a malformed JSON body, and a body that is no object, with 400 and starts nothing', async () => {
    const { spawned, call } = await board(['demo-song']);
    const url = '/api/agent/projects/demo-song/sessions';
    const malformed = await call('POST', url, undefined, { raw: '{"message":' });
    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({ error: 'request body is not valid JSON' });
    for (const raw of ['null', '"x"', '[1]', '42']) {
      const refused = await call('POST', url, undefined, { raw });
      expect(refused.status).toBe(400);
      expect(refused.body).toEqual({ error: 'Starting a session takes a JSON object.' });
    }
    expect(spawned).toHaveLength(0);
  });

  it('answers the agent routes to a loopback Host and a request of the board page only', async () => {
    const { call, start } = await board(['demo-song']);
    await start('projects', 'demo-song', 'a private first message');
    for (const url of ['/api/agent', '/api/agent/projects/demo-song']) {
      const rebound = await call('GET', url, undefined, { headers: { host: 'rebind.example.test:4848' } });
      expect(rebound.status).toBe(403);
      expect(rebound.body).toEqual({ error: 'the agent panel is open to the board on 127.0.0.1 only' });
      expect(JSON.stringify(rebound.body)).not.toContain('private');
      const crossSite = await call('GET', url, undefined, { headers: { 'sec-fetch-site': 'cross-site' } });
      expect(crossSite.status).toBe(403);
      expect((await call('GET', url, undefined, { headers: { host: 'localhost:4848' } })).status).toBe(200);
    }
  });
});

describe('a hosted session and the claim files', () => {
  const tClaim = (lastActivity: string) => ({ project: 'demo-song', origin: 'terminal', session: 'terminal-1', since: lastActivity, lastActivity });
  const conversationState = async (root: string) => JSON.parse(await readFile(join(root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).state;

  it('a terminal claim written while the session runs survives it, also the end of the session', async () => {
    const { root, spawned, start, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const child = spawned[0]!.child;
    child.says({ type: 'system', subtype: 'init', session_id: 's-1' });
    await vi.waitFor(async () => expect((await claim('demo-song')).session).toBe('s-1'));

    // The session hook records a terminal session's activity (ST-173): the board's later writes leave it alone.
    const terminal = tClaim(new Date(NOW.getTime() - 60_000).toISOString());
    await writeFile(join(root, '.cache', 'agent-sessions', 'demo-song.json'), JSON.stringify(terminal));
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done' });
    await vi.waitFor(async () => expect(await conversationState(root)).toBe('idle'));
    expect(await claim('demo-song')).toEqual(terminal);

    child.ends(0);
    await vi.waitFor(async () => expect(await conversationState(root)).toBe('ended'));
    expect(await claim('demo-song')).toEqual(terminal);
  });

  it('an ended session removes its own claim only', async () => {
    const { root, spawned, start, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    spawned[0]!.child.ends(0);
    await vi.waitFor(async () => expect(await claim('demo-song')).toBeUndefined());
    expect(await conversationState(root)).toBe('ended');
  });

  it('ends on close, not on exit, and ignores what arrives after the end', async () => {
    const { root, spawned, start, get, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const child = spawned[0]!.child;
    child.emit('exit', 0, null);
    // The last line of a process arrives after `exit` and before `close`: it still counts, and an unterminated one too.
    child.says({ type: 'system', subtype: 'init', session_id: 's-late' });
    child.stderr.emit('data', Buffer.from('a last warning without a newline'));
    child.emit('close', 0, null);
    await vi.waitFor(async () => expect(await conversationState(root)).toBe('ended'));
    const { session } = (await get('/api/agent/projects/demo-song')).body;
    expect(session).toMatchObject({ state: 'ended', session: 's-late', endReason: 'Claude Code exited' });
    expect(session.conversation.map((entry: { text: string }) => entry.text)).toEqual(['hi', 'a last warning without a newline']);

    // Nothing after the end brings it back: no state change, no claim, no entry.
    child.says({ type: 'result', subtype: 'success', is_error: false, result: 'too late' });
    child.stderr.emit('data', Buffer.from('too late\n'));
    await new Promise((done) => setTimeout(done, 50));
    expect((await get('/api/agent/projects/demo-song')).body.session).toEqual(session);
    expect(await claim('demo-song')).toBeUndefined();
    expect(await conversationState(root)).toBe('ended');
  });

  it('ends a session whose process leaves its streams open after it exited', async () => {
    vi.useFakeTimers();
    try {
      const { spawned, start, get } = await board(['demo-song']);
      await start('projects', 'demo-song', 'hi');
      spawned[0]!.child.emit('exit', 0, null);
      await vi.advanceTimersByTimeAsync(2100);
      expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('ended');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ends the session when the process closed its input, and never stops the board', async () => {
    const { spawned, start, get } = await board(['demo-song']);
    await start('projects', 'demo-song', 'hi');
    const child = spawned[0]!.child;
    expect(() => child.stdinEvents.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))).not.toThrow();
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    expect((await get('/api/agent/projects/demo-song')).body.session.conversation.at(-1)).toMatchObject({ kind: 'error', text: 'A message could not be sent to Claude Code: write EPIPE' });
    expect(child.killed).toEqual(['SIGTERM']);
  });

  it('names the start time when two clicks race for one project', async () => {
    const { spawned, start } = await board(['demo-song']);
    const results = await Promise.all([start('projects', 'demo-song', 'one'), start('projects', 'demo-song', 'two')]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const refused = results.find((result) => result.status === 409)!;
    expect(refused.body).toEqual({ error: 'A session is already running in the board (since 15:02).', reason: 'hosted-claim', names: ['15:02'] });
    expect(spawned).toHaveLength(1);
  });
});

describe('a session another board process holds', () => {
  const since = new Date(NOW.getTime() - 5 * 60_000).toISOString();
  const otherBoard = async (root: string, slug: string, pid: number) => {
    await mkdir(join(root, '.cache', 'agent-sessions'), { recursive: true });
    await writeFile(join(root, '.cache', 'agent-sessions', `${slug}.json`), JSON.stringify({ project: slug, origin: 'board', session: 'o-1', since, pid, board: 999_001 }));
  };

  it('is live while its Claude Code process runs, and not started twice', async () => {
    const { root, spawned, start, get } = await board(['demo-song'], { boardPid: 100, processRuns: (pid) => pid === 7001 });
    await otherBoard(root, 'demo-song', 7001);
    expect((await get('/api/production/projects/demo-song')).body.next.session).toEqual({ startable: false, claim: { origin: 'board', since } });
    const refused = await start('projects', 'demo-song', 'hi');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'A session is already running in the board (since 14:57).', reason: 'hosted-claim', names: ['14:57'] });
    expect(spawned).toHaveLength(0);
  });

  it('is gone once that process ended; so is the claim of this board that it no longer runs', async () => {
    const { root, spawned, start } = await board(['demo-song', 'demo-meme'], { boardPid: 100, processRuns: () => false });
    await otherBoard(root, 'demo-song', 7002);
    expect((await start('projects', 'demo-song', 'hi')).status).toBe(201);
    // A claim this very board wrote and no longer runs (it was restarted) is not live either, whatever its pid says.
    await writeFile(join(root, '.cache', 'agent-sessions', 'demo-meme.json'), JSON.stringify({ project: 'demo-meme', origin: 'board', session: 'o-2', since, pid: 7003, board: 100 }));
    const alive = await board(['demo-meme'], { boardPid: 100, processRuns: () => true });
    await mkdir(join(alive.root, '.cache', 'agent-sessions'), { recursive: true });
    await writeFile(join(alive.root, '.cache', 'agent-sessions', 'demo-meme.json'), JSON.stringify({ project: 'demo-meme', origin: 'board', session: 'o-2', since, pid: 7003, board: 100 }));
    expect((await alive.start('projects', 'demo-meme', 'hi')).status).toBe(201);
    expect(spawned).toHaveLength(1);
  });

  describe('and the start time of that process', () => {
    const withStart = async (pidStart: string | undefined, processStart: (pid: number) => string | undefined) => {
      const fixture = await board(['demo-song'], { boardPid: 100, processRuns: (pid) => pid === 7001, processStart });
      await mkdir(join(fixture.root, '.cache', 'agent-sessions'), { recursive: true });
      await writeFile(
        join(fixture.root, '.cache', 'agent-sessions', 'demo-song.json'),
        JSON.stringify({ project: 'demo-song', origin: 'board', session: 'o-1', since, pid: 7001, board: 999_001, ...(pidStart === undefined ? {} : { pidStart }) }),
      );
      return fixture;
    };

    it('is live while the process that runs under the pid started then', async () => {
      const { spawned, start } = await withStart('5150', () => '5150');
      expect((await start('projects', 'demo-song', 'hi')).status).toBe(409);
      expect(spawned).toHaveLength(0);
    });

    it('is gone when another process runs under the pid: the pid was reused after a crash or a reboot', async () => {
      const { spawned, start } = await withStart('5150', () => '9999');
      expect((await start('projects', 'demo-song', 'hi')).status).toBe(201);
      expect(spawned).toHaveLength(1);
    });

    it('keeps the check of the pid alone where the start time cannot be read, or the claim holds none', async () => {
      const unreadable = await withStart('5150', () => undefined);
      expect((await unreadable.start('projects', 'demo-song', 'hi')).status).toBe(409);
      const none = await withStart(undefined, () => '9999');
      expect((await none.start('projects', 'demo-song', 'hi')).status).toBe(409);
    });

    it('is recorded in the claim of a session this board starts', async () => {
      const { start, claim } = await board(['demo-song'], { processStart: (pid) => `ticks-${pid}` });
      await start('projects', 'demo-song', 'hi');
      expect(await claim('demo-song')).toMatchObject({ pid: 4200, pidStart: 'ticks-4200' });
    });

    it('is read from field 22 of /proc/<pid>/stat, after the program name that may hold spaces and brackets', () => {
      const tail = '1 1 1 0 -1 4194560 100 0 0 0 1 2 0 0 20 0 1 0 424242 1000000 100';
      expect(procStartTime(`4242 (claude) S ${tail}`)).toBe('424242');
      expect(procStartTime(`4242 (my (odd) name) S ${tail}`)).toBe('424242');
      expect(procStartTime('4242 (claude) S 1 2')).toBeUndefined();
      expect(procStartTime('')).toBeUndefined();
    });

    it('does not let a session this board runs overwrite the live claim of another board that won the race', async () => {
      const { root, spawned, start, claim } = await board(['demo-song'], { boardPid: 100, processRuns: (pid) => pid === 7001 });
      await start('projects', 'demo-song', 'hi');
      const child = spawned[0]!.child;
      child.says({ type: 'system', subtype: 'init', session_id: 's-1' });
      await vi.waitFor(async () => expect((await claim('demo-song')).session).toBe('s-1'));
      const other = { project: 'demo-song', origin: 'board', session: 'o-1', since, pid: 7001, board: 999_001 };
      await writeFile(join(root, '.cache', 'agent-sessions', 'demo-song.json'), JSON.stringify(other));
      child.says({ type: 'result', subtype: 'success', is_error: false, result: 'done' });
      await vi.waitFor(async () => expect(JSON.parse(await readFile(join(root, '.cache', 'agent-sessions', 'demo-song.conversation.json'), 'utf8')).state).toBe('idle'));
      expect(await claim('demo-song')).toEqual(other);
    });
  });

  it('counts toward the limit of three sessions of the workspace', async () => {
    const slugs = ['demo-song', 'demo-meme', 'demo-episode', 'demo-short'];
    const { root, spawned, start, claim } = await board(slugs, { boardPid: 100, processRuns: (pid) => pid >= 7001 && pid <= 7003 });
    for (const [index, slug] of slugs.slice(0, 3).entries()) await otherBoard(root, slug, 7001 + index);
    const refused = await start('projects', 'demo-short', 'hi');
    expect(refused.status).toBe(409);
    expect(refused.body).toEqual({ error: 'Three sessions are already running. End one first.', reason: 'limit', names: [] });
    expect(spawned).toHaveLength(0);
    expect(await claim('demo-short')).toBeUndefined();
  });
});

describe('stopping the board', () => {
  it('ends its hosted sessions: stop() kills Claude Code and removes the claims', async () => {
    const { root, spawned, claim } = await board(['demo-song']);
    const { startBoard } = await import('../packages/cli/src/release-board.ts');
    const { url, stop } = await startBoard({
      root,
      port: 0,
      refresh: async () => undefined,
      agent: { claudeBin: () => '/usr/local/bin/claude', env: { PATH: '/usr/bin' }, spawn: (bin, args, options) => {
        const child = new FakeClaude(4300);
        spawned.push({ bin, args, cwd: options.cwd, env: options.env, child });
        return child;
      } },
    });
    const started = await fetch(`${url}api/agent/projects/demo-song/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) });
    expect(started.status).toBe(201);
    expect(await claim('demo-song')).toMatchObject({ origin: 'board', pid: 4300 });
    await stop();
    expect(spawned[0]!.child.killed).toEqual(['SIGTERM']);
    expect(await claim('demo-song')).toBeUndefined();
  });
});

describe('what Claude Code really sent (recorded 2026-12-13 with claude 2.1.346, tests/fixtures/claude-code/)', () => {
  type Chunk = { stream: 'stdout' | 'stderr'; text: string };
  const recorded = async (name: string): Promise<Chunk[]> => JSON.parse(await readFile(join(repo, 'tests', 'fixtures', 'claude-code', `${name}.json`), 'utf8')).chunks;
  const replay = (child: FakeClaude, chunks: Chunk[]) => {
    for (const chunk of chunks) child[chunk.stream].emit('data', Buffer.from(chunk.text));
  };

  it('a turn that is answered: the session id from system/init, the turn ending in idle, nothing else said', async () => {
    const { spawned, start, get, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'Reply with the single word OK. Do not use any tool.');
    // The chunks end inside a line, as a pipe delivers them: the board puts the lines together.
    replay(spawned[0]!.child, await recorded('turn-ok'));
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('idle'));
    const { session } = (await get('/api/agent/projects/demo-song')).body;
    expect(session.session).toBe('e2ab28e0-0a2b-4bd6-87bc-5f62fb2f8640');
    expect(session.conversation.map((entry: { kind: string }) => entry.kind)).toEqual(['user']);
    await vi.waitFor(async () => expect((await claim('demo-song')).session).toBe('e2ab28e0-0a2b-4bd6-87bc-5f62fb2f8640'));
    expect(spawned[0]!.child.killed).toEqual([]);
  });

  it('an invalid key in an untrusted workspace: both warnings as Claude Code worded them, the 401 turn ends the session', async () => {
    const { spawned, start, get, claim } = await board(['demo-song']);
    await start('projects', 'demo-song', 'Reply with the single word OK. Do not use any tool.');
    replay(spawned[0]!.child, await recorded('turn-invalid-key'));
    await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe('ended'));
    const { session } = (await get('/api/agent/projects/demo-song')).body;
    const [, trust, connectors, error] = session.conversation;
    expect(trust).toMatchObject({ kind: 'notice', hint: TRUST_HINT });
    expect(trust.text).toMatch(/^Ignoring 2 permissions\.allow entries from \.claude\/settings\.json: this workspace has not been trusted\. Run Claude Code interactively here once/);
    expect(connectors).toMatchObject({ kind: 'notice' });
    expect(connectors.text).toMatch(/^⚠ claude\.ai connectors are disabled because ANTHROPIC_API_KEY/);
    expect(connectors.hint).toBeUndefined();
    expect(error).toMatchObject({ kind: 'error', text: 'Invalid API key · Fix external API key', hint: 'Open a terminal, run claude and log in, then start again.' });
    expect(spawned[0]!.child.killed).toEqual(['SIGTERM']);
    await vi.waitFor(async () => expect(await claim('demo-song')).toBeUndefined());
  });

  it('knows a login error by the 401 of the turn, or by Claude Code\'s words for it; no other failed turn ends a session', async () => {
    const failed = (extra: Record<string, unknown>, result: string) => ({ type: 'result', subtype: 'success', is_error: true, result, ...extra });
    const cases: [Record<string, unknown>, string, boolean][] = [
      [{ api_error_status: 401, api_error_type: 'authentication_error' }, 'anything', true],
      [{}, 'Invalid API key · Fix external API key', true],
      [{}, 'Not logged in · Please run /login', true],
      [{ api_error_status: 529 }, 'Overloaded, please try again, login later', false],
      [{}, 'The credential file you asked about does not exist', false],
    ];
    for (const [extra, text, ends] of cases) {
      const { spawned, start, get } = await board(['demo-song']);
      await start('projects', 'demo-song', 'hi');
      spawned[0]!.child.says(failed(extra, text));
      await vi.waitFor(async () => expect((await get('/api/agent/projects/demo-song')).body.session.state).toBe(ends ? 'ended' : 'idle'));
    }
  });
});
