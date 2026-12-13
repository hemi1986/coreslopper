import { spawn as nodeSpawn } from 'node:child_process';
import { accessSync, constants, existsSync, statSync } from 'node:fs';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { delimiter, join } from 'node:path';
import {
  AgentSessionRefused,
  SessionClaimSchema,
  assertStartable,
  claimLive,
  firstMessage,
  loadDefaults,
  writeJsonAtomic,
  type BoardFileOwner,
  type SessionClaim,
} from '@coreslopper/core';
import { SLUG } from './workspace-dirs.js';

// The board hosts agent sessions (AGG-AgentSession, ADR 0069, ADR 0070, ST-168): on the user's click it starts the
// installed, unmodified Claude Code in the workspace root and speaks its stream-json protocol over stdin and stdout.
// This module is the host seam – one adapter from the binary's protocol to the board's session facts. It reads and
// stores no credential: the process runs under whatever login or API key the user set up, with the board's own
// environment. A session's claim (RM-SessionClaim) and its conversation live in the workspace's cache, outside the
// project's files: `.cache/agent-sessions/<slug>.json` and `<slug>.conversation.json`; the live channel watches the
// folder, so every change reaches the open pages (POL-AnnounceBoardChanges).

/** The arguments of a hosted session (ADR 0070). `--resume <id>` is added by the resume command (ST-174). */
export const CLAUDE_HOST_ARGS = [
  '--output-format',
  'stream-json',
  '--verbose',
  '--input-format',
  'stream-json',
  '--permission-prompt-tool',
  'stdio',
  '--include-partial-messages',
  '--replay-user-messages',
  '--include-hook-events',
] as const;

/** A call of Claude Code's Bash tool waits up to ten minutes, as long as `ask` may wait (ST-161, S9). */
export const BASH_DEFAULT_TIMEOUT_MS = '600000';

/** What the conversation says after the warning that the workspace has not been trusted (ST-167, S4). */
export const TRUST_HINT =
  'Open this workspace once in Claude Code (run claude here) and accept the trust dialog. Until then its CLAUDE.md and the allow rules of .claude/settings.json do not apply.';
/** What the conversation says after Claude Code's own login or key error (ST-171). */
export const LOGIN_HINT = 'Open a terminal, run claude and log in, then start again.';

/** How many entries one conversation keeps and how long one entry's text may be: the oldest entries go first. */
const CONVERSATION_ENTRIES = 200;
const ENTRY_TEXT_MAX = 4000;

/** The folder of the claims and conversations, relative to the workspace root. */
export const SESSIONS_FOLDER = join('.cache', 'agent-sessions');

/** The parts of a child process the host uses; `child_process.spawn` returns it, tests pass a fake. */
export interface HostChild {
  stdin: { write(chunk: string): unknown; end(): unknown } | null;
  stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
  stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export type SpawnClaude = (bin: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => HostChild;

export interface AgentHostOptions {
  /** The workspace root: where Claude Code runs, and where the cache and `config/defaults.yaml` are. */
  root: string;
  now?: () => Date;
  /** Starts the binary (tests); the default is `child_process.spawn` with piped streams. */
  spawn?: SpawnClaude;
  /** The board's environment, which the session inherits minus the calling Claude Code's variables. */
  env?: NodeJS.ProcessEnv;
  /** Finds the installed Claude Code (tests); the default reads `CORESLOPPER_CLAUDE_BIN`, then the path. */
  claudeBin?: () => string | undefined;
  /** The board runs in its container, which hosts no session (ADR 0070); the default reads `CORESLOPPER_BOARD_CONTAINER`. */
  container?: boolean;
}

/** One line of a session's conversation (RM-AgentConversation): the user's message, or what Claude Code or the board says. */
export interface ConversationEntry {
  kind: 'user' | 'notice' | 'error';
  text: string;
  /** What the user can do about it, shown after the text. */
  hint?: string;
  at: string;
}

export type SessionState = 'running' | 'idle' | 'ended';

/** A hosted session as the agent panel shows it. */
export interface SessionView {
  project: string;
  scope: BoardFileOwner;
  state: SessionState;
  since: string;
  /** Claude Code's session id, once it reported it. */
  session: string | null;
  firstMessage?: string;
  endedAt?: string;
  endReason?: 'user' | 'idle 60 min' | 'Claude Code exited' | 'board stopped';
  conversation: ConversationEntry[];
}

/** What a started session answers the click with. */
export interface StartedSession {
  project: string;
  scope: BoardFileOwner;
  origin: 'board';
  since: string;
  firstMessage?: string;
  state: SessionState;
}

/** What the board offers on a project's or series' next action and in its agent panel. */
export interface SessionOffer {
  /** Whether a start is offered now: hosted sessions on, Claude Code found, not in the container, no live claim. */
  startable: boolean;
  /** The live claim, which the next action shows instead of the start. */
  claim: { origin: SessionClaim['origin']; since: string; lastActivity?: string } | null;
}

/** What the Agent chip reads of the hosted sessions. */
export interface HostedSummary {
  /** Whether hosted sessions are available: switched on, Claude Code found, not in the container. */
  available: boolean;
  live: number;
  sessions: { scope: BoardFileOwner; slug: string; since: string }[];
}

interface Hosted {
  slug: string;
  scope: BoardFileOwner;
  child: HostChild;
  view: SessionView;
  /** The unterminated part of the last stdout and stderr chunk. */
  out: string;
  err: string;
}

/** Whether a path is a file the user may run. */
function isExecutable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The installed Claude Code: `CORESLOPPER_CLAUDE_BIN` – a path, or a name to look for on the path – else `claude` on the
 * path. None when it is not there; a binary named by the variable that is gone is not replaced by another one.
 */
export function findClaude(env: NodeJS.ProcessEnv = process.env, executable: (path: string) => boolean = isExecutable): string | undefined {
  const named = env.CORESLOPPER_CLAUDE_BIN?.trim() || 'claude';
  if (/[\\/]/.test(named)) return executable(named) ? named : undefined;
  const extensions = process.platform === 'win32' ? ['', ...(env.PATHEXT ?? '.EXE;.CMD').split(';').filter(Boolean)] : [''];
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = join(dir, named + extension);
      if (executable(candidate)) return candidate;
    }
  }
  return undefined;
}

