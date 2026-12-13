import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { SESSIONS_LISTED, sessionId, writeJsonAtomic, type AgentEndReason } from '@coreslopper/core';

// The project's last hosted sessions (ST-174, "Earlier sessions"): for each project or series an index of the last `SESSIONS_LISTED`
// sessions that ended, newest end first, and each one's conversation – `<folder>/<slug>.json` and `<folder>/<slug>/<session id>.json`,
// in the workspace's cache, never committed. The host keeps a session when its process has closed (`keep`), the panel lists them
// (`list`) and opens one (`open`); a resume reads the conversation it continues from it too. The module knows no more of a session
// than the fields it lists; the conversation is whatever the host stored.

/** The fields of an ended session's view that the history lists. */
export interface HistoryView {
  state: string;
  since: string;
  session: string | null;
  endedAt?: string;
  endReason?: AgentEndReason;
  endText?: string;
  endCode?: number;
  endSignal?: string;
  endLogin?: true;
  firstMessage?: string;
}

/** One of a project's last hosted sessions, as "Earlier sessions" lists it: when and why it ended, and how it began. */
export interface SessionSummary {
  session: string;
  since: string;
  endedAt: string;
  endReason: AgentEndReason;
  endText: string;
  endCode?: number;
  endSignal?: string;
  endLogin?: true;
  firstMessage?: string;
}

/** Whether Claude Code's session id is safe to name a file with (it is a UUID; anything else is not kept). */
export function nameableSession(session: string | null | undefined): session is string {
  try {
    return typeof session === 'string' && sessionId(session) === session;
  } catch {
    return false;
  }
}

/** The history under `folder`, the cache folder of the agent sessions; its files are in `history/` there. */
export function sessionHistory(folder: string, endText: (reason: AgentEndReason) => string) {
  const dir = join(folder, 'history');
  const indexPath = (slug: string) => join(dir, `${slug}.json`);
  const viewPath = (slug: string, session: string) => join(dir, slug, `${session}.json`);

  async function readIndex(slug: string): Promise<SessionSummary[]> {
    try {
      const parsed = JSON.parse(await readFile(indexPath(slug), 'utf8')) as { sessions?: unknown };
      return (Array.isArray(parsed.sessions) ? parsed.sessions : []).filter(
        (entry): entry is SessionSummary => typeof entry === 'object' && entry !== null && nameableSession((entry as SessionSummary).session) && typeof (entry as SessionSummary).endedAt === 'string',
      );
    } catch {
      return [];
    }
  }

  return {
    /**
     * Keep an ended session of `slug`: its conversation and a line for the list. The same session kept again replaces its earlier entry;
     * the oldest beyond the limit goes. A session that did not end, or has no id Claude Code could have given, is not kept.
     */
    async keep(slug: string, view: HistoryView): Promise<void> {
      const { session, endedAt, endReason } = view;
      if (!nameableSession(session) || view.state !== 'ended' || !endedAt || !endReason) return;
      const summary: SessionSummary = {
        session,
        since: view.since,
        endedAt,
        endReason,
        endText: view.endText ?? endText(endReason),
        ...(view.endCode === undefined ? {} : { endCode: view.endCode }),
        ...(view.endSignal === undefined ? {} : { endSignal: view.endSignal }),
        ...(view.endLogin ? { endLogin: true as const } : {}),
        ...(view.firstMessage === undefined ? {} : { firstMessage: view.firstMessage }),
      };
      const all = [summary, ...(await readIndex(slug)).filter((entry) => entry.session !== session)].sort((a, b) => Date.parse(b.endedAt) - Date.parse(a.endedAt));
      const kept = all.slice(0, SESSIONS_LISTED);
      if (kept.includes(summary)) {
        await mkdir(join(dir, slug), { recursive: true });
        await writeJsonAtomic(viewPath(slug, session), view);
      }
      await writeJsonAtomic(indexPath(slug), { sessions: kept });
      for (const gone of all.slice(SESSIONS_LISTED)) await rm(viewPath(slug, gone.session), { force: true });
    },

    /** The last sessions of `slug`, newest end first. */
    list: readIndex,

    /** One of them, as it was kept; none for an id that is not among the last ones. */
    async open<V>(slug: string, session: string): Promise<V | null> {
      if (!nameableSession(session)) return null;
      try {
        return JSON.parse(await readFile(viewPath(slug, session), 'utf8')) as V;
      } catch {
        return null;
      }
    },
  };
}
