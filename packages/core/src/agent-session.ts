/**
 * Agent sessions (AGG-AgentSession, ADR 0069, ADR 0070): the pure rules of CMD-StartAgentSession – whether a start is
 * offered, when a session claim is live, and which refusal a start gets (EVT-AgentSessionRefused). The board's
 * `packages/cli/src/agent-host.ts` does the work: it starts the installed Claude Code and keeps the claim files.
 */
import { z } from 'zod';
import { ValidationError } from './errors.js';

/** At most this many hosted sessions are live in a workspace at once (recommendation, delegated 2026-12-13). */
export const HOSTED_SESSIONS_MAX = 3;
/** A terminal session's claim is live while its last activity is younger than this many minutes. */
export const TERMINAL_CLAIM_MINUTES = 10;
/** The longest first message, and the longest message of a hosted session (CMD-SendAgentMessage). */
export const AGENT_MESSAGE_MAX = 20_000;

/** Where a session runs: in a terminal the user opened, or hosted by the board. */
export const SessionOriginSchema = z.enum(['board', 'terminal']);
export type SessionOrigin = z.infer<typeof SessionOriginSchema>;

/**
 * The project's or series' session claim (RM-SessionClaim), one file per project in the workspace's cache. `session` is
 * Claude Code's id, known once Claude Code reports it; `lastActivity` is the terminal session's last recorded tool use.
 */
export const SessionClaimSchema = z.object({
  project: z.string().min(1),
  origin: SessionOriginSchema,
  session: z.string().min(1).nullable().default(null),
  since: z.string().datetime({ offset: true }),
  lastActivity: z.string().datetime({ offset: true }).optional(),
  /** A hosted session: the process id of its Claude Code, so another board can tell whether it still runs. */
  pid: z.number().int().positive().optional(),
  /** A hosted session: when that process started (the platform's own figure), so a reused pid is not taken for it. */
  pidStart: z.string().min(1).optional(),
  /** A hosted session: the process id of the board that started it. */
  board: z.number().int().positive().optional(),
  /** A hosted session: how many permission requests of its turn wait for the user; absent when none does. */
  waiting: z.number().int().positive().optional(),
});
export type SessionClaim = z.infer<typeof SessionClaimSchema>;

/**
 * Why a start or a resume was refused; the page words each in its own language. The last three are a resume's: no ended session
 * of that id to resume (`no-session`), Claude Code no longer has it (`gone`), Claude Code could not take it up (`not-started`).
 */
export type AgentSessionRefusal = 'hosted-claim' | 'terminal-claim' | 'limit' | 'off' | 'no-claude' | 'container' | 'config' | 'no-session' | 'gone' | 'not-started';

/** A refused start (EVT-AgentSessionRefused): nothing was started. `names` are the values the English text holds. */
export class AgentSessionRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: AgentSessionRefusal,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'AgentSessionRefused';
  }
}