/** The environment of a hosted session: the board's, minus the variables of a calling Claude Code, with the long Bash wait. */
export function hostEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (name === 'CLAUDECODE' || name.startsWith('CLAUDE_CODE_')) continue;
    kept[name] = value;
  }
  return { ...kept, BASH_DEFAULT_TIMEOUT_MS };
}

/** The user message that goes to the binary's stdin: one JSON line. */
export function userMessageLine(text: string): string {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }) + '\n';
}

/** Whether Claude Code's stderr line says the workspace has not been trusted (S4). */
const UNTRUSTED = /has not been trusted/i;
/** Whether a failed turn's text is about the login or the key: such a session cannot go on (S2). */
const LOGIN_ERROR = /api key|log ?in\b|logged in|authenticat|credential|unauthori[sz]ed|\b401\b|\/login/i;

const clip = (text: string) => (text.length > ENTRY_TEXT_MAX ? text.slice(0, ENTRY_TEXT_MAX) + '…' : text);

/**
 * `board.agent` of the workspace's configuration: on unless it says false. A workspace without the file keeps it on; a
 * file that cannot be read or checked leaves the board with the command only, and the other views untouched.
 */
async function agentEnabled(root: string): Promise<boolean> {
  if (!existsSync(join(root, 'config', 'defaults.yaml'))) return true;
  try {
    return (await loadDefaults(root)).board.agent;
  } catch {
    return false;
  }
}

