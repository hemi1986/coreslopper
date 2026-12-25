/**
 * Terminal agent sessions (AGG-AgentSession, ADR 0069, ADR 0081): the session claim a terminal session holds on the project
 * it works on, and when that claim is live. The workspace's session hook writes the claims
 * (`workspace/.claude/hooks/session-claim.mjs`), the board shows them (`packages/cli/src/session-claims.ts`).
 */
import { z } from 'zod';

/** A terminal session's claim is live while its last activity is younger than this many minutes. */
export const TERMINAL_CLAIM_MINUTES = 10;

/**
 * The project's or series' session claim (RM-SessionClaim), one file per project in the workspace's cache. `session` is
 * Claude Code's id; `lastActivity` is the session's last recorded tool use. A claim an earlier board wrote for a session it
 * hosted (`origin: board`) is no claim any more.
 */
export const SessionClaimSchema = z.object({
  project: z.string().min(1),
  origin: z.literal('terminal'),
  session: z.string().min(1).nullable().default(null),
  since: z.string().datetime({ offset: true }),
  lastActivity: z.string().datetime({ offset: true }).optional(),
});
export type SessionClaim = z.infer<typeof SessionClaimSchema>;

/** Whole minutes from `since` to `now`, never negative. */
export function minutesSince(since: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(since)) / 60_000));
}

/** Whether a claim is live: its last activity – else its start – is younger than 10 minutes. Nothing else ends a claim. */
export function claimLive(claim: SessionClaim, now: Date): boolean {
  return minutesSince(claim.lastActivity ?? claim.since, now) < TERMINAL_CLAIM_MINUTES;
}
