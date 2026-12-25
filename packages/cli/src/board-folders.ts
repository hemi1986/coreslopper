import { readdirSync, statSync } from 'node:fs';
import { readdir, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';

// The state of the workspace's folders – name, change time and size of every entry – which the live channel compares
// and the board's index is keyed by (ADR 0080). A folder on a local disk is read on every call: that takes
// microseconds. A folder on a network or Windows mount (a media drive linked with `media-link`, seen from WSL) takes a
// millisecond or two per file, so no request waits for it: the last known state answers, and the folder is read
// again in the background – every two seconds while its project is being worked on, about once a minute otherwise.

export interface FolderEntry {
  name: string;
  kind: 'file' | 'folder' | 'other';
  /** Change time and size; a folder's change time tells that an entry came or went. */
  stamp: string;
}

export interface FolderOptions {
  /** How old the state of a slow folder may get while its project is being worked on (default 2 s). */
  hotMs?: number;
  /** The same for a project at rest (default 60 s). */
  coldMs?: number;
  /** How long a project counts as worked on after a change or a visit (default 10 min). */
  hotForMs?: number;
  /** Whether a folder is on a slow mount (tests). */
  isSlow?: (path: string) => Promise<boolean>;
  clock?: () => number;
}

/** File system types whose every call crosses a network or a virtual machine: 9p (WSL's drives), NFS, SMB, FUSE, vboxsf. */
const SLOW_TYPES = new Set([0x01021997, 0x6969, 0x517b, 0xff534d42, 0xfe534d42, 0x65735546, 0x786f4256]);

async function onSlowMount(path: string): Promise<boolean> {
  const info = await statfs(path).catch(() => undefined);
  // The type is a signed 32-bit number on some platforms.
  return info !== undefined && SLOW_TYPES.has(Number(info.type) >>> 0);
}

/** Folders of a slow mount read at the same time, so they never take all of Node's file threads from a request. */
const SLOW_READS = 2;

interface Folder {
  slow: boolean;
  classifiedAt: number;
  entries?: FolderEntry[];
  signature?: string;
  /** When a slow folder is read again; 0 makes the next call wait for it. */
  dueAt: number;
  known: boolean;
  reading?: Promise<void>;
}

const signatureOf = (entries: FolderEntry[] | undefined) => (entries ? entries.map((entry) => `${entry.name}:${entry.stamp}`).join(',') : '-');
const byName = (a: FolderEntry, b: FolderEntry) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
const kindOf = (entry: { isFile(): boolean; isDirectory(): boolean }): FolderEntry['kind'] => (entry.isFile() ? 'file' : entry.isDirectory() ? 'folder' : 'other');
const stampOf = (info: { mtimeMs: number; size: number }, kind: FolderEntry['kind']) => (kind === 'file' ? `${info.mtimeMs}:${info.size}` : String(info.mtimeMs));

function listLocal(path: string): FolderEntry[] | undefined {
  try {
    const entries: FolderEntry[] = [];
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const kind = kindOf(entry);
      // A link is named, not followed: it may lead to a slow mount.
      const info = kind === 'other' ? undefined : statSync(join(path, entry.name), { throwIfNoEntry: false });
      if (kind === 'other' || info) entries.push({ name: entry.name, kind, stamp: info ? stampOf(info, kind) : 'link' });
    }
    return entries.sort(byName);
  } catch {
    return undefined;
  }
}

async function listSlow(path: string): Promise<FolderEntry[] | undefined> {
  const found = await readdir(path, { withFileTypes: true }).catch(() => undefined);
  if (!found) return undefined;
  const entries: FolderEntry[] = [];
  for (const entry of found) {
    if (entry.name.startsWith('.')) continue;
    const kind = kindOf(entry);
    const info = kind === 'other' ? undefined : await stat(join(path, entry.name)).catch(() => undefined);
    if (kind === 'other' || info) entries.push({ name: entry.name, kind, stamp: info ? stampOf(info, kind) : 'link' });
  }
  return entries.sort(byName);
}

export function workspaceFolders(options: FolderOptions = {}) {
  const hotMs = options.hotMs ?? 2000;
  const coldMs = options.coldMs ?? 60_000;
  const hotForMs = options.hotForMs ?? 10 * 60_000;
  const isSlow = options.isSlow ?? onSlowMount;
  const clock = options.clock ?? Date.now;

  /** By project or series folder, then by the path inside it. */
  const owners = new Map<string, Map<string, Folder>>();
  const hotUntil = new Map<string, number>();
  let active = 0;
  const waiting: (() => void)[] = [];

  const heat = (owner: string) => {
    const wasHot = (hotUntil.get(owner) ?? 0) > clock();
    hotUntil.set(owner, clock() + hotForMs);
    if (wasHot) return;
    // Work began: do not sit out the rest of the long pause.
    for (const folder of owners.get(owner)?.values() ?? []) folder.dueAt = Math.min(folder.dueAt, clock() + hotMs);
  };

  const settle = (owner: string, folder: Folder, entries: FolderEntry[] | undefined) => {
    const signature = signatureOf(entries);
    if (folder.known && folder.signature !== signature) heat(owner);
    folder.entries = entries;
    folder.signature = signature;
    folder.known = true;
  };

  const readSlow = (owner: string, folder: Folder, path: string): Promise<void> => {
    folder.reading ??= (async () => {
      if (active >= SLOW_READS) await new Promise<void>((next) => waiting.push(next));
      else active++;
      try {
        settle(owner, folder, await listSlow(path));
        // Spread the projects at rest, so they are not all read in the same second.
        folder.dueAt = clock() + ((hotUntil.get(owner) ?? 0) > clock() ? hotMs : coldMs * (0.75 + Math.random() / 2));
      } finally {
        folder.reading = undefined;
        const next = waiting.shift();
        if (next) next();
        else active--;
      }
    })();
    return folder.reading;
  };

  return {
    /** The entries of `inside` (a path in the project or series folder `owner`), or undefined when there is no such folder. */
    async read(owner: string, inside = ''): Promise<{ entries: FolderEntry[] | undefined; signature: string; slow: boolean }> {
      const path = inside ? join(owner, ...inside.split('/')) : owner;
      let folders = owners.get(owner);
      if (!folders) owners.set(owner, (folders = new Map()));
      let folder = folders.get(inside);
      if (!folder) folders.set(inside, (folder = { slow: false, classifiedAt: -Infinity, dueAt: 0, known: false }));
      // `media-link` can move a folder while the board runs.
      if (clock() - folder.classifiedAt >= coldMs) {
        folder.classifiedAt = clock();
        folder.slow = await isSlow(path);
      }
      if (!folder.slow) settle(owner, folder, listLocal(path));
      else if (!folder.known || folder.dueAt === 0) {
        // A read that began before the change this call waits for does not count.
        if (folder.known && folder.reading) await folder.reading;
        await readSlow(owner, folder, path);
      } else if (clock() >= folder.dueAt) void readSlow(owner, folder, path).catch(() => undefined);
      return { entries: folder.entries, signature: folder.signature!, slow: folder.slow };
    },
    /** The project is being worked on or looked at: its slow folders are read often for a while. */
    heat,
    /** The next call for these projects (all without a list) waits for the slow folders to be read: the user asked, or the board wrote. */
    expire(dirs?: string[]): void {
      for (const [owner, folders] of owners) {
        if (dirs && !dirs.includes(owner)) continue;
        for (const folder of folders.values()) folder.dueAt = 0;
      }
    },
  };
}

export type WorkspaceFolders = ReturnType<typeof workspaceFolders>;
