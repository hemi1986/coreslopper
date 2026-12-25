import { watch as fsWatch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import type { ServerResponse } from 'node:http';
import { workspaceFolders, type WorkspaceFolders } from './board-folders.js';
import { SLUG, projectDirs, seriesDirs } from './workspace-dirs.js';
import { json } from './board-http.js';

// POL-AnnounceBoardChanges (ADR 0069, ST-166): the board tells its open pages what changed over one server-sent
// event stream, `GET /api/events`. The board owns no state, so it watches the files its views are derived from:
// a project's or series' pipeline state, generation queue, review files and renders. An event names the kind and
// the project and nothing else; the page fetches through the routes it already uses. File events do not arrive on
// every mount (a Windows drive under WSL, a bind mount of the board container), so the change times of the same
// files are also compared on a timer, and a change within a window of one debounce is one event.

/**
 * What changed in a project or series: its pipeline state, generation queue, review files, renders, the progress of
 * a running render (its own kind: it changes every few seconds and adds nothing to watch yet), its agent session
 * (the claim file of the workspace's cache, ST-168), or the conversation of that session (ST-169): the conversation is
 * its own kind because it changes with every piece of the agent's text, while the session starts and ends.
 */
export type LiveKind = 'state' | 'queue' | 'review' | 'renders' | 'progress' | 'session' | 'conversation';

export interface LiveEvent {
  kind: LiveKind;
  /** The slug of the project or series. */
  project: string;
}

export interface LiveOptions {
  root: string;
  /** The state of the workspace's folders, shared with the board's index. */
  folders?: WorkspaceFolders;
  /** How often the change times are compared when no file event arrives; at most 2 s (default 1 s). */
  pollMs?: number;
  /** Changes within this window of the first one are one event (default 500 ms). */
  debounceMs?: number;
  /** How often a comment keeps an idle stream from looking dead (default 20 s). */
  heartbeatMs?: number;
  /** The file watcher (tests); `false` leaves only the comparison of change times. */
  watch?: ((path: string, onChange: () => void) => { close(): void }) | false;
}

/** Where each kind lives, relative to the project or series folder. A dot file (a lock, a temporary file) never counts. */
const WATCHED: { kind: LiveKind; dir: string; only?: string[] }[] = [
  { kind: 'state', dir: '', only: ['state.json'] },
  { kind: 'queue', dir: 'assets', only: ['queue.json'] },
  { kind: 'queue', dir: 'assets/review', only: ['verdicts.jsonl'] },
  { kind: 'review', dir: 'review' },
  { kind: 'review', dir: 'review/questions' },
  { kind: 'review', dir: 'review/notes' },
  { kind: 'review', dir: 'review/rounds' },
  { kind: 'review', dir: 'review/reports' },
  { kind: 'renders', dir: 'renders' },
  { kind: 'progress', dir: 'review/progress' },
];

const SLASH = /\//g;

/** Where the board keeps the claims and conversations of agent sessions, relative to the workspace root: `<slug>.json`, `<slug>.conversation.json`. */
const SESSIONS = ['.cache', 'agent-sessions'];
const CONVERSATION_FILE = '.conversation.json';

/** One signature per kind and project: the name, change time and size of every watched file. */
interface Scan {
  signatures: Map<string, string>;
  /** The folders that exist and are worth a file watcher. */
  folders: Set<string>;
}

/** The files of a folder that count for a view, or undefined without the folder; `slow` when it is on a slow mount. */
async function listFolder(folders: WorkspaceFolders, owner: string, inside: string, only: string[] | undefined): Promise<{ lines: string[]; slow: boolean } | undefined> {
  const { entries, slow } = await folders.read(owner, inside);
  if (!entries) return undefined;
  return { lines: entries.filter((entry) => entry.kind === 'file' && (!only || only.includes(entry.name))).map((entry) => `${entry.name}:${entry.stamp}`), slow };
}

async function scan(root: string, state: WorkspaceFolders): Promise<Scan> {
  const signatures = new Map<string, string>();
  const folders = new Set<string>([join(root, 'projects')]);
  const dirs = [...(await projectDirs(root)), ...(await seriesDirs(root))];
  for (const dir of dirs) {
    const slug = dir.split(/[\\/]/).at(-1)!;
    if (!SLUG.test(slug)) continue;
    const parts = new Map<LiveKind, string[]>();
    for (const watched of WATCHED) {
      const path = watched.dir ? join(dir, ...watched.dir.split('/')) : dir;
      const listed = await listFolder(state, dir, watched.dir, watched.only);
      if (listed === undefined) continue;
      // File events do not arrive from a slow mount, and opening a watcher there is slow too.
      if (!listed.slow) folders.add(path);
      parts.set(watched.kind, [...(parts.get(watched.kind) ?? []), `${watched.dir.replace(SLASH, '>')}|${listed.lines.join(',')}`]);
    }
    // A project that appeared or went away changes every kind: its keys are new or gone.
    for (const kind of ['state', 'queue', 'review', 'renders', 'progress'] as const) signatures.set(`${kind}\n${slug}`, (parts.get(kind) ?? []).join(';') || '-');
  }
  // The agent sessions' files are in the workspace's cache, one pair per project or series.
  const sessions = join(root, ...SESSIONS);
  const listed = await listFolder(state, root, SESSIONS.join('/'), undefined);
  if (listed !== undefined) {
    folders.add(sessions);
    const bySlug = new Map<string, string[]>();
    for (const line of listed.lines) {
      const name = line.split(':')[0]!;
      // An atomic write's temporary file is no change of its own: the renamed file is.
      if (name.includes('.tmp-')) continue;
      const kind = name.endsWith(CONVERSATION_FILE) ? 'conversation' : 'session';
      const slug = name.split('.')[0]!;
      if (SLUG.test(slug)) bySlug.set(`${kind}\n${slug}`, [...(bySlug.get(`${kind}\n${slug}`) ?? []), line]);
    }
    for (const [key, lines] of bySlug) signatures.set(key, lines.join(','));
  }
  return { signatures, folders };
}

/** The changes between two scans: every kind of every project whose signature differs, appeared, or vanished. */
export function liveChanges(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>): LiveEvent[] {
  const changed = new Map<string, LiveEvent>();
  const note = (key: string) => {
    const [kind, project] = key.split('\n') as [LiveKind, string];
    changed.set(key, { kind, project });
  };
  for (const [key, signature] of after) if (before.get(key) !== signature) note(key);
  for (const key of before.keys()) if (!after.has(key)) note(key);
  return [...changed.values()];
}

/** The server-sent event stream and the watching behind it, started by the first page and stopped by the last. */
export function liveChannel(options: LiveOptions) {
  const { root } = options;
  const folders = options.folders ?? workspaceFolders();
  const pollMs = Math.min(options.pollMs ?? 1000, 2000);
  const debounceMs = options.debounceMs ?? 500;
  const heartbeatMs = options.heartbeatMs ?? 20_000;
  const watcher = options.watch === false ? undefined : (options.watch ?? defaultWatch);

  const clients = new Set<ServerResponse>();
  let running: Promise<void> | undefined;
  let before: Map<string, string> | undefined;
  const watchers = new Map<string, { close(): void }>();
  const pending = new Map<string, LiveEvent>();
  let poll: NodeJS.Timeout | undefined;
  let heartbeat: NodeJS.Timeout | undefined;
  let flush: NodeJS.Timeout | undefined;
  let scanning = false;
  let again = false;
  let epoch = 0;

  const send = (chunk: string) => {
    for (const client of clients) {
      try {
        client.write(chunk);
      } catch {
        clients.delete(client);
      }
    }
  };

  const syncWatchers = (folders: Set<string>) => {
    if (!watcher) return;
    for (const [folder, handle] of watchers) {
      if (folders.has(folder)) continue;
      handle.close();
      watchers.delete(folder);
    }
    for (const folder of folders) {
      if (watchers.has(folder)) continue;
      try {
        watchers.set(folder, watcher(folder, () => void check()));
      } catch {
        // No file watcher for this folder (the limit of watches, a mount): the comparison of change times covers it.
      }
    }
  };

  /** Compare the change times with the last scan; what differs waits for the end of the debounce window. */
  async function check(): Promise<void> {
    if (!before) return;
    if (scanning) {
      again = true;
      return;
    }
    scanning = true;
    const round = epoch;
    try {
      do {
        again = false;
        const next = await scan(root, folders).catch(() => undefined);
        if (round !== epoch || !before || !next) return;
        for (const event of liveChanges(before, next.signatures)) pending.set(`${event.kind}\n${event.project}`, event);
        before = next.signatures;
        syncWatchers(next.folders);
        if (pending.size && !flush) {
          flush = setTimeout(() => {
            flush = undefined;
            const events = [...pending.values()];
            pending.clear();
            send(events.map((event) => `event: change\ndata: ${JSON.stringify(event)}\n\n`).join(''));
          }, debounceMs);
          flush.unref();
        }
      } while (again);
    } finally {
      scanning = false;
    }
  }

  function start(): Promise<void> {
    running ??= (async () => {
      const round = ++epoch;
      const first = await scan(root, folders);
      if (round !== epoch) return;
      before = first.signatures;
      syncWatchers(first.folders);
      poll = setInterval(() => void check(), pollMs);
      poll.unref();
      heartbeat = setInterval(() => send(': ping\n\n'), heartbeatMs);
      heartbeat.unref();
    })();
    return running;
  }

  function stop(): void {
    epoch++;
    running = undefined;
    before = undefined;
    pending.clear();
    if (poll) clearInterval(poll);
    if (heartbeat) clearInterval(heartbeat);
    if (flush) clearTimeout(flush);
    poll = heartbeat = flush = undefined;
    for (const handle of watchers.values()) handle.close();
    watchers.clear();
  }

  return {
    /** Whether `path` is the stream's address. */
    matches: (path: string) => path === '/api/events',
    /** Answer `GET /api/events` with the stream; a request the board does not trust gets 403 and no stream. */
    async handle(res: ServerResponse, refused: string | undefined): Promise<void> {
      if (refused) return json(res, { error: refused }, 403);
      // The page may go away while the first scan runs: the listener is there before the first await, and the
      // response is counted at once, so a second page that joins meanwhile is not left without watching.
      let left = false;
      const leave = () => {
        if (left) return;
        left = true;
        clients.delete(res);
        if (!clients.size) stop();
      };
      // The response closes when the page goes away; the request's own 'close' does not mean that on current Node.
      res.on('close', leave);
      clients.add(res);
      await start();
      if (left || res.destroyed || res.writableEnded) return leave();
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      });
      res.write(': connected\n\n');
    },
    /** End every stream and stop watching (the board is stopping). */
    close(): void {
      for (const client of clients) client.end();
      clients.clear();
      stop();
    },
    /** How many pages hold a stream open. */
    get clients(): number {
      return clients.size;
    },
  };
}

function defaultWatch(path: string, onChange: () => void): FSWatcher {
  const handle = fsWatch(path, { persistent: false }, onChange);
  // A folder that went away ends its watcher; the next comparison of change times finds the folder gone.
  handle.on('error', () => handle.close());
  return handle;
}

export type LiveChannel = ReturnType<typeof liveChannel>;
