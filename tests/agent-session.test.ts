// The pure rules of starting an agent session (AGG-AgentSession, ST-168): packages/core/src/agent-session.ts.
import { describe, expect, it } from 'vitest';
import {
  AGENT_MESSAGE_MAX,
  AgentSessionRefused,
  ValidationError,
  assertStartable,
  claimLive,
  clockTime,
  firstMessage,
  minutesSince,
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
    expect(board.message).toBe(`A session is already running in the board (since ${clockTime(hosted.since)}).`);
    expect(board).toMatchObject({ reason: 'hosted-claim', names: [clockTime(hosted.since)] });
    expect(refusal(() => assertStartable({ ...facts, liveClaim: terminal(3) })).message).toBe(
      'A session is active in the terminal (last active 3 min ago). Finish it there, or wait until it has been quiet for 10 minutes.',
    );
    expect(refusal(() => assertStartable({ ...facts, hostedLive: 3 })).message).toBe('Three sessions are already running. End one first.');
  });

  it('names the reasons in order: off, no Claude Code, the project\'s claim, the limit', () => {
    const all = { ...facts, enabled: false, claudeFound: false, liveClaim: hosted, hostedLive: 3 };
    expect(refusal(() => assertStartable(all)).reason).toBe('off');
    expect(refusal(() => assertStartable({ ...all, enabled: true })).reason).toBe('no-claude');
    expect(refusal(() => assertStartable({ ...all, enabled: true, claudeFound: true })).reason).toBe('hosted-claim');
    expect(refusal(() => assertStartable({ ...all, enabled: true, claudeFound: true, liveClaim: undefined })).reason).toBe('limit');
  });
});

describe('the first message', () => {
  it('is optional: none, empty and only whitespace send nothing; text goes as typed', () => {
    expect(firstMessage(undefined)).toBeUndefined();
    expect(firstMessage(null)).toBeUndefined();
    expect(firstMessage('')).toBeUndefined();
    expect(firstMessage(' \n ')).toBeUndefined();
    expect(firstMessage('  /video-next demo-song ')).toBe('  /video-next demo-song ');
    expect(firstMessage('x'.repeat(AGENT_MESSAGE_MAX))).toHaveLength(AGENT_MESSAGE_MAX);
  });

  it('is refused when it is not text or longer than 20,000 characters', () => {
    for (const bad of [1, true, {}, [], 'x'.repeat(AGENT_MESSAGE_MAX + 1)]) expect(() => firstMessage(bad)).toThrow(ValidationError);
  });
});
