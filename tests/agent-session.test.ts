// When a terminal session's claim is live (RM-SessionClaim, ADR 0081): packages/core/src/agent-session.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { DefaultsSchema, SessionClaimSchema, claimLive, minutesSince, type SessionClaim } from '@coreslopper/core';

const NOW = new Date('2026-12-13T14:10:00.000Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString();
const terminal = (minutes: number): SessionClaim => ({ project: 'demo-song', origin: 'terminal', session: 't-1', since: ago(60), lastActivity: ago(minutes) });

describe('when a session claim is live', () => {
  it('for ten minutes after the last activity, else after its start', () => {
    expect(claimLive(terminal(9), NOW)).toBe(true);
    expect(claimLive(terminal(10), NOW)).toBe(false);
    expect(claimLive({ project: 'demo-song', origin: 'terminal', session: null, since: ago(3) }, NOW)).toBe(true);
    expect(claimLive({ project: 'demo-song', origin: 'terminal', session: null, since: ago(11) }, NOW)).toBe(false);
  });

  it('counts whole minutes, never below zero', () => {
    expect(minutesSince(ago(3.9), NOW)).toBe(3);
    expect(minutesSince(new Date(NOW.getTime() + 60_000).toISOString(), NOW)).toBe(0);
  });

  it('takes no claim an earlier board wrote for a session it hosted', () => {
    expect(SessionClaimSchema.safeParse({ project: 'demo-song', origin: 'board', session: 's-1', since: ago(5), pid: 1, board: 2 }).success).toBe(false);
  });
});

describe('a workspace from before the board hosted no session', () => {
  it('still loads its config/defaults.yaml with board.agent', () => {
    const defaults = parse(readFileSync('config/defaults.yaml', 'utf8')) as Record<string, unknown>;
    expect(DefaultsSchema.parse({ ...defaults, board: { agent: true } })).toEqual(DefaultsSchema.parse(defaults));
  });
});
