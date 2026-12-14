import { spawn as nodeSpawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { delimiter, isAbsolute, join, relative } from 'node:path';
import {
  AGENT_MESSAGE_MAX,
  AgentMessageRefused,
  BOARD_ANSWER_ANNOUNCE_AFTER_MS,
  AgentSessionRefused,
  AgentStopRefused,
  PermissionDecisionRefused,
  QUESTION_TOOL_DENIAL,
  SESSION_GONE_TEXT,
  SessionClaimSchema,
  agentMessage,
  assertStartable,
  claimLive,
  clockTime,
  confirmEndRefusal,
  denialMessage,
  endReasonText,
  firstMessage,
  idleExpired,
  loadDefaults,
  noEndedSessionRefusal,
  noLiveSessionRefusal,
  noSessionRefusal,
  notResumedRefusal,
  notWaitingRefusal,
  nothingRunningRefusal,
  permissionDecision,
  permissionNote,
  sessionGoneRefusal,
  sessionId,
  suggestedRule,
  turnCost,
  writeJsonAtomic,
  type AgentEndReason,
  type BoardFileOwner,
  type PermissionDecision,
  type SessionClaim,
  type SuggestedRule,
} from '@coreslopper/core';
import { nameableSession, sessionHistory, type SessionSummary } from './session-history.js';
import { SLUG } from './workspace-dirs.js';

export type { SessionSummary } from './session-history.js';

// The board hosts agent sessions (AGG-AgentSession, ADR 0069, ADR 0070, ST-168): on the user's click it starts the
// installed, unmodified Claude Code in the workspace root and speaks its stream-json protocol over stdin and stdout.
// This module is the host seam – one adapter from the binary's protocol to the board's session facts. It reads and
// stores no credential: the process runs under whatever login or API key the user set up, with the board's own
// environment. A session's claim (RM-SessionClaim) and its conversation live in the workspace's cache, outside the
// project's files: `.cache/agent-sessions/<slug>.json` and `<slug>.conversation.json`; the live channel watches the
// folder, so every change reaches the open pages (POL-AnnounceBoardChanges).

/** The arguments of a hosted session (ADR 0070); a resume adds `--resume <id>` (ST-174). */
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
/** What the conversation says after the user stopped a turn (CMD-StopAgentTurn). */
export const STOPPED_TEXT = 'Stopped by you';
/** What the conversation says after Claude Code's own login or key error (ST-171). */
export const LOGIN_HINT = 'Open a terminal, run claude and log in, then start again.';

/**
 * How many entries a conversation keeps (the oldest go first), how many of them the panel shows until the user asks for
 * "Show earlier", and how long one entry's text may be: a message and the agent's text up to a message's length, the
 * board's own notices and the tool lines shorter.
 */
export const CONVERSATION_KEPT = 1000;
export const CONVERSATION_SHOWN = 200;
const ENTRY_TEXT_MAX = 4000;
/** After `exit`, how long to wait for the process's streams to close before the session ends anyway. */
const EXIT_GRACE_MS = 2000;
/** After the board asked Claude Code to leave (SIGTERM), how long until it makes it (SIGKILL). */
const KILL_GRACE_MS = 5000;
/** The longest last error line an ended session keeps. */
const END_DETAIL_MAX = 500;
/** How long a resume waits for Claude Code to take the session up before it gives up and refuses (`AgentHostOptions.resumeWaitMs`). */
export const RESUME_WAIT_MS = 30_000;

/** The folder of the claims and conversations, relative to the workspace root. */
export const SESSIONS_FOLDER = join('.cache', 'agent-sessions');

/** The parts of a child process the host uses; `child_process.spawn` returns it, tests pass a fake. */
export interface HostChild {
  /** The process id of Claude Code, once it is running. */
  pid?: number | undefined;
  stdin: { write(chunk: string): unknown; end(): unknown; on(event: 'error', listener: (error: Error) => void): unknown } | null;
  stdout: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
  stderr: { on(event: 'data', listener: (chunk: Buffer | string) => void): unknown } | null;
  kill(signal?: NodeJS.Signals): boolean;
  /** `exit` when the process ended; `close` when it ended and its streams are drained – the session ends on `close`. */
  on(event: 'exit' | 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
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
  /** This board's process id, written into the claims it holds (tests); the default is `process.pid`. */
  boardPid?: number;
  /** Whether a process runs (tests); the default signals it with 0. */
  processRuns?: (pid: number) => boolean;
  /** When a process started, as a string that stays the same for that process (tests); `undefined` where it cannot be read. */
  processStart?: (pid: number) => string | undefined;
  /** How many milliseconds a resume waits for Claude Code to take the session up (tests); the default is 30 seconds. */
  resumeWaitMs?: number;
  /**
   * Runs `work` once `ms` milliseconds have passed and returns what cancels it (tests run the work when they say); the
   * default is a timer that does not keep the board alive. An answer nobody waited for waits on it before it is sent (ST-175).
   */
  announceTimer?: (work: () => Promise<void>, ms: number) => () => void;
}

/**
 * One line of a session's conversation (RM-AgentConversation): the user's message, the agent's text, a tool call, a turn's
 * cost, or what Claude Code or the board says.
 */
export interface ConversationEntry {
  kind: 'user' | 'assistant' | 'tool' | 'cost' | 'notice' | 'error' | 'permission';
  text: string;
  /** What the user can do about it, shown after the text. */
  hint?: string;
  /** A user message sent during a running turn that has not reached the agent yet. */
  queued?: true;
  /** A message the board sent, not the user (ST-175): the answer of a board question nobody waited for. */
  board?: true;
  /** A tool call: the tool's name; `text` is what it runs or touches. */
  tool?: string;
  /** The notice that the user stopped the turn: the page words it in its own language, `text` is the fallback. */
  stopped?: true;
  /** The notice that the session was resumed (ST-174): the page words it in its own language ("Resumed 14:02"), `text` is the fallback. */
  resumed?: true;
  /** A turn's cost: Claude Code's estimate in US dollars for this turn, `text` words it in English. */
  usd?: number;
  /** A turn's cost under a subscription login: nothing is billed, the subscription covers it. */
  subscription?: true;
  /**
   * A permission request (ST-172): Claude Code's id of it, the tool (`tool`) and what it runs or touches (`text`), the rest of the
   * input as JSON when the tool takes more than that (`detail`), and the rule Claude Code suggests (`rule`, which "Always allow" writes).
   * `waiting` while the turn waits for the user; then `decision` with its time (and a denial's `note`). One that has neither was
   * withdrawn: its turn was stopped or ended, Claude Code cancelled it, or its session ended.
   */
  request?: string;
  detail?: string;
  rule?: string;
  waiting?: true;
  decision?: PermissionDecision;
  note?: string;
  decidedAt?: string;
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
  endReason?: AgentEndReason;
  /** When the user resumed it, for a session that was (EVT-AgentSessionResumed); `since` stays when it first started. */
  resumedAt?: string;
  /** What ended it beyond the reason: the exit code (or the signal), a failed login, the last error line, the reason in English. */
  endCode?: number;
  endSignal?: string;
  endLogin?: true;
  endDetail?: string;
  endText?: string;
  /** The session's total cost estimate: the turns' estimates added up, as Claude Code gave them; shown only. */
  totalUsd?: number;
  /** Signed in with a subscription: the estimate is a list price, not a charge. */
  subscription?: true;
  /** The newest entries (the host keeps up to `CONVERSATION_KEPT`); how many older ones the panel does not show is `earlier`. */
  conversation: ConversationEntry[];
  earlier?: number;
  /** The permission requests that wait for the user, oldest first, whatever the newest entries are (the panel's "Waiting for you"). */
  waiting?: ConversationEntry[];
}

/** What a sent message answers (EVT-AgentMessageSent). */
export interface SentMessage {
  project: string;
  session: string | null;
  text: string;
  sentAt: string;
  /** Sent during a running turn: it reaches the agent after the tool calls in flight. */
  queued: boolean;
}

/** What an ended session answers the click with (EVT-AgentSessionEnded). */
export interface EndedSession {
  project: string;
  session: string | null;
  endedAt: string;
  reason: AgentEndReason;
}

/** How a resume ends: Claude Code took the session up, or it did not – `gone` when it has no such session, else `failed` says what it last said. */
export type ResumeOutcome = 'alive' | { failed: string; gone?: boolean };

/** What a resumed session answers the click with (EVT-AgentSessionResumed). */
export interface ResumedSession {
  project: string;
  scope: BoardFileOwner;
  origin: 'board';
  session: string;
  /** When the session was resumed; its claim holds since then. */
  resumedAt: string;
  state: SessionState;
}

/** What a stopped turn answers the click with (EVT-AgentTurnStopped). */
export interface StoppedTurn {
  project: string;
  session: string | null;
  stoppedAt: string;
}

/** What a decided permission request answers the click with (EVT-PermissionDecided). */
export interface DecidedPermission {
  project: string;
  session: string | null;
  request: string;
  decision: PermissionDecision;
  note?: string;
  decidedAt: string;
}

/** A tool call that the workspace's rules do not allow, which Claude Code asks the board about: its turn waits (ST-170, ST-172). */
interface PermissionRequest {
  /** Its line in the conversation: `waiting` until it is decided or withdrawn. */
  entry: ConversationEntry;
  /** The call's input, which an allowance hands back unchanged. */
  input: Record<string, unknown>;
  /** The rule Claude Code suggests; none, and "Always allow" is refused. */
  rule: SuggestedRule | undefined;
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
  /** How many permission requests wait for the user in the hosted sessions. */
  waiting: number;
  sessions: { scope: BoardFileOwner; slug: string; since: string; waiting: number }[];
}

interface Hosted {
  slug: string;
  scope: BoardFileOwner;
  child: HostChild;
  view: SessionView;
  /** The unterminated part of the last stdout and stderr chunk. */
  out: string;
  err: string;
  /** The text blocks of the message Claude Code is writing, by index: the entries the deltas append to. */
  writing: Map<number, ConversationEntry>;
  /** The messages whose text arrived as it was written (no second copy when the whole message follows). */
  streamed: Set<string>;
  /** The tool calls already shown, by id. */
  tools: Set<string>;
  /** `total_cost_usd` of the last result: Claude Code counts it up for its whole process. */
  lastTotal: number;
  /** How Claude Code is signed in (`none`: a subscription login), as its `system/init` event says. */
  apiKeySource: string | undefined;
  /** A write of the claim and conversation is waiting, and will write what is current when it runs. */
  scheduled: boolean;
  /** The user's messages sent to Claude Code that it has not echoed back yet, oldest first. */
  pending: ConversationEntry[];
  /** The permission requests whose turn waits for the user's decision, by Claude Code's request id. */
  permissions: Map<string, PermissionRequest>;
  /** The user stopped the turn and Claude Code has not ended it yet: what the turn still says is not a new turn. */
  stopped: boolean;
  /** When the session last had no running turn: it is ended once that is 60 minutes ago. */
  idleSince: string;
  /** The last error line Claude Code gave (stderr, or a failed turn's result), for the end note. */
  lastError: string | undefined;
  /** The timer that makes Claude Code leave when it did not after SIGTERM. */
  killTimer: NodeJS.Timeout | undefined;
  /** The process has closed: only then the session leaves `running` and its claim is released (an ended session reads ended before). */
  closed: boolean;
  /** Resolves once the process has closed. */
  gone: Promise<void>;
  leave: () => void;
  /** A resume that waits for Claude Code to take the session up (ST-174): its claim and conversation are written only once it did. */
  starting: { id: string; settle: (outcome: ResumeOutcome) => void } | undefined;
  /** The resume failed: nothing of this process is written, and the project's claim and conversation stay as they were. */
  discarded: boolean;
}

/** A session as the panel shows it: the newest `shown` entries of the conversation and how many older ones it leaves out. */
function newest(view: SessionView, shown: number): SessionView {
  const earlier = Math.max(0, view.conversation.length - shown);
  // Only the part that is returned is copied. What waits for the user is listed whole, however old its line is.
  const waiting = view.conversation.filter((entry) => entry.waiting === true);
  const copy = structuredClone({ ...view, conversation: view.conversation.slice(earlier) });
  if (earlier > 0) copy.earlier = earlier;
  else delete copy.earlier;
  if (waiting.length > 0) copy.waiting = structuredClone(waiting);
  else delete copy.waiting;
  return copy;
}

/** Whether two claims say the same. */
function sameClaim(a: SessionClaim, b: SessionClaim): boolean {
  return (['project', 'origin', 'session', 'since', 'lastActivity', 'pid', 'pidStart', 'board', 'waiting'] as const).every((field) => a[field] === b[field]);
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

/**
 * The environment of a hosted session: the board's own, with the long Bash wait. A board started from inside a Claude
 * Code session (`CLAUDECODE` is set) drops that session's variables – `CLAUDECODE` and `CLAUDE_CODE_*` – which are not the
 * user's setup; otherwise `CLAUDE_CODE_*` stays, because `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`) and the
 * `CLAUDE_CODE_USE_*` switches are how the user set Claude Code up (ADR 0069: it runs under whatever the user set up).
 */
export function hostEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const calling = env.CLAUDECODE !== undefined;
  const kept: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (name === 'CLAUDECODE' || (calling && name.startsWith('CLAUDE_CODE_'))) continue;
    kept[name] = value;
  }
  return { ...kept, BASH_DEFAULT_TIMEOUT_MS };
}

/** The control request that interrupts the running turn (S7), as one JSON line for the binary's stdin. */
export function interruptLine(requestId: string): string {
  return JSON.stringify({ type: 'control_request', request_id: requestId, request: { subtype: 'interrupt' } }) + '\n';
}

/** The control request that opens the control protocol (S1): Claude Code answers it once it is up, which is how a resume learns it was taken up. */
export function initializeLine(requestId: string): string {
  return JSON.stringify({ type: 'control_request', request_id: requestId, request: { subtype: 'initialize' } }) + '\n';
}

/** The user message that goes to the binary's stdin: one JSON line. */
export function userMessageLine(text: string): string {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null }) + '\n';
}