/** The clock time of an instant as the refusal texts show it: `14:02`, in the computer's zone. */
export function clockTime(at: Date | string): string {
  const date = typeof at === 'string' ? new Date(at) : at;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Whole minutes from `since` to `now`, never negative. */
export function minutesSince(since: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
}

/**
 * Whether a claim is live: a hosted session's while the board's Claude Code process runs (`hostedAlive`), a terminal
 * session's while its last activity is younger than 10 minutes. Nothing else ends a terminal claim.
 */
export function claimLive(claim: SessionClaim, now: Date, hostedAlive: boolean): boolean {
  if (claim.origin === 'board') return hostedAlive;
  return minutesSince(claim.lastActivity ?? claim.since, now) < TERMINAL_CLAIM_MINUTES;
}

/** What the start decision reads. */
export interface StartFacts {
  /** `board.agent` of the workspace's `config/defaults.yaml`: `unreadable` when the file cannot be read or checked. */
  enabled: boolean | 'unreadable';
  /** The board runs in its container, which hosts no session. */
  container?: boolean;
  /** Whether the installed Claude Code was found (`CORESLOPPER_CLAUDE_BIN` or `claude` on the path). */
  claudeFound: boolean;
  /** The project's or series' claim when it is live. */
  liveClaim?: SessionClaim | undefined;
  /** How many hosted sessions are live in the workspace. */
  hostedLive: number;
  now: Date;
}

/** The refusal in the board container, which hosts no session; the start route answers it before it checks the peer. */
export const containerRefusal = () => new AgentSessionRefused('The board container hosts no session; copy the command into a terminal.', 'container');

/**
 * Check a start (CMD-StartAgentSession): refused with the first reason that holds – a configuration the board cannot
 * read, hosted sessions off, the board container, no Claude Code, a live claim on the project, three hosted sessions
 * already – and nothing started.
 */
export function assertStartable(facts: StartFacts): void {
  if (facts.enabled === 'unreadable') {
    throw new AgentSessionRefused(
      'config/defaults.yaml cannot be read, so hosted sessions are not available. Fix the file, or copy the command into a terminal.',
      'config',
      ['config/defaults.yaml'],
    );
  }
  if (!facts.enabled) throw new AgentSessionRefused('Hosted sessions are switched off (board.agent).', 'off');
  if (facts.container) throw containerRefusal();
  if (!facts.claudeFound) {
    throw new AgentSessionRefused(
      'Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN; until then copy the command into a terminal.',
      'no-claude',
    );
  }
  const claim = facts.liveClaim;
  if (claim?.origin === 'board') {
    const since = clockTime(claim.since);
    throw new AgentSessionRefused(`A session is already running in the board (since ${since}).`, 'hosted-claim', [since]);
  }
  if (claim) {
    const minutes = String(minutesSince(claim.lastActivity ?? claim.since, facts.now));
    throw new AgentSessionRefused(
      `A session is active in the terminal (last active ${minutes} min ago). Finish it there, or wait until it has been quiet for ${TERMINAL_CLAIM_MINUTES} minutes.`,
      'terminal-claim',
      [minutes],
    );
  }
  if (facts.hostedLive >= HOSTED_SESSIONS_MAX) throw new AgentSessionRefused('Three sessions are already running. End one first.', 'limit');
}

/** A project's or series' agent panel lists this many of its last hosted sessions to open and resume (CMD-ResumeAgentSession). */
export const SESSIONS_LISTED = 10;

/** The refusal of a resume of a session Claude Code no longer has: it keeps sessions for a limited time. Its conversation stays on the board. */
export const sessionGoneRefusal = () => new AgentSessionRefused('Claude Code no longer has this session. Start a new one.', 'gone');

/** The refusal of a resume that finds no ended hosted session of the project to resume: none, one without an id, or one that is live. */
export const noEndedSessionRefusal = () => new AgentSessionRefused('There is no ended session to resume.', 'no-session');

/** The refusal of a resume that Claude Code could not take up for another reason than a missing session; `detail` is its last error line, when it gave one. */
export const notResumedRefusal = (detail?: string) =>
  new AgentSessionRefused(
    detail ? `Claude Code could not resume this session: ${detail}` : 'Claude Code could not resume this session.',
    'not-started',
    detail ? [detail] : [],
  );

/** What Claude Code says when it has no conversation of the id it is asked to resume (`--resume <id>`, recorded in tests/fixtures/claude-code/resume-gone.json). */
export const SESSION_GONE_TEXT = /No conversation found with session ID/i;

/** A session id as Claude Code gives it (a UUID): letters, digits and hyphens, so it is safe in a file name and a command line. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/;

/** The id of the session a resume or a view names: absent means the project's last one; anything but such an id is a bad request. */
export function sessionId(sent: unknown): string | undefined {
  if (sent === undefined || sent === null || sent === '') return undefined;
  if (typeof sent !== 'string' || !SESSION_ID.test(sent)) throw new ValidationError('A session is named by the id Claude Code gave it.');
  return sent;
}

/** The command that continues a session in a terminal: `claude --resume <id>`, in the workspace root. */
export const resumeCommand = (session: string) => `claude --resume ${session}`;

/**
 * The first message of a session: absent, empty or only whitespace means none; otherwise the trimmed text – a message
 * that starts with a space is no slash command – of 1 to 20,000 characters after trimming. Anything but text, or a
 * longer one, is refused.
 */
export function firstMessage(sent: unknown): string | undefined {
  if (sent === undefined || sent === null) return undefined;
  if (typeof sent !== 'string') throw new ValidationError('The first message is text.');
  const text = sent.trim();
  if (text === '') return undefined;
  if (text.length > AGENT_MESSAGE_MAX) throw new ValidationError(`A message holds at most ${AGENT_MESSAGE_MAX} characters; this one has ${text.length}.`);
  return text;
}

/** Why a message to a hosted session was refused (EVT-AgentMessageRefused); the page words each in its own language. */
export type AgentMessageRefusal = 'no-session' | 'too-long' | 'empty' | 'not-sent';

/** A refused message (EVT-AgentMessageRefused): nothing was sent, and the page keeps the text in the input. */
export class AgentMessageRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: AgentMessageRefusal,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'AgentMessageRefused';
  }
}

