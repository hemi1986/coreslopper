// The pure rules of starting an agent session (AGG-AgentSession, ST-168): packages/core/src/agent-session.ts.
import { describe, expect, it } from 'vitest';
import {
  AGENT_MESSAGE_MAX,
  AgentSessionRefused,
  AgentStopRefused,
  ValidationError,
  assertStartable,
  claimLive,
  clockTime,
  endReasonText,
  firstMessage,
  idleExpired,
  minutesSince,
  nothingRunningRefusal,
  type SessionClaim,
} from '@coreslopper/core';

const NOW = new Date('2026-12-13T14:10:00.000Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const terminal = (minutes: number): SessionClaim => ({ project: 'demo-song', origin: 'terminal', session: 't-1', since: ago(60), lastActivity: ago(minutes) });
const hosted: SessionClaim = { project: 'demo-song', origin: 'board', session: 's-1', since: ago(5) };
const facts = { enabled: true, claudeFound: true, hostedLive: 0, now: NOW };
const refusal = (run: () => void) => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AgentSessionRefused);
    return error as AgentSessionRefused;
  }
  throw new Error('expected a refusal');
};

describe('when a session claim is live', () => {
  it('a terminal session\'s claim is live for ten minutes after its last activity, a hosted one while its process runs', () => {
    expect(claimLive(terminal(9), NOW, false)).toBe(true);
    expect(claimLive(terminal(10), NOW, false)).toBe(false);
    expect(claimLive(terminal(11), NOW, true)).toBe(false);
    expect(claimLive(hosted, NOW, true)).toBe(true);
    expect(claimLive(hosted, NOW, false)).toBe(false);
  });

  it('counts whole minutes, never below zero', () => {
    expect(minutesSince(ago(3.9), NOW)).toBe(3);
    expect(minutesSince(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe(0);
  });
});

describe('what refuses a start (EVT-AgentSessionRefused), first reason first', () => {
  it('starts when nothing is against it', () => {
    expect(() => assertStartable(facts)).not.toThrow();
    expect(() => assertStartable({ ...facts, hostedLive: 2, liveClaim: undefined })).not.toThrow();
  });

  it('refuses with the words of the story', () => {
    expect(refusal(() => assertStartable({ ...facts, enabled: false })).message).toBe('Hosted sessions are switched off (board.agent).');
    expect(refusal(() => assertStartable({ ...facts, claudeFound: false })).message).toBe(
      'Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN; until then copy the command into a terminal.',
    );
    const board = refusal(() => assertStartable({ ...facts, liveClaim: hosted }));
    // The claim started at 14:05 UTC; the test zone is Europe/Berlin (vitest.config.ts).
    expect(board.message).toBe('A session is already running in the board (since 15:05).');
    expect(board).toMatchObject({ reason: 'hosted-claim', names: ['15:05'] });
    expect(clockTime(hosted.since)).toBe('15:05');
    expect(refusal(() => assertStartable({ ...facts, liveClaim: terminal(3) })).message).toBe(
      'A session is active in the terminal (last active 3 min ago). Finish it there, or wait until it has been quiet for 10 minutes.',
    );
    expect(refusal(() => assertStartable({ ...facts, hostedLive: 3 })).message).toBe('Three sessions are already running. End one first.');
  });

  it('says what is wrong with the configuration and the container, not that Claude Code is missing', () => {
    const config = refusal(() => assertStartable({ ...facts, enabled: 'unreadable' }));
    expect(config).toMatchObject({ reason: 'config', names: ['config/defaults.yaml'] });
    expect(config.message).toBe('config/defaults.yaml cannot be read, so hosted sessions are not available. Fix the file, or copy the command into a terminal.');
    expect(refusal(() => assertStartable({ ...facts, container: true, claudeFound: false })).message).toBe('The board container hosts no session; copy the command into a terminal.');
  });

  it('names the reasons in order: configuration, off, container, no Claude Code, the project\'s claim, the limit', () => {
    const all = { ...facts, enabled: 'unreadable' as const, container: true, claudeFound: false, liveClaim: hosted, hostedLive: 3 };
    expect(refusal(() => assertStartable(all)).reason).toBe('config');
    expect(refusal(() => assertStartable({ ...all, enabled: false })).reason).toBe('off');
    expect(refusal(() => assertStartable({ ...all, enabled: true })).reason).toBe('container');
    expect(refusal(() => assertStartable({ ...all, enabled: true, container: false })).reason).toBe('no-claude');
    expect(refusal(() => assertStartable({ ...all, enabled: true, container: false, claudeFound: true })).reason).toBe('hosted-claim');
    expect(refusal(() => assertStartable({ ...all, enabled: true, container: false, claudeFound: true, liveClaim: undefined })).reason).toBe('limit');
  });
});

describe('the first message', () => {
  it('is optional: none, empty and only whitespace send nothing; text goes trimmed', () => {
    expect(firstMessage(undefined)).toBeUndefined();
    expect(firstMessage(null)).toBeUndefined();
    expect(firstMessage('')).toBeUndefined();
    expect(firstMessage(' \n ')).toBeUndefined();
    expect(firstMessage('  /video-next demo-song \n')).toBe('/video-next demo-song');
    expect(firstMessage('x'.repeat(AGENT_MESSAGE_MAX))).toHaveLength(AGENT_MESSAGE_MAX);
    // The 20,000 characters count after trimming.
    expect(firstMessage(` \n${'x'.repeat(AGENT_MESSAGE_MAX)}   `)).toHaveLength(AGENT_MESSAGE_MAX);
  });

  it('is refused when it is not text or longer than 20,000 characters', () => {
    for (const bad of [1, true, {}, [], 'x'.repeat(AGENT_MESSAGE_MAX + 1), ` ${'x'.repeat(AGENT_MESSAGE_MAX + 1)} `]) expect(() => firstMessage(bad)).toThrow(ValidationError);
  });
});

describe('a stop that finds no turn', () => {
  it('is refused with the words the page shows, and carries a reason', () => {
    const refused = nothingRunningRefusal();
    expect(refused).toBeInstanceOf(AgentStopRefused);
    expect(refused).toBeInstanceOf(ValidationError);
    expect([refused.message, refused.reason, refused.names]).toEqual(['Nothing is running.', 'nothing-running', []]);
  });
});

describe('ending a session (CMD-EndAgentSession, ST-171)', () => {
  it('ends a session that has been idle for 60 minutes, not one that has been idle for 59', () => {
    expect(idleExpired(ago(59), NOW)).toBe(false);
    expect(idleExpired(ago(60), NOW)).toBe(true);
    expect(idleExpired(ago(600), NOW)).toBe(true);
    // A clock that went back never ends a session.
    expect(idleExpired(ago(-5), NOW)).toBe(false);
  });

  it('words every reason', () => {
    expect(endReasonText({ reason: 'user' })).toBe('Ended by you.');
    expect(endReasonText({ reason: 'idle 60 min' })).toBe('Ended after 60 minutes without activity.');
    expect(endReasonText({ reason: 'board stopped' })).toBe('Ended because the board stopped.');
    expect(endReasonText({ reason: 'Claude Code exited', code: 1 })).toBe('Claude Code exited (code 1).');
    expect(endReasonText({ reason: 'Claude Code exited', code: 0 })).toBe('Claude Code exited (code 0).');
    expect(endReasonText({ reason: 'Claude Code exited', code: null, signal: 'SIGKILL' })).toBe('Claude Code exited (signal SIGKILL).');
    expect(endReasonText({ reason: 'Claude Code exited' })).toBe('Claude Code exited.');
    expect(endReasonText({ reason: 'Claude Code exited', code: 1, login: true })).toBe('Claude Code could not log in.');
  });
});