/** Whether Claude Code's stderr line says the workspace has not been trusted (S4). */
const UNTRUSTED = /has not been trusted/i;
/**
 * Whether a failed turn is about the login or the key: such a session cannot go on (S2). Claude Code marks it with
 * `api_error_status: 401` and `api_error_type: "authentication_error"` (recorded in tests/fixtures/claude-code/); the words
 * of the two messages it gives without a login or with a wrong key cover a build that leaves the fields out.
 */
function loginError(result: Record<string, unknown>, text: string): boolean {
  return result.api_error_status === 401 || result.api_error_type === 'authentication_error' || /invalid api key|not logged in|please run \/login/i.test(text);
}

const truncate = (text: string, max: number) => (text.length > max ? text.slice(0, max) + '…' : text);

/** The last non-empty line of a text, cut to what the end note shows. */
const lastLine = (text: string) => truncate(text.split('\n').map((line) => line.trim()).filter(Boolean).at(-1) ?? '', END_DETAIL_MAX);

/** What a tool call runs or touches, for its line in the conversation; a path inside the workspace is shown relative to it. */
export function toolTarget(tool: string, input: Record<string, unknown>, root: string): string {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : undefined);
  const path = (key: string) => {
    const value = text(key);
    if (value === undefined || !isAbsolute(value)) return value;
    const inside = relative(root, value);
    return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside) ? inside : value;
  };
  switch (tool) {
    case 'Bash':
    case 'SlashCommand':
      return text('command') ?? '';
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
      return path('file_path') ?? '';
    case 'NotebookEdit':
      return path('notebook_path') ?? '';
    case 'Glob':
    case 'Grep':
      return text('pattern') ?? '';
    case 'WebFetch':
      return text('url') ?? '';
    case 'WebSearch':
      return text('query') ?? '';
    case 'Task':
    case 'Agent':
      return text('subagent_type') ?? text('description') ?? '';
    case 'Skill':
      return text('skill') ?? '';
    default:
      return ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description'].map((key) => path(key)).find((value) => value !== undefined) ?? '';
  }
}