/** The refusal of a message to a project that has no live hosted session (also the board container, which hosts none). */
export const noSessionRefusal = () => new AgentMessageRefused('No session is running. Start one first.', 'no-session');

/**
 * The text of a message to a hosted session (CMD-SendAgentMessage): trimmed – a message that starts with a space is no
 * slash command – and 1 to 20,000 characters long after trimming. Anything but text is a bad request; an empty or a longer
 * message is refused.
 */
export function agentMessage(sent: unknown): string {
  if (typeof sent !== 'string') throw new ValidationError('A message is text.');
  const text = sent.trim();
  if (text === '') throw new AgentMessageRefused('A message cannot be empty.', 'empty');
  if (text.length > AGENT_MESSAGE_MAX) throw new AgentMessageRefused(`A message has at most ${AGENT_MESSAGE_MAX.toLocaleString('en-US')} characters.`, 'too-long');
  return text;
}

/** Why a stop was refused (a stop that finds no turn is no event: nothing happens); the page words each in its own language. */
export type AgentStopRefusal = 'nothing-running' | 'not-sent';

/** A refused stop: nothing was interrupted and the session is as it was. */
export class AgentStopRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: AgentStopRefusal,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'AgentStopRefused';
  }
}

/** The refusal of a stop while no turn runs: no session, an idle or an ended one, or the board container, which hosts none. */
export const nothingRunningRefusal = () => new AgentStopRefused('Nothing is running.', 'nothing-running');

/**
 * What one turn cost: Claude Code counts `total_cost_usd` up for its whole process, so the turn's cost is the difference
 * to the turn before (0 for the first, and a resumed process starts again from zero). Rounded to a millionth of a dollar,
 * and never negative.
 */
export function turnCost(total: number, previousTotal: number): number {
  return Math.max(0, Math.round((total - previousTotal) * 1_000_000) / 1_000_000);
}

/** A hosted session without a running turn for this many minutes is ended (recommendation, delegated 2026-12-13). */
export const IDLE_END_MINUTES = 60;

/** Why a hosted session ended (EVT-AgentSessionEnded): the user, 60 idle minutes, Claude Code itself, or the board stopping. */
export type AgentEndReason = 'user' | 'idle 60 min' | 'Claude Code exited' | 'board stopped';

/** Whether a session that has had no running turn since `idleSince` has sat idle long enough to end. */
export function idleExpired(idleSince: string, now: Date): boolean {
  return minutesSince(idleSince, now) >= IDLE_END_MINUTES;
}

/** What ended a session beyond the reason: the exit of its process, a failed login, and the last error line it gave. */
export interface AgentEndFacts {
  reason: AgentEndReason;
  /** Claude Code's exit code, when it ended with one. */
  code?: number | null | undefined;
  /** The signal that ended it, when there was no code. */
  signal?: string | null | undefined;
  /** Claude Code could not log in (a failed turn it reports and keeps running; the board ends the process). */
  login?: boolean | undefined;
}

/** The sentence that says why a session ended, in English; the page words each reason in its own language (the last error line follows it). */
export function endReasonText(facts: AgentEndFacts): string {
  switch (facts.reason) {
    case 'user':
      return 'Ended by you.';
    case 'idle 60 min':
      return `Ended after ${IDLE_END_MINUTES} minutes without activity.`;
    case 'board stopped':
      return 'Ended because the board stopped.';
    case 'Claude Code exited': {
      if (facts.login) return 'Claude Code could not log in.';
      if (typeof facts.code === 'number') return `Claude Code exited (code ${facts.code}).`;
      return facts.signal ? `Claude Code exited (signal ${facts.signal}).` : 'Claude Code exited.';
    }
  }
}

/** Why an end was refused (nothing was ended); the page words each in its own language. */
export type AgentEndRefusal = 'no-session' | 'confirm';

/** A refused end: the session is as it was. `confirm` asks the user first, because a turn is still running. */
export class AgentEndRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: AgentEndRefusal,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'AgentEndRefused';
  }
}

/** The refusal of an end that finds no live hosted session: none, one that ended already, or the board container, which hosts none. */
export const noLiveSessionRefusal = () => new AgentEndRefused('No session is running.', 'no-session');

/** The refusal of an end during a running turn that the user has not confirmed. */
export const confirmEndRefusal = () => new AgentEndRefused('The agent is still working. End anyway?', 'confirm');

/** A denial's note to the agent has at most this many characters (recommendation, delegated 2026-12-13). */
export const PERMISSION_NOTE_MAX = 500;

/** What the user decides on a permission request (CMD-DecidePermissionRequest, EVT-PermissionDecided). */
export type PermissionDecision = 'allow once' | 'always allow' | 'deny';
const DECISIONS: readonly PermissionDecision[] = ['allow once', 'always allow', 'deny'];