export function agentHost(options: AgentHostOptions) {
  const { root } = options;
  const now = options.now ?? (() => new Date());
  const env = options.env ?? process.env;
  const spawn: SpawnClaude = options.spawn ?? ((bin, args, spawnOptions) => nodeSpawn(bin, [...args], { ...spawnOptions, stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as HostChild);
  const findBin = options.claudeBin ?? (() => findClaude(env));
  const container = options.container ?? (env.CORESLOPPER_BOARD_CONTAINER === '1');
  const folder = join(root, SESSIONS_FOLDER);
  const claimPath = (slug: string) => join(folder, `${slug}.json`);
  const conversationPath = (slug: string) => join(folder, `${slug}.conversation.json`);

  /** The hosted sessions whose Claude Code process runs, by project or series. */
  const running = new Map<string, Hosted>();
  /** Writes of claims and conversations one after the other, so the last state wins. */
  let writes: Promise<void> = Promise.resolve();
  const later = (work: () => Promise<void>) => {
    writes = writes.then(work, work).catch(() => undefined);
    return writes;
  };

  const persist = (hosted: Hosted) => {
    const claim: SessionClaim = { project: hosted.slug, origin: 'board', session: hosted.view.session, since: hosted.view.since };
    const view = structuredClone(hosted.view);
    const ended = hosted.view.state === 'ended';
    return later(async () => {
      await mkdir(folder, { recursive: true });
      await writeJsonAtomic(conversationPath(hosted.slug), view);
      if (ended) {
        // A later session of the project may hold the claim by now: only this session's claim goes.
        const current = await readClaim(hosted.slug);
        if (!current || current.origin !== 'board' || current.since === claim.since) await rm(claimPath(hosted.slug), { force: true });
      } else await writeJsonAtomic(claimPath(hosted.slug), claim);
    });
  };

  async function readClaim(slug: string): Promise<SessionClaim | undefined> {
    try {
      const parsed = SessionClaimSchema.safeParse(JSON.parse(await readFile(claimPath(slug), 'utf8')));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  /** The project's or series' claim while it is live. */
  async function liveClaim(slug: string): Promise<SessionClaim | undefined> {
    const claim = await readClaim(slug);
    return claim && claimLive(claim, now(), running.has(slug)) ? claim : undefined;
  }

  const available = async () => (await agentEnabled(root)) && !container && findBin() !== undefined;

  const add = (hosted: Hosted, entry: Omit<ConversationEntry, 'at'>) => {
    const text = clip(entry.text);
    hosted.view.conversation.push({ ...entry, text, at: now().toISOString() });
    if (hosted.view.conversation.length > CONVERSATION_ENTRIES) hosted.view.conversation.splice(0, hosted.view.conversation.length - CONVERSATION_ENTRIES);
  };

  /** The session is over (the process exited, or the board ended it): it keeps its conversation and loses its claim. */
  const end = (hosted: Hosted, reason: NonNullable<SessionView['endReason']>) => {
    if (hosted.view.state === 'ended') return;
    hosted.view.state = 'ended';
    hosted.view.endedAt = now().toISOString();
    hosted.view.endReason = reason;
    if (running.get(hosted.slug) === hosted) running.delete(hosted.slug);
    void persist(hosted);
  };

  const onStdout = (hosted: Hosted, chunk: Buffer | string) => {
    hosted.out += chunk.toString();
    const lines = hosted.out.split('\n');
    hosted.out = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (typeof event !== 'object' || event === null) continue;
      if (event.type === 'system' && event.subtype === 'init' && typeof event.session_id === 'string' && event.session_id) {
        hosted.view.session = event.session_id;
        void persist(hosted);
      } else if (event.type === 'result') {
        hosted.view.state = 'idle';
        const text = typeof event.result === 'string' ? event.result : '';
        if (event.is_error === true) {
          // A login or key error is reported as a turn result and Claude Code keeps running: the board ends it (S2).
          const login = LOGIN_ERROR.test(text);
          add(hosted, { kind: 'error', text: text || 'Claude Code reported an error.', ...(login ? { hint: LOGIN_HINT } : {}) });
          if (login) {
            hosted.child.kill('SIGTERM');
            end(hosted, 'Claude Code exited');
            continue;
          }
        }
        void persist(hosted);
      }
    }
  };

  const onStderr = (hosted: Hosted, chunk: Buffer | string) => {
    hosted.err += chunk.toString();
    const lines = hosted.err.split('\n');
    hosted.err = lines.pop() ?? '';
    let changed = false;
    for (const raw of lines) {
      const line = raw.replace(/\r$/, '').trim();
      if (!line) continue;
      add(hosted, { kind: 'notice', text: line, ...(UNTRUSTED.test(line) ? { hint: TRUST_HINT } : {}) });
      changed = true;
    }
    if (changed) void persist(hosted);
  };

  /**
   * Start a hosted session for a project or series (CMD-StartAgentSession): refused with an AgentSessionRefused and
   * nothing started when hosted sessions are off, Claude Code is not found, the project's claim is live or three
   * sessions run; otherwise Claude Code runs in the workspace root, the claim is written and the first message sent.
   */
  async function start(scope: BoardFileOwner, slug: string, sentMessage: unknown): Promise<StartedSession> {
    const message = firstMessage(sentMessage);
    const enabled = await agentEnabled(root);
    const bin = container ? undefined : findBin();
    const claim = await liveClaim(slug);
    // Nothing between this check and the registration waits, so two clicks never both pass it.
    assertStartable({ enabled, claudeFound: bin !== undefined, liveClaim: claim, hostedLive: running.size, now: now() });
    if (running.has(slug)) throw new AgentSessionRefused('A session is already running in the board.', 'hosted-claim');
    const since = now().toISOString();
    let child: HostChild;
    try {
      child = spawn(bin!, CLAUDE_HOST_ARGS, { cwd: root, env: hostEnv(env) });
    } catch (error) {
      throw new AgentSessionRefused(`Claude Code could not be started: ${(error as Error).message}`, 'no-claude');
    }
    const hosted: Hosted = {
      slug,
      scope,
      child,
      out: '',
      err: '',
      view: { project: slug, scope, state: message === undefined ? 'idle' : 'running', since, session: null, ...(message === undefined ? {} : { firstMessage: message }), conversation: [] },
    };
    if (message !== undefined) add(hosted, { kind: 'user', text: message });
    running.set(slug, hosted);
    child.stdout?.on('data', (chunk) => onStdout(hosted, chunk));
    child.stderr?.on('data', (chunk) => onStderr(hosted, chunk));
    child.on('error', (error) => {
      add(hosted, { kind: 'error', text: `Claude Code could not be started: ${error.message}` });
      end(hosted, 'Claude Code exited');
    });
    child.on('exit', (code, signal) => {
      if (hosted.view.state === 'ended') return;
      if (code !== 0) add(hosted, { kind: 'notice', text: code === null ? `Claude Code stopped (${signal ?? 'signal'}).` : `Claude Code exited with code ${code}.` });
      end(hosted, 'Claude Code exited');
    });
    if (message !== undefined) {
      try {
        child.stdin?.write(userMessageLine(message));
      } catch (error) {
        add(hosted, { kind: 'error', text: `The first message could not be sent: ${(error as Error).message}` });
      }
    }
    await persist(hosted);
    return { project: slug, scope, origin: 'board', since, ...(message === undefined ? {} : { firstMessage: message }), state: hosted.view.state };
  }

  /** What the next action and the agent panel offer for a project or series (RM-SessionClaim). */
  async function offer(slug: string, enabledAndFound?: boolean): Promise<SessionOffer> {
    const claim = await liveClaim(slug);
    const ready = enabledAndFound ?? (await available());
    return {
      startable: ready && claim === undefined,
      claim: claim ? { origin: claim.origin, since: claim.since, ...(claim.lastActivity ? { lastActivity: claim.lastActivity } : {}) } : null,
    };
  }

  /** The offer of every slug at once: the configuration and the binary are looked up once. */
  async function offers(slugs: string[]): Promise<Map<string, SessionOffer>> {
    const ready = await available();
    return new Map(await Promise.all(slugs.map(async (slug) => [slug, await offer(slug, ready)] as const)));
  }

  /** The last hosted session of a project or series as the panel shows it; one the board no longer runs reads as ended. */
  async function view(slug: string): Promise<SessionView | null> {
    const live = running.get(slug);
    if (live) return structuredClone(live.view);
    try {
      const stored = JSON.parse(await readFile(conversationPath(slug), 'utf8')) as SessionView;
      if (stored.state !== 'ended') return { ...stored, state: 'ended', endedAt: stored.endedAt ?? now().toISOString(), endReason: 'board stopped' };
      return stored;
    } catch {
      return null;
    }
  }

  /** What the Agent chip reads: whether sessions can be hosted, and which run. */
  async function summary(): Promise<HostedSummary> {
    return {
      available: await available(),
      live: running.size,
      sessions: [...running.values()].map((hosted) => ({ scope: hosted.scope, slug: hosted.slug, since: hosted.view.since })).sort((a, b) => a.slug.localeCompare(b.slug)),
    };
  }

  /** The board stops: its sessions end with it, and their claims go. */
  async function close(): Promise<void> {
    for (const hosted of [...running.values()]) {
      hosted.child.kill('SIGTERM');
      end(hosted, 'board stopped');
    }
    await writes;
  }

  /** Every claim file the cache holds, by project or series: for a test and for a view that lists them. */
  async function claims(): Promise<Map<string, SessionClaim>> {
    const names = await readdir(folder).catch(() => [] as string[]);
    const found = new Map<string, SessionClaim>();
    for (const name of names) {
      if (!name.endsWith('.json') || name.endsWith('.conversation.json')) continue;
      const slug = name.slice(0, -'.json'.length);
      if (!SLUG.test(slug)) continue;
      const claim = await readClaim(slug);
      if (claim) found.set(slug, claim);
    }
    return found;
  }

  return { start, offer, offers, view, summary, close, claims, settled: () => writes };
}

export type AgentHost = ReturnType<typeof agentHost>;