/** Whether a message the user sent during a turn has not reached the agent yet: it starts the next turn. */
const queuedLeft = (hosted: Hosted) => hosted.view.conversation.some((entry) => entry.queued === true);

/** Whether a session is over (a function, so a check after a call that may end it is not narrowed away). */
const isEnded = (hosted: Hosted) => hosted.view.state === 'ended';

/** Whether a session takes no command: over, or a resume Claude Code has not taken up yet. */
const notLive = (hosted: Hosted) => isEnded(hosted) || hosted.starting !== undefined;

/** Whether a process runs: signal 0 checks without sending anything; no permission to signal it means it runs. */
function processRuns(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * When a process started: field 22 of `/proc/<pid>/stat` (clock ticks after boot), where the platform has it. The
 * second field holds the program name, which may contain spaces and brackets, so the fields count from the last `)`.
 */
export function procStartTime(stat: string): string | undefined {
  const rest = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/);
  // `rest[0]` is field 3 (the state), so field 22 is `rest[19]`.
  const start = rest[19];
  return start !== undefined && /^\d+$/.test(start) ? start : undefined;
}

function processStart(pid: number): string | undefined {
  try {
    return procStartTime(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return undefined;
  }
}

/**
 * `board.agent` of the workspace's configuration: on unless it says false. A workspace without the file keeps it on; a
 * file that cannot be read or checked is `unreadable`: the board offers the command only, and the other views stay.
 */
async function agentConfig(root: string): Promise<boolean | 'unreadable'> {
  if (!existsSync(join(root, 'config', 'defaults.yaml'))) return true;
  try {
    return (await loadDefaults(root)).board.agent;
  } catch {
    return 'unreadable';
  }
}

/**
 * What a permission request shows of its input beyond the line: the user allows the whole call, so every field counts. A Bash call's
 * line is its command and its `description` is Claude Code's own words for it; any other field (`dangerouslyDisableSandbox`,
 * `run_in_background`, `timeout`, …) is shown as JSON. Another tool's call shows its whole input, unless that is only what the line says.
 */
export function permissionDetail(tool: string, input: Record<string, unknown>, target: string, whole: string): string | undefined {
  if (tool === 'Bash') {
    const { command: _command, description: _description, ...rest } = input;
    return Object.keys(rest).length > 0 ? truncate(JSON.stringify(rest, null, 2), AGENT_MESSAGE_MAX) : undefined;
  }
  return target && whole !== '{}' ? truncate(whole, AGENT_MESSAGE_MAX) : undefined;
}

export function agentHost(options: AgentHostOptions) {
  const { root } = options;
  const now = options.now ?? (() => new Date());
  const env = options.env ?? process.env;
  const spawn: SpawnClaude = options.spawn ?? ((bin, args, spawnOptions) => nodeSpawn(bin, [...args], { ...spawnOptions, stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as HostChild);
  const findBin = options.claudeBin ?? (() => findClaude(env));
  const container = options.container ?? (env.CORESLOPPER_BOARD_CONTAINER === '1');
  const boardPid = options.boardPid ?? process.pid;
  const runs = options.processRuns ?? processRuns;
  const startOf = options.processStart ?? processStart;
  const resumeWaitMs = options.resumeWaitMs ?? RESUME_WAIT_MS;
  const announceTimer =
    options.announceTimer ??
    ((work: () => Promise<void>, ms: number) => {
      const timer = setTimeout(() => void work(), ms);
      timer.unref();
      return () => clearTimeout(timer);
    });
  /** The answers nobody waited for whose seconds have not passed yet, by what cancels their wait. */
  const answerTimers = new Set<() => void>();
  const folder = join(root, SESSIONS_FOLDER);
  const claimPath = (slug: string) => join(folder, `${slug}.json`);
  const conversationPath = (slug: string) => join(folder, `${slug}.conversation.json`);

  /** The hosted sessions whose Claude Code process this board runs, by project or series. */
  const running = new Map<string, Hosted>();
  /** Writes of claims and conversations one after the other, so the last state wins. */
  let writes: Promise<void> = Promise.resolve();
  const later = (work: () => Promise<void>) => {
    writes = writes.then(work, work).catch(() => undefined);
    return writes;
  };

  async function readClaim(slug: string): Promise<SessionClaim | undefined> {
    try {
      const parsed = SessionClaimSchema.safeParse(JSON.parse(await readFile(claimPath(slug), 'utf8')));
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Whether the Claude Code of a claim that another board wrote still runs: a process with its pid runs and, where the
   * claim holds a start time and the platform tells the process's, started at that time (else the pid was reused).
   */
  const otherBoardRuns = (claim: SessionClaim): boolean => {
    if (claim.origin !== 'board' || claim.board === undefined || claim.board === boardPid || claim.pid === undefined) return false;
    if (!runs(claim.pid)) return false;
    const started = claim.pidStart === undefined ? undefined : startOf(claim.pid);
    return started === undefined || started === claim.pidStart;
  };

  /**
   * Whether a claim is live: a terminal session's by its last activity; a board session's while this board runs its
   * Claude Code, or – when another board process wrote it – while that Claude Code process runs.
   */
  const claimIsLive = (slug: string, claim: SessionClaim): boolean => claimLive(claim, now(), running.has(slug) || otherBoardRuns(claim));

  /** The project's or series' claim while it is live. */
  async function liveClaim(slug: string): Promise<SessionClaim | undefined> {
    const claim = await readClaim(slug);
    return claim && claimIsLive(slug, claim) ? claim : undefined;
  }

  /** The projects and series with a live board session in this workspace: this board's, and those of another board. */
  async function hostedLive(): Promise<Set<string>> {
    const live = new Set(running.keys());
    for (const name of await readdir(folder).catch(() => [] as string[])) {
      if (!name.endsWith('.json') || name.endsWith('.conversation.json')) continue;
      const slug = name.slice(0, -'.json'.length);
      if (!SLUG.test(slug) || live.has(slug)) continue;
      const claim = await readClaim(slug);
      if (claim?.origin === 'board' && claimIsLive(slug, claim)) live.add(slug);
    }
    return live;
  }

  /** The project's last hosted sessions that ended, with their conversations (ST-174): `keep`, `list`, `open`. */
  const history = sessionHistory(folder, (reason) => endReasonText({ reason }));

  /** The project's last hosted session as the conversation file holds it; one the board that ran it did not end reads as ended, when its file was last written. */
  async function readLast(slug: string): Promise<{ view: SessionView; stale: boolean } | null> {
    try {
      const stored = JSON.parse(await readFile(conversationPath(slug), 'utf8')) as SessionView;
      if (stored.state === 'ended') return { view: stored, stale: false };
      // The board that ran it died: the session ended when its conversation was last written.
      const endedAt = (await stat(conversationPath(slug))).mtime.toISOString();
      // A request that waited when the board died waits no longer.
      for (const entry of stored.conversation) delete entry.waiting;
      return { view: { ...stored, state: 'ended', endedAt, endReason: 'board stopped', endText: endReasonText({ reason: 'board stopped' }) }, stale: true };
    } catch {
      return null;
    }
  }

  /** A session that a board that died left unended joins the history before a new session replaces its conversation file. */
  async function archiveStale(slug: string): Promise<void> {
    if (running.has(slug) || (await liveClaim(slug))) return;
    await writes;
    const last = await readLast(slug);
    if (last?.stale) await history.keep(slug, last.view);
  }

  /**
   * Write the claim and the conversation. A burst of changes (the agent's text arrives piece by piece) is one write of what
   * is current when it runs, so the live channel announces it once and the file is not rewritten per piece.
   */
  const persist = (hosted: Hosted) => {
    if (hosted.scheduled) return writes;
    hosted.scheduled = true;
    return later(async () => {
      hosted.scheduled = false;
      // A resume that Claude Code has not taken up yet, or did not, writes nothing: the project's claim and conversation stay as they were.
      if (hosted.discarded || hosted.starting) return;
      const pidStart = hosted.child.pid === undefined ? undefined : startOf(hosted.child.pid);
      const claim: SessionClaim = {
        project: hosted.slug,
        origin: 'board',
        session: hosted.view.session,
        // A resumed session holds the claim from its resume (RM-SessionClaim: since when this session works on the project).
        since: hosted.view.resumedAt ?? hosted.view.since,
        ...(hosted.child.pid === undefined ? {} : { pid: hosted.child.pid }),
        ...(pidStart === undefined ? {} : { pidStart }),
        board: boardPid,
        // Only while a permission request waits: a change of it is announced as a change of the claim (the chip counts it, ST-170).
        ...(hosted.permissions.size > 0 ? { waiting: hosted.permissions.size } : {}),
      };
      const view = structuredClone(hosted.view);
      const ended = hosted.view.state === 'ended';
      await mkdir(folder, { recursive: true });
      await writeJsonAtomic(conversationPath(hosted.slug), view);
      const current = await readClaim(hosted.slug);
      const mine = current?.origin === 'board' && current.since === claim.since;
      if (ended) {
        // Only this session's own claim goes, and only once its process has closed: a terminal session's claim, or a later
        // session's, stays.
        if (mine && hosted.closed) await rm(claimPath(hosted.slug), { force: true });
        // The session joins the project's last hosted sessions once its process has closed ("Earlier sessions", ST-174).
        if (hosted.closed) await history.keep(hosted.slug, view);
      } else if (!current || mine || !claimLive(current, now(), otherBoardRuns(current))) {
        // While it runs, the claim is written unless the file holds another session's live claim (a terminal session's).
        // Only a claim that changed is written: a streaming answer must raise `conversation` announcements, not `session` ones.
        if (!current || !sameClaim(current, claim)) await writeJsonAtomic(claimPath(hosted.slug), claim);
      }
    });
  };

  const available = async () => (await agentConfig(root)) === true && !container && findBin() !== undefined;

  /** The longest text an entry of this kind keeps. */
  const textMax = (kind: ConversationEntry['kind']) => (kind === 'user' || kind === 'assistant' || kind === 'permission' ? AGENT_MESSAGE_MAX : ENTRY_TEXT_MAX);

  const add = (hosted: Hosted, entry: Omit<ConversationEntry, 'at'>): ConversationEntry => {
    const added: ConversationEntry = { ...entry, text: truncate(entry.text, textMax(entry.kind)), at: now().toISOString() };
    hosted.view.conversation.push(added);
    // The oldest entries go first, but never one that still waits for the user.
    while (hosted.view.conversation.length > CONVERSATION_KEPT) {
      const oldest = hosted.view.conversation.findIndex((entry) => entry.waiting !== true);
      if (oldest < 0) break;
      hosted.view.conversation.splice(oldest, 1);
    }
    return added;
  };

  /** A turn starts or ends; the time the session last went idle is what the 60 minutes count from. */
  const setState = (hosted: Hosted, state: 'running' | 'idle') => {
    if (state === 'idle' && hosted.view.state !== 'idle') hosted.idleSince = now().toISOString();
    hosted.view.state = state;
  };

  /**
   * The session is over (the process ended, or the board ended it): it keeps its conversation and loses its claim, and says
   * why – the reason, the exit code or signal, a failed login and the last error line Claude Code gave.
   */
  const end = (hosted: Hosted, reason: AgentEndReason, facts: { code?: number | null; signal?: string | null; login?: boolean } = {}) => {
    if (hosted.view.state === 'ended') return;
    hosted.view.state = 'ended';
    hosted.view.endedAt = now().toISOString();
    hosted.view.endReason = reason;
    hosted.view.endText = endReasonText({ reason, ...facts });
    if (reason === 'Claude Code exited') {
      if (typeof facts.code === 'number') hosted.view.endCode = facts.code;
      else if (facts.signal) hosted.view.endSignal = facts.signal;
      if (facts.login) hosted.view.endLogin = true;
      if (hosted.lastError) hosted.view.endDetail = hosted.lastError;
    }
    // A message that never reached the agent is no longer waiting for it.
    for (const entry of hosted.view.conversation) delete entry.queued;
    hosted.pending.length = 0;
    withdraw(hosted);
    void persist(hosted);
  };

  /** Permission requests that no longer wait – all of the session's, or the one named: their lines stay in the conversation, without `waiting`. */
  const withdraw = (hosted: Hosted, request?: string): boolean => {
    const ids = request === undefined ? [...hosted.permissions.keys()] : hosted.permissions.has(request) ? [request] : [];
    for (const id of ids) {
      delete hosted.permissions.get(id)!.entry.waiting;
      hosted.permissions.delete(id);
    }
    return ids.length > 0;
  };

  /**
   * Claude Code's process has closed: the session leaves `running`, so a start on the project is no longer refused, and the
   * claim is released. Until then an ended session still holds both – at most one live Claude Code per project.
   */
  const release = (hosted: Hosted) => {
    hosted.closed = true;
    if (running.get(hosted.slug) === hosted) running.delete(hosted.slug);
    hosted.leave();
    void persist(hosted);
  };

  /** Ask Claude Code to leave; one that is still there after a while is killed, so the project is not freed with a process left behind. */
  const terminate = (hosted: Hosted) => {
    hosted.child.kill('SIGTERM');
    if (hosted.killTimer) return;
    hosted.killTimer = setTimeout(() => hosted.child.kill('SIGKILL'), KILL_GRACE_MS);
    hosted.killTimer.unref();
  };

  /** Lines of the process's output: the complete ones of `buffered + chunk`, or all of it when `last`. */
  const lines = (hosted: Hosted, stream: 'out' | 'err', chunk: Buffer | string, last = false): string[] => {
    const text = hosted[stream] + chunk.toString();
    const split = text.split('\n');
    hosted[stream] = last ? '' : (split.pop() ?? '');
    return split;
  };

  /** A turn is running: any sign of the agent at work, also one the user did not start (a background task that finished). */
  const working = (hosted: Hosted) => {
    // What a stopped turn still says until its result is no new turn.
    if (hosted.view.state === 'idle' && !hosted.stopped) setState(hosted, 'running');
  };

  /** Show a tool call as one line: the tool and what it runs or touches (a subagent: its name). */
  const showTool = (hosted: Hosted, block: Record<string, unknown>) => {
    const id = typeof block.id === 'string' ? block.id : undefined;
    if (id !== undefined) {
      if (hosted.tools.has(id)) return;
      hosted.tools.add(id);
    }
    const tool = typeof block.name === 'string' && block.name ? block.name : 'Tool';
    const input = typeof block.input === 'object' && block.input !== null ? (block.input as Record<string, unknown>) : {};
    add(hosted, { kind: 'tool', tool, text: toolTarget(tool, input, root) });
  };

  /** The whole message of the agent, or its tool calls: what a text that was not streamed, and every tool call, arrive as. */
  const onAssistant = (hosted: Hosted, event: Record<string, unknown>) => {
    const message = typeof event.message === 'object' && event.message !== null ? (event.message as Record<string, unknown>) : {};
    working(hosted);
    // What the stopped turn still says comes after "Stopped by you": it is dropped.
    if (hosted.stopped) return;
    // Claude Code's own messages (`<synthetic>`: an API error, an interrupt) are said once, by the turn's result.
    const streamed = message.model === '<synthetic>' || (typeof message.id === 'string' && hosted.streamed.has(message.id));
    for (const block of Array.isArray(message.content) ? (message.content as Record<string, unknown>[]) : []) {
      if (typeof block !== 'object' || block === null) continue;
      if (block.type === 'text' && typeof block.text === 'string' && block.text.trim() && !streamed) add(hosted, { kind: 'assistant', text: block.text });
      else if (block.type === 'tool_use') showTool(hosted, block);
    }
  };

  /** The agent's text as it is written (`--include-partial-messages`): a block starts, pieces follow, the block stops. */
  const onStream = (hosted: Hosted, event: Record<string, unknown>) => {
    const inner = typeof event.event === 'object' && event.event !== null ? (event.event as Record<string, unknown>) : {};
    const index = typeof inner.index === 'number' ? inner.index : 0;
    if (inner.type === 'message_start') {
      working(hosted);
    } else if (inner.type === 'content_block_start') {
      const block = typeof inner.content_block === 'object' && inner.content_block !== null ? (inner.content_block as Record<string, unknown>) : {};
      if (block.type !== 'text') return;
      working(hosted);
      if (hosted.stopped) return;
      if (typeof event.api_message_id === 'string') hosted.streamed.add(event.api_message_id);
      hosted.writing.set(index, add(hosted, { kind: 'assistant', text: typeof block.text === 'string' ? block.text : '' }));
    } else if (inner.type === 'content_block_delta') {
      const delta = typeof inner.delta === 'object' && inner.delta !== null ? (inner.delta as Record<string, unknown>) : {};
      const entry = hosted.writing.get(index);
      if (entry && delta.type === 'text_delta' && typeof delta.text === 'string') entry.text = truncate(entry.text + delta.text, textMax('assistant'));
    } else if (inner.type === 'content_block_stop') {
      const entry = hosted.writing.get(index);
      hosted.writing.delete(index);
      // A text block that stayed empty is no line.
      const at = entry ? hosted.view.conversation.indexOf(entry) : -1;
      if (entry && at >= 0 && !entry.text.trim()) hosted.view.conversation.splice(at, 1);
    }
  };

  /**
   * Claude Code echoes each user message at the moment it reaches the agent (`--replay-user-messages`, S7): the message
   * sent during a running turn loses its "queued" mark then.
   */
  const onReplay = (hosted: Hosted, event: Record<string, unknown>) => {
    const message = typeof event.message === 'object' && event.message !== null ? (event.message as Record<string, unknown>) : {};
    // A message reached the agent: a new turn starts, so a stop that met no running turn no longer hides what this one says.
    hosted.stopped = false;
    if (hosted.view.state === 'idle') setState(hosted, 'running');
    const content = message.content;
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? (content as Record<string, unknown>[]).map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('')
          : '';
    // Claude Code hands the messages over in the order they were sent, so each echo belongs to the oldest one not yet echoed.
    // The text is only a check: an echo of a message further back means the ones before it were not echoed; an echo that
    // matches none (a command it worded again) still belongs to the oldest.
    const at = hosted.pending.findIndex((entry) => entry.text === text.trim());
    const consumed = hosted.pending.splice(0, at >= 0 ? at + 1 : 1);
    // Every message taken off the list has reached the agent, the ones before a later match too.
    for (const reached of consumed) delete reached.queued;
  };

  /** A turn ended: its cost, and the error Claude Code reports with it. Returns false when the session ended with it. */
  const onResult = (hosted: Hosted, event: Record<string, unknown>): boolean => {
    // The turn the user stopped ends with `error_during_execution` (S7): "Stopped by you" said it already. Messages that were
    // still queued reach the agent now, so the session works on.
    const stopped = hosted.stopped;
    hosted.stopped = false;
    // What went wrong in an earlier turn is not what a later exit reports.
    hosted.lastError = undefined;
    setState(hosted, stopped && queuedLeft(hosted) ? 'running' : 'idle');
    hosted.writing.clear();
    const text = typeof event.result === 'string' ? event.result : '';
    if (event.is_error === true && !(stopped && event.subtype === 'error_during_execution')) {
      // A login or key error is reported as a turn result and Claude Code keeps running: the board ends it (S2).
      const login = loginError(event, text);
      const said = text || 'Claude Code reported an error.';
      add(hosted, { kind: 'error', text: said, ...(login ? { hint: LOGIN_HINT } : {}) });
      hosted.lastError = lastLine(said);
      if (login) {
        end(hosted, 'Claude Code exited', { login: true });
        terminate(hosted);
        return false;
      }
    }
    if (typeof event.total_cost_usd === 'number' && Number.isFinite(event.total_cost_usd)) {
      const usd = turnCost(event.total_cost_usd, hosted.lastTotal);
      hosted.lastTotal = event.total_cost_usd;
      // Under a subscription login (`apiKeySource` none) the figure is a list price, not a charge.
      const subscription = hosted.apiKeySource === 'none';
      hosted.view.totalUsd = Math.round(((hosted.view.totalUsd ?? 0) + usd) * 1_000_000) / 1_000_000;
      if (subscription) hosted.view.subscription = true;
      add(hosted, { kind: 'cost', text: subscription ? 'covered by your subscription' : `est. $${usd.toFixed(2)}`, usd, ...(subscription ? { subscription: true as const } : {}) });
    }
    return true;
  };

  /**
   * Claude Code asks about a tool call the workspace's rules do not allow (`can_use_tool`, S6): the turn waits and the request
   * counts as waiting for the user until its turn ends, is stopped, or Claude Code cancels it (it does so when the turn is
   * interrupted, S7). The count is part of the claim, so a change of it reaches the open pages and their chip.
   */
  const onControlRequest = (hosted: Hosted, event: Record<string, unknown>): boolean => {
    const request = typeof event.request === 'object' && event.request !== null ? (event.request as Record<string, unknown>) : {};
    if (request.subtype !== 'can_use_tool' || typeof event.request_id !== 'string') return false;
    const input = typeof request.input === 'object' && request.input !== null ? (request.input as Record<string, unknown>) : {};
    const tool = typeof request.tool_name === 'string' && request.tool_name ? request.tool_name : 'Tool';
    // Claude Code's own question tool is answered by the board without the user (ST-172): the agent asks with `ask`, or in plain text.
    if (tool === 'AskUserQuestion') {
      try {
        answer(hosted, event.request_id, { behavior: 'deny', message: QUESTION_TOOL_DENIAL });
      } catch {
        // The process is going away either way.
      }
      return false;
    }
    const target = toolTarget(tool, input, root);
    const whole = JSON.stringify(input, null, 2);
    const detail = permissionDetail(tool, input, target, whole);
    const rule = suggestedRule(request.permission_suggestions);
    const entry = add(hosted, {
      kind: 'permission',
      tool,
      request: event.request_id,
      text: target || (whole === '{}' ? '' : whole),
      ...(detail === undefined ? {} : { detail }),
      ...(rule ? { rule: rule.label } : {}),
      waiting: true,
    });
    hosted.permissions.set(event.request_id, { entry, input, rule });
    return true;
  };

  /** Answer one of Claude Code's `can_use_tool` requests: the `control_response` line on its stdin. Throws when it cannot be written. */
  const answer = (hosted: Hosted, request: string, response: Record<string, unknown>) => {
    hosted.child.stdin?.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: request, response } }) + '\n');
  };

  /**
   * What Claude Code says decides a resume (ST-174). It is taken up when Claude Code answers the `initialize` request – the
   * `control_response` with its request id – or reports `system/init`; it is refused when Claude Code reports a failed start, a
   * result that is an error (for a session it no longer has `startup_failure_reason` `resume_target_not_found`, with no answer to
   * the request: tests/fixtures/claude-code/resume-gone.json), and nothing after that counts. Every other line – a hook event, a status – passes
   * without deciding: Claude Code may write them before it looks the session up. True when the event ended the wait with a failure.
   */
  const judgeStartup = (hosted: Hosted, event: Record<string, unknown>): boolean => {
    const waiting = hosted.starting;
    if (!waiting) return false;
    const reason = typeof event.startup_failure_reason === 'string' ? event.startup_failure_reason : undefined;
    if (event.type === 'result' && (event.is_error === true || reason !== undefined)) {
      const errors = Array.isArray(event.errors) ? event.errors.filter((error): error is string => typeof error === 'string') : [];
      const text = errors[0] ?? (typeof event.result === 'string' ? event.result : '');
      waiting.settle({ failed: text || reason || 'Claude Code reported an error.', ...(reason === 'resume_target_not_found' ? { gone: true } : {}) });
      return true;
    }
    const response = typeof event.response === 'object' && event.response !== null ? (event.response as Record<string, unknown>) : {};
    if ((event.type === 'control_response' && response.request_id === waiting.id) || (event.type === 'system' && event.subtype === 'init')) waiting.settle('alive');
    return false;
  };

  const onStdout = (hosted: Hosted, chunk: Buffer | string, last = false) => {
    if (isEnded(hosted) || hosted.discarded) return;
    let changed = false;
    for (const line of lines(hosted, 'out', chunk, last)) {
      if (isEnded(hosted) || hosted.discarded) return;
      if (!line.trim()) continue;
      let event: Record<string, unknown>;
      try {
        event = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (typeof event !== 'object' || event === null) continue;
      if (judgeStartup(hosted, event)) return;
      // What a subagent does inside is shown as the one line of its call.
      const inside = event.parent_tool_use_id !== null && event.parent_tool_use_id !== undefined;
      if (event.type === 'system' && event.subtype === 'init' && typeof event.session_id === 'string' && event.session_id) {
        hosted.view.session = event.session_id;
        if (typeof event.apiKeySource === 'string') hosted.apiKeySource = event.apiKeySource;
        changed = true;
      } else if (event.type === 'result') {
        if (!onResult(hosted, event)) return;
        changed = true;
      } else if (event.type === 'stream_event' && !inside) {
        onStream(hosted, event);
        changed = true;
      } else if (event.type === 'assistant' && !inside) {
        onAssistant(hosted, event);
        changed = true;
      } else if (event.type === 'user' && event.isReplay === true && !inside) {
        onReplay(hosted, event);
        changed = true;
      } else if (event.type === 'control_request') {
        if (onControlRequest(hosted, event)) changed = true;
      } else if (event.type === 'control_cancel_request' && typeof event.request_id === 'string') {
        if (withdraw(hosted, event.request_id)) changed = true;
      }
    }
    if (changed) void persist(hosted);
  };

  const onStderr = (hosted: Hosted, chunk: Buffer | string, last = false) => {
    if (isEnded(hosted) || hosted.discarded) return;
    let changed = false;
    for (const raw of lines(hosted, 'err', chunk, last)) {
      const line = raw.replace(/\r$/, '').trim();
      if (!line) continue;
      add(hosted, { kind: 'notice', text: line, ...(UNTRUSTED.test(line) ? { hint: TRUST_HINT } : {}) });
      // The trust warning is advice, not what ended the process.
      if (!UNTRUSTED.test(line)) hosted.lastError = lastLine(line);
      changed = true;
    }
    if (changed) void persist(hosted);
  };

  /**
   * Run Claude Code for a project or series and wire its streams to a new hosted session that starts as `view`: registered under the
   * project at once, so two clicks never both pass the check of a start. Throws an AgentSessionRefused when the binary cannot be started.
   */
  function launch(scope: BoardFileOwner, slug: string, bin: string, args: readonly string[], view: SessionView, idleSince: string): Hosted {
    let child: HostChild;
    try {
      child = spawn(bin, args, { cwd: root, env: hostEnv(env) });
    } catch (error) {
      throw new AgentSessionRefused(`Claude Code could not be started: ${(error as Error).message}`, 'no-claude');
    }
    let leave = () => {};
    const gone = new Promise<void>((done) => (leave = done));
    const hosted: Hosted = {
      slug,
      scope,
      child,
      out: '',
      err: '',
      writing: new Map(),
      streamed: new Set(),
      tools: new Set(),
      lastTotal: 0,
      apiKeySource: undefined,
      scheduled: false,
      pending: [],
      permissions: new Map(),
      stopped: false,
      idleSince,
      lastError: undefined,
      killTimer: undefined,
      closed: false,
      gone,
      leave,
      starting: undefined,
      discarded: false,
      view,
    };
    running.set(slug, hosted);
    child.stdout?.on('data', (chunk) => onStdout(hosted, chunk));
    child.stderr?.on('data', (chunk) => onStderr(hosted, chunk));
    // The process may close its input while it runs; a write then fails with EPIPE, which must not stop the board.
    child.stdin?.on('error', (error) => {
      hosted.starting?.settle({ failed: error.message });
      if (isEnded(hosted)) return;
      add(hosted, { kind: 'error', text: `A message could not be sent to Claude Code: ${error.message}` });
      end(hosted, 'Claude Code exited');
      terminate(hosted);
    });
    child.on('error', (error) => {
      hosted.starting?.settle({ failed: error.message });
      // The process could not be started (or signalled: it is gone): nothing is left to wait for.
      if (!isEnded(hosted)) {
        add(hosted, { kind: 'error', text: `Claude Code could not be started: ${error.message}` });
        end(hosted, 'Claude Code exited');
      }
      release(hosted);
    });
    // The session ends on `close`, once everything the process wrote has been read; `exit` alone could leave a last
    // result or warning unread. A grandchild that keeps the pipes open must not keep the session alive for ever.
    let finished = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (finished) return;
      finished = true;
      if (hosted.killTimer) clearTimeout(hosted.killTimer);
      onStdout(hosted, '', true);
      onStderr(hosted, '', true);
      // A resume whose process is gone before Claude Code took the session up has failed, with the last thing Claude Code said.
      hosted.starting?.settle({ failed: hosted.lastError ?? (code === null ? `Claude Code stopped (${signal ?? 'signal'}).` : `Claude Code exited with code ${code}.`) });
      if (!isEnded(hosted)) {
        if (code !== 0) add(hosted, { kind: 'notice', text: code === null ? `Claude Code stopped (${signal ?? 'signal'}).` : `Claude Code exited with code ${code}.` });
        end(hosted, 'Claude Code exited', { code, signal });
      }
      release(hosted);
    };
    child.on('close', finish);
    child.on('exit', (code, signal) => {
      const timer = setTimeout(() => finish(code, signal), EXIT_GRACE_MS);
      timer.unref();
    });
    return hosted;
  }

  /** What the checks of a start and a resume read (all of it before the first await ends): see `assertFree`. */
  async function startFacts(slug: string) {
    await archiveStale(slug);
    return {
      enabled: await agentConfig(root),
      bin: container ? undefined : findBin(),
      claim: await liveClaim(slug),
      others: [...(await hostedLive())].filter((live) => !running.has(live)),
    };
  }

  /**
   * The checks of a start and a resume, one place (CMD-StartAgentSession, CMD-ResumeAgentSession): refused with an AgentSessionRefused when
   * hosted sessions are off or unavailable, Claude Code is not found, the project's claim is live or three sessions run. Returns the
   * installed Claude Code. It is synchronous and called right before `launch` – nothing between the check and the registration waits, so
   * two clicks never both pass it.
   */
  function assertFree(slug: string, facts: Awaited<ReturnType<typeof startFacts>>): string {
    const own = running.get(slug);
    assertStartable({
      enabled: facts.enabled,
      container,
      claudeFound: facts.bin !== undefined,
      // A resumed session holds the claim from its resume.
      liveClaim: own ? { project: slug, origin: 'board', session: own.view.session, since: own.view.resumedAt ?? own.view.since } : facts.claim,
      hostedLive: running.size + facts.others.length,
      now: now(),
    });
    return facts.bin!;
  }

  /**
   * Start a hosted session for a project or series (CMD-StartAgentSession): refused with an AgentSessionRefused and
   * nothing started when hosted sessions are off or unavailable, Claude Code is not found, the project's claim is live or
   * three sessions run; otherwise Claude Code runs in the workspace root, the claim is written and the first message sent.
   */
  async function start(scope: BoardFileOwner, slug: string, sentMessage: unknown): Promise<StartedSession> {
    const message = firstMessage(sentMessage);
    const facts = await startFacts(slug);
    const bin = assertFree(slug, facts);
    const since = now().toISOString();
    const hosted = launch(scope, slug, bin, CLAUDE_HOST_ARGS, { project: slug, scope, state: message === undefined ? 'idle' : 'running', since, session: null, ...(message === undefined ? {} : { firstMessage: message }), conversation: [] }, since);
    if (message !== undefined) {
      hosted.pending.push(add(hosted, { kind: 'user', text: message }));
      try {
        hosted.child.stdin?.write(userMessageLine(message));
      } catch (error) {
        add(hosted, { kind: 'error', text: `The first message could not be sent: ${(error as Error).message}` });
      }
    }
    await persist(hosted);
    return { project: slug, scope, origin: 'board', since, ...(message === undefined ? {} : { firstMessage: message }), state: hosted.view.state };
  }

  /** The ended hosted session a resume names – the project's last one when none is named – with the id Claude Code keeps it under. */
  async function resumable(slug: string, wanted: string | undefined): Promise<SessionView | undefined> {
    await writes;
    const last = (await readLast(slug))?.view;
    const found = wanted === undefined || last?.session === wanted ? last : ((await history.open<SessionView>(slug, wanted)) ?? undefined);
    return found && found.state === 'ended' && nameableSession(found.session) ? found : undefined;
  }

  /**
   * Resume an ended hosted session of a project or series on the user's click (CMD-ResumeAgentSession): Claude Code runs again on the
   * session's conversation (`--resume <id>`), the session is live under the same id, holds the project's claim and shows its earlier
   * conversation followed by "Resumed <time>". Refused with an AgentSessionRefused and nothing started – the claim and the conversation as
   * they were – for every reason a start is refused, when the project has no such ended session, and when Claude Code no longer has the
   * session (it keeps sessions for a limited time). Only Claude Code's own answer tells: the board waits until it has taken the session up.
   */
  async function resume(scope: BoardFileOwner, slug: string, sentSession?: unknown): Promise<ResumedSession> {
    const wanted = sessionId(sentSession);
    const facts = await startFacts(slug);
    const target = await resumable(slug, wanted);
    const bin = assertFree(slug, facts);
    if (!target || !nameableSession(target.session)) throw noEndedSessionRefusal();
    const session = target.session;
    const resumedAt = now().toISOString();
    // The session as it ended, live again: its conversation and total cost stay, what ended it is gone. It belongs to the project it is resumed on.
    const { endedAt: _endedAt, endReason: _endReason, endText: _endText, endCode: _endCode, endSignal: _endSignal, endLogin: _endLogin, endDetail: _endDetail, ...kept } = structuredClone(target);
    const hosted = launch(scope, slug, bin, [...CLAUDE_HOST_ARGS, '--resume', session], { ...kept, project: slug, scope, state: 'idle', session, resumedAt }, resumedAt);
    const outcome = await new Promise<ResumeOutcome>((resolve) => {
      const seconds = resumeWaitMs / 1000;
      const timer = setTimeout(() => settle({ failed: `Claude Code did not answer within ${seconds} second${seconds === 1 ? '' : 's'}.` }), resumeWaitMs);
      timer.unref();
      const id = randomUUID();
      const settle = (result: ResumeOutcome) => {
        if (!hosted.starting) return;
        clearTimeout(timer);
        // A failed resume writes nothing, from this moment on.
        if (result !== 'alive') hosted.discarded = true;
        hosted.starting = undefined;
        resolve(result);
      };
      hosted.starting = { id, settle };
      try {
        hosted.child.stdin?.write(initializeLine(id));
      } catch (error) {
        settle({ failed: (error as Error).message });
      }
    });
    if (outcome !== 'alive') {
      // The process is gone before the click is answered, so the project is free for the next start.
      hosted.view.state = 'ended';
      if (!hosted.closed) {
        terminate(hosted);
        let giveUp: NodeJS.Timeout | undefined;
        await Promise.race([hosted.gone, new Promise((done) => (giveUp = setTimeout(done, KILL_GRACE_MS + 1000)))]);
        clearTimeout(giveUp);
      }
      if (outcome.gone || SESSION_GONE_TEXT.test(outcome.failed)) throw sessionGoneRefusal();
      throw notResumedRefusal(outcome.failed ? lastLine(outcome.failed) : undefined);
    }
    add(hosted, { kind: 'notice', text: `Resumed ${clockTime(resumedAt)}`, resumed: true });
    await persist(hosted);
    return { project: slug, scope, origin: 'board', session, resumedAt, state: hosted.view.state };
  }

  /**
   * Send a message to a project's or series' hosted session (CMD-SendAgentMessage): refused with an AgentMessageRefused and
   * nothing sent when no hosted session is live there or the text is empty or longer than 20,000 characters. During a
   * running turn the message goes to Claude Code at once and is marked queued until Claude Code echoes it back.
   */
  async function send(slug: string, sentText: unknown): Promise<SentMessage> {
    const hosted = running.get(slug);
    if (!hosted || notLive(hosted)) throw noSessionRefusal();
    const text = agentMessage(sentText);
    const { sent, queued } = message(hosted, text, {});
    return { project: slug, session: hosted.view.session, text, sentAt: sent.at, queued };
  }

  /**
   * Put a message into a live hosted session: it goes to Claude Code at once and, during a running turn, is marked queued
   * until Claude Code echoes it back. Throws an AgentMessageRefused when Claude Code's stdin refuses it.
   */
  function message(hosted: Hosted, text: string, from: { board?: true }): { sent: ConversationEntry; queued: boolean } {
    // A message sent while the stopped turn is still ending waits like one sent during a turn: Claude Code echoes it when it starts the next.
    const queued = hosted.view.state === 'running' || hosted.stopped;
    try {
      hosted.child.stdin?.write(userMessageLine(text));
    } catch (error) {
      throw new AgentMessageRefused(`The message could not be sent to Claude Code: ${(error as Error).message}`, 'not-sent');
    }
    const sent = add(hosted, { kind: 'user', text, ...from, ...(queued ? { queued: true as const } : {}) });
    hosted.pending.push(sent);
    setState(hosted, 'running');
    void persist(hosted);
    return { sent, queued };
  }

  /**
   * An answer or dismissal of the question `key` of a project or series came from the board (POL-AnnounceUnawaitedAnswer):
   * once BOARD_ANSWER_ANNOUNCE_AFTER_MS have passed – an ask call that waits for it delivers it before – the board sends it
   * as its own message into the project's live hosted session and records it delivered (CMD-AnnounceBoardAnswer). Without
   * a hosted session of this board on the project nothing is announced and nothing is started: a terminal session learns it
   * from the session hook, and otherwise the next ask of the key returns it. A message that cannot be sent leaves it undelivered.
   * Only a click from the computer the board runs on reaches a hosted session, like every message (the caller checks the peer).
   */
  function announceAnswer(dir: string, slug: string, key: string): void {
    const cancel = announceTimer(async () => {
      answerTimers.delete(cancel);
      try {
        if (!running.has(slug)) return;
        const { announceAnswer: announce } = await import('./board-agent.js');
        await announce(dir, key, 'board', now, (line) => {
          const hosted = running.get(slug);
          if (!hosted || notLive(hosted)) return false;
          message(hosted, line, { board: true });
          return true;
        });
      } catch {
        // The answer stays undelivered: the next ask of its key returns it.
      }
    }, BOARD_ANSWER_ANNOUNCE_AFTER_MS);
    answerTimers.add(cancel);
  }

  /**
   * Stop a project's or series' running turn (CMD-StopAgentTurn): Claude Code gets its `interrupt` control request, which kills
   * a running command and ends the turn. Refused with an AgentStopRefused and nothing sent when no hosted session of the
   * project is live or its turn does not run. The session stays live; a permission request that waited goes with the turn,
   * an open board question stays, and the messages still queued reach the agent after the stop.
   */
  async function stop(slug: string): Promise<StoppedTurn> {
    const hosted = running.get(slug);
    // A turn that is already being stopped is not stopped twice.
    if (!hosted || notLive(hosted) || hosted.view.state !== 'running' || hosted.stopped) throw nothingRunningRefusal();
    try {
      hosted.child.stdin?.write(interruptLine(randomUUID()));
    } catch (error) {
      throw new AgentStopRefused(`The stop could not be sent to Claude Code: ${(error as Error).message}`, 'not-sent');
    }
    const stoppedAt = now().toISOString();
    hosted.stopped = true;
    withdraw(hosted);
    // A text block that is still empty is no line before "Stopped by you"; the others stay as far as they were written.
    for (const entry of hosted.writing.values()) {
      const at = hosted.view.conversation.indexOf(entry);
      if (at >= 0 && !entry.text.trim()) hosted.view.conversation.splice(at, 1);
    }
    hosted.writing.clear();
    add(hosted, { kind: 'notice', text: STOPPED_TEXT, stopped: true });
    // The turn has ended for the user; a message marked queued has not reached the agent yet and starts the next turn once
    // Claude Code ended this one. (The interrupt's answer lists `still_queued` empty even then – recorded in
    // tests/fixtures/claude-code/interrupt-queued.json – so the marks decide, not the answer.)
    setState(hosted, queuedLeft(hosted) ? 'running' : 'idle');
    void persist(hosted);
    return { project: slug, session: hosted.view.session, stoppedAt };
  }

  /**
   * Decide a waiting permission request of a project's or series' hosted session (CMD-DecidePermissionRequest): refused with a
   * PermissionDecisionRefused and nothing answered when the request is no longer waiting – decided, its turn stopped, its session
   * ended, or none of that id – when a note is longer than 500 characters, or when "Always allow" finds no rule Claude Code
   * suggested. Allow once lets the call run and remembers nothing. Always allow hands back the suggested `addRules` and nothing else
   * (never a mode change or a directory), which Claude Code writes where it writes them for a terminal session. Deny tells the agent
   * the user denied the call, with the note. The turn goes on either way.
   */
  async function decide(slug: string, request: string, sentDecision: unknown, sentNote?: unknown): Promise<DecidedPermission> {
    const decision = permissionDecision(sentDecision);
    const hosted = running.get(slug);
    const waiting = hosted && !notLive(hosted) ? hosted.permissions.get(request) : undefined;
    if (!hosted || !waiting) throw notWaitingRefusal();
    const note = permissionNote(decision, sentNote);
    let response: Record<string, unknown>;
    if (decision === 'deny') response = { behavior: 'deny', message: denialMessage(note) };
    else if (decision === 'allow once') response = { behavior: 'allow', updatedInput: waiting.input };
    else {
      if (!waiting.rule) throw new PermissionDecisionRefused('Claude Code suggests no rule for this call.', 'no-rule');
      response = { behavior: 'allow', updatedInput: waiting.input, updatedPermissions: waiting.rule.updates };
    }
    try {
      answer(hosted, request, response);
    } catch (error) {
      throw new PermissionDecisionRefused(`The decision could not be sent to Claude Code: ${(error as Error).message}`, 'not-sent');
    }
    const decidedAt = now().toISOString();
    withdraw(hosted, request);
    Object.assign(waiting.entry, { decision, decidedAt, ...(note === undefined ? {} : { note }) });
    void persist(hosted);
    return { project: slug, session: hosted.view.session, request, decision, ...(note === undefined ? {} : { note }), decidedAt };
  }

  /**
   * End a project's or series' hosted session on the user's click (CMD-EndAgentSession): refused with an AgentEndRefused and
   * nothing changed when no hosted session of the project is live – an ended one included, so ending twice changes nothing –
   * or when its turn runs and the user has not confirmed (`confirmed` is exactly `true`). A running turn is interrupted, then
   * Claude Code is asked to leave; the claim is released and the conversation stays. A waiting permission request is gone with
   * the session, an open board question stays open.
   */
  async function endSession(slug: string, confirmed: unknown = false): Promise<EndedSession> {
    const hosted = running.get(slug);
    if (!hosted || notLive(hosted)) throw noLiveSessionRefusal();
    const turnRuns = hosted.view.state === 'running';
    if (turnRuns && confirmed !== true) throw confirmEndRefusal();
    if (turnRuns) {
      try {
        hosted.child.stdin?.write(interruptLine(randomUUID()));
      } catch {
        // The process is going away either way.
      }
    }
    end(hosted, 'user');
    terminate(hosted);
    await writes;
    return { project: slug, session: hosted.view.session, endedAt: hosted.view.endedAt!, reason: 'user' };
  }

  /**
   * The board's check of its sessions: a hosted session that has had no running turn for 60 minutes is ended
   * (CMD-EndAgentSession, the idle reason). The board runs it every minute; a running turn is never idle.
   */
  async function checkSessions(): Promise<void> {
    for (const hosted of [...running.values()]) {
      if (notLive(hosted) || hosted.view.state !== 'idle' || !idleExpired(hosted.idleSince, now())) continue;
      end(hosted, 'idle 60 min');
      terminate(hosted);
    }
    await writes;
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

  /**
   * A hosted session of a project or series as the panel shows it: the last one, or – `wanted` is the id of an earlier one – that one,
   * from the project's last hosted sessions. One the board no longer runs reads as ended; a resume that Claude Code has not taken up
   * yet is not shown.
   */
  async function view(slug: string, shown: number = CONVERSATION_SHOWN, wanted?: string): Promise<SessionView | null> {
    const live = running.get(slug);
    const current = live && !live.discarded && !live.starting ? live : undefined;
    if (current && (wanted === undefined || wanted === current.view.session)) return newest(current.view, shown);
    // A session that just ended is no longer running and its last write may be on its way: read what it wrote.
    await writes;
    if (!current) {
      const last = (await readLast(slug))?.view;
      if (wanted === undefined || last?.session === wanted) return last ? newest(last, shown) : null;
    }
    const earlier = wanted === undefined ? null : await history.open<SessionView>(slug, wanted);
    return earlier ? newest(earlier, shown) : null;
  }

  /**
   * The project's last hosted sessions that ended, newest end first, "Earlier sessions" of the panel; `shown` – the session the panel
   * shows – is left out, and so is the one that runs: a resumed session is live again, whatever its old line in the history says.
   */
  async function sessions(slug: string, shown?: string | null): Promise<SessionSummary[]> {
    await writes;
    const live = running.get(slug);
    const runningSession = live && !notLive(live) && !live.discarded ? live.view.session : null;
    return (await history.list(slug)).filter((entry) => entry.session !== shown && entry.session !== runningSession);
  }

  /** What the Agent chip reads: whether sessions can be hosted, and which run. */
  async function summary(): Promise<HostedSummary> {
    // A session that ended and whose process has not closed yet reads ended: it is no live session on the chip.
    const live = [...running.values()].filter((hosted) => !notLive(hosted) && !hosted.discarded);
    return {
      available: await available(),
      live: live.length,
      waiting: live.reduce((sum, hosted) => sum + hosted.permissions.size, 0),
      sessions: live.map((hosted) => ({ scope: hosted.scope, slug: hosted.slug, since: hosted.view.resumedAt ?? hosted.view.since, waiting: hosted.permissions.size })).sort((a, b) => a.slug.localeCompare(b.slug)),
    };
  }

  /** The board stops: its sessions end with it, and their claims go. */
  async function close(): Promise<void> {
    for (const cancel of answerTimers) cancel();
    answerTimers.clear();
    const all = [...running.values()];
    for (const hosted of all) {
      end(hosted, 'board stopped');
      terminate(hosted);
    }
    // The processes must not outlive the board: wait until they have closed – SIGKILL follows after 5 seconds – and release the claims.
    let giveUp: NodeJS.Timeout | undefined;
    await Promise.race([Promise.all(all.map((hosted) => hosted.gone)), new Promise((done) => (giveUp = setTimeout(done, KILL_GRACE_MS + 1000)))]);
    clearTimeout(giveUp);
    await writes;
  }

  /**
   * Resolves once the claims and conversations written so far are on disk, including writes queued meanwhile. What a session's
   * events change is in memory at once; only these writes come later, so a caller that reads the files waits for this.
   */
  async function settled(): Promise<void> {
    for (let last: Promise<void> | undefined; last !== writes; ) await (last = writes);
  }

  return { container, start, resume, send, announceAnswer, stop, decide, endSession, checkSessions, offer, offers, view, sessions, summary, close, settled };
}

export type AgentHost = ReturnType<typeof agentHost>;