/** Why a decision was refused (EVT-PermissionDecisionRefused); the page words each in its own language. */
export type PermissionRefusal = 'not-waiting' | 'too-long' | 'no-rule' | 'not-sent';

/** A refused decision: nothing was answered, and the request is as it was (or no longer there). */
export class PermissionDecisionRefused extends ValidationError {
  constructor(
    message: string,
    readonly reason: PermissionRefusal,
    readonly names: string[] = [],
  ) {
    super(message);
    this.name = 'PermissionDecisionRefused';
  }
}

/** The refusal of a decision on a request that is no longer waiting: decided, its turn stopped, its session ended, or none such at all. */
export const notWaitingRefusal = () => new PermissionDecisionRefused('This request is no longer waiting.', 'not-waiting');

/** The decision the page sent: one of the three, else a bad request. */
export function permissionDecision(sent: unknown): PermissionDecision {
  if (typeof sent === 'string' && (DECISIONS as readonly string[]).includes(sent)) return sent as PermissionDecision;
  throw new ValidationError('A decision is "allow once", "always allow" or "deny".');
}

/**
 * The note that goes with a denial: absent, empty or only whitespace means none; otherwise the trimmed text of at most 500
 * characters. Anything but text, or a note with an allowance, is a bad request; a longer note is refused.
 */
export function permissionNote(decision: PermissionDecision, sent: unknown): string | undefined {
  if (sent === undefined || sent === null) return undefined;
  if (typeof sent !== 'string') throw new ValidationError('A note is text.');
  const note = sent.trim();
  if (note === '') return undefined;
  if (decision !== 'deny') throw new ValidationError('A note goes with a denial only.');
  if (note.length > PERMISSION_NOTE_MAX) throw new PermissionDecisionRefused(`A note has at most ${PERMISSION_NOTE_MAX} characters.`, 'too-long');
  return note;
}

/** The rule Claude Code suggests for "Always allow": its words, and the suggestions the board hands back unchanged. */
export interface SuggestedRule {
  /** The rule as the page labels the button, e.g. `Bash(ffmpeg:*)`; several rules of one suggestion are joined with a comma. */
  label: string;
  /** The `addRules` suggestions that allow into `localSettings`, rebuilt from the rules the label names. A suggested mode or directory is never among them. */
  updates: Record<string, unknown>[];
}

/**
 * The rule a permission request suggests: only an `addRules` suggestion that allows and is written to `localSettings`
 * (`.claude/settings.local.json`, ADR 0070) – a suggestion for the committed `.claude/settings.json` or the user's own settings is
 * not offered, nor is a mode change or a directory, which would let later calls through unasked (S6). What is handed back is
 * rebuilt from the well-formed rules, so the label names exactly the rules that are written. None when Claude Code suggests no
 * such rule, so "Always allow" is not offered.
 */
export function suggestedRule(suggestions: unknown): SuggestedRule | undefined {
  if (!Array.isArray(suggestions)) return undefined;
  const updates: Record<string, unknown>[] = [];
  const labels: string[] = [];
  for (const suggestion of suggestions) {
    if (typeof suggestion !== 'object' || suggestion === null) continue;
    const update = suggestion as Record<string, unknown>;
    if (update.type !== 'addRules' || update.behavior !== 'allow' || update.destination !== 'localSettings' || !Array.isArray(update.rules)) continue;
    const rules: Record<string, string>[] = [];
    for (const rule of update.rules) {
      const { toolName, ruleContent } = (typeof rule === 'object' && rule !== null ? rule : {}) as Record<string, unknown>;
      if (typeof toolName !== 'string' || toolName === '') continue;
      const content = typeof ruleContent === 'string' && ruleContent !== '' ? ruleContent : undefined;
      rules.push(content === undefined ? { toolName } : { toolName, ruleContent: content });
      labels.push(content === undefined ? toolName : `${toolName}(${content})`);
    }
    if (rules.length > 0) updates.push({ type: 'addRules', rules, behavior: 'allow', destination: 'localSettings' });
  }
  return updates.length > 0 ? { label: labels.join(', '), updates } : undefined;
}

/** What the agent is told when the user denies a call: that the user did, and why when they said. */
export function denialMessage(note: string | undefined): string {
  return note === undefined ? 'The user denied this tool call.' : `The user denied this tool call: ${note}`;
}

/** What Claude Code's own question tool is denied with in a hosted session: the agent asks on the board or in plain text. */
export const QUESTION_TOOL_DENIAL = 'Ask on the board with ask, or in plain text.';
