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
import { CLAUDE_HOST_ARGS, TRUST_HINT, findClaude, hostEnv, type HostChild } from '../packages/cli/src/agent-host.ts';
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
  stdin = { write: (chunk: string) => this.written.push(chunk), end: () => undefined };
  kill(signal: NodeJS.Signals = 'SIGTERM') {
    this.killed.push(signal);
    queueMicrotask(() => this.emit('exit', null, signal));
    return true;
  }
  says(event: unknown) {
    this.stdout.emit('data', Buffer.from(JSON.stringify(event) + '\n'));
  }
  complains(text: string) {
    this.stderr.emit('data', Buffer.from(text));
  }
}

interface Fixture {
  root: string;
  spawned: { bin: string; args: readonly string[]; cwd: string; env: NodeJS.ProcessEnv; child: FakeClaude }[];
  handler: ReturnType<typeof boardHandler>;
  /** The board with Claude Code installed, unless `found` is false. */
  start(scope: 'projects' | 'series', slug: string, message?: unknown): Promise<{ status: number; body: any }>;
  get(url: string): Promise<{ status: number; body: any }>;
  claim(slug: string): Promise<any>;
}

/** A workspace with the given projects, each at its first stage, and a board over it. */
async function board(slugs: string[], options: { found?: boolean; defaults?: string; container?: boolean; env?: NodeJS.ProcessEnv } = {}): Promise<Fixture> {
  const root = await mkdtemp(join(tmpdir(), 'coreslopper-agent-'));
  temporary.push(root);
  for (const folder of ['config', 'templates', 'brand']) await cp(join(repo, folder), join(root, folder), { recursive: true });
  if (options.defaults !== undefined) await writeFile(join(root, 'config', 'defaults.yaml'), options.defaults);
  for (const slug of slugs) await createProject({ root, slug, budget: 25 });
  const spawned: Fixture['spawned'] = [];
  const handler = boardHandler({
    root,
    now: () => NOW,
    refresh: async () => undefined,
    agent: {
      env: { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ANTHROPIC_API_KEY: 'sk-test', ...options.env },
      claudeBin: () => (options.found === false ? undefined : '/usr/local/bin/claude'),
      container: options.container ?? false,
      spawn: (bin, args, spawnOptions) => {
        const child = new FakeClaude();
        spawned.push({ bin, args, cwd: spawnOptions.cwd, env: spawnOptions.env, child });
        return child;
      },
    },
  });
  handlers.push(handler);
  const call = (method: string, url: string, payload?: unknown) => {
    const req = Object.assign(Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]), {
      method,
      url,
      headers: { host: '127.0.0.1:4848', origin: 'http://127.0.0.1:4848', 'content-type': 'application/json' },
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
    get: (url) => call('GET', url),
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
    expect(await claim('demo-song')).toEqual({ project: 'demo-song', origin: 'board', session: null, since: NOW.toISOString() });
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
    expect(second.body).toEqual({ error: 'A session is already running in the board (since 14:02).'.replace('14:02', second.body.names[0]), reason: 'hosted-claim', names: [second.body.names[0]] });

    spawned[0]!.child.emit('exit', 0, null);
    await vi.waitFor(async () => expect(await claim('demo-song')).toBeUndefined());
    expect((await start('projects', 'demo-song', 'three')).status).toBe(201);
    expect(spawned).toHaveLength(2);
  });

  it('refuses a start without the installed Claude Code, and in the board container', async () => {
    for (const options of [{ found: false }, { container: true }]) {
      const { spawned, start, get } = await board(['demo-song'], options);
      const refused = await start('projects', 'demo-song', '/new-video demo-song');
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({
        error: 'Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN; until then copy the command into a terminal.',
        reason: 'no-claude',
        names: [],
      });
      expect(spawned).toHaveLength(0);
      expect((await get('/api/production')).body.projects[0].next.session.startable).toBe(false);
    }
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
    const { spawned, start } = await board(['demo-song', 'demo-meme']);
    for (const bad of [42, { text: 'x' }, ['x'], 'x'.repeat(20_001)]) {
      const refused = await start('projects', 'demo-song', bad);
      expect(refused.status).toBe(400);
    }
    expect(spawned).toHaveLength(0);
    const blank = await start('projects', 'demo-song', '   ');
    expect(blank.status).toBe(201);
    expect(spawned[0]!.child.written).toEqual([]);
    expect((await start('projects', 'demo-meme', 'x'.repeat(20_000))).status).toBe(201);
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
    expect(hostEnv({ CLAUDE_CODE_X: '1', KEEP: 'yes' })).toEqual({ KEEP: 'yes', BASH_DEFAULT_TIMEOUT_MS: '600000' });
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
