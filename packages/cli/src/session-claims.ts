import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SessionClaimSchema, claimLive, type SessionClaim } from '@coreslopper/core';

// Which terminal session works on a project or series (RM-SessionClaim, ADR 0081). The workspace's session hook
// (`workspace/.claude/hooks/session-claim.mjs`, CMD-RecordTerminalActivity) writes one claim file per project; the board
// only reads it and shows it beside the next action and in the agent panel.

/** The folder of the claims, relative to the workspace root. */
export const SESSION_CLAIMS = '.cache/agent-sessions';

/** The live claim as the page shows it: since when the session works on the project, and its last recorded tool use. */
export type ShownClaim = Pick<SessionClaim, 'since' | 'lastActivity'>;

/** The live claim of a project or series, or null: no claim, one that lapsed, or a file that is no terminal claim. */
export async function liveClaim(root: string, slug: string, now: Date): Promise<ShownClaim | null> {
  let stored: unknown;
  try {
    stored = JSON.parse(await readFile(join(root, SESSION_CLAIMS, `${slug}.json`), 'utf8'));
  } catch {
    return null;
  }
  const claim = SessionClaimSchema.safeParse(stored);
  if (!claim.success || !claimLive(claim.data, now)) return null;
  const { since, lastActivity } = claim.data;
  return { since, ...(lastActivity === undefined ? {} : { lastActivity }) };
}
