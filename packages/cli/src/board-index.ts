import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { WorkspaceFolders } from './board-folders.js';
import { SLUG, projectDirs } from './workspace-dirs.js';

// The board's index (ADR 0080): what a list shows of a project or series, kept in memory until a file it is made from
// changes. The files stay the only truth: nothing is stored, and a restart builds the index again.

/** The folders of a project or series whose files feed a list; each also tells when an entry in it came or went. */
const LEVELS = ['', 'review', 'review/notes', 'review/progress', 'review/rounds', 'assets', 'assets/review', 'renders', 'renders/release', 'renders/shorts'];
/** Folders read with all below them: the sets' world plates, and the canon's references a series counts. */
const PROJECT_TREES = ['sets'];
const CANON_TREES = ['sets', 'characters', 'props'];
/** What every project's lists read outside its folder. */
const SHARED = ['config', 'library/sounds'];
/** A file no signature covers (deep in assets/, a reference outside the canon's folders) is noticed after this long at the latest. */
const MAX_AGE_MS = 10 * 60_000;
/** Projects built at the same time: few, so other requests are answered in between. */
const BUILDS = 4;

interface Entry {
  signature: string;
  builtAt: number;
  value: Promise<unknown>;
}

export function workspaceIndex(options: { root: string; folders: WorkspaceFolders; clock?: () => number; maxAgeMs?: number }) {
  const { root, folders } = options;
  const clock = options.clock ?? Date.now;
  const maxAgeMs = options.maxAgeMs ?? MAX_AGE_MS;
  const entries = new Map<string, Entry>();

  /** The signature of a folder and all below it. */
  async function tree(owner: string, inside: string): Promise<string> {
    const { entries: found, signature } = await folders.read(owner, inside);
    const parts = [`${inside}|${signature}`];
    for (const entry of found ?? []) {
      if (entry.kind === 'folder') parts.push(await tree(owner, `${inside}/${entry.name}`));
    }
    return parts.join('\n');
  }

  /** The series an episode names: its canon is part of the episode. */
  function seriesOf(dir: string): string | undefined {
    try {
      const slug = /^series:[ \t]*["']?([a-z0-9][a-z0-9-]*)["']?[ \t]*(?:#.*)?$/m.exec(readFileSync(join(dir, 'project.yaml'), 'utf8'))?.[1];
      return slug && SLUG.test(slug) ? join(root, 'projects', slug) : undefined;
    } catch {
      return undefined;
    }
  }

  async function signatureOf(dir: string, trees: string[]): Promise<string> {
    const parts: string[] = [];
    for (const inside of trees) parts.push(await tree(dir, inside));
    for (const level of LEVELS) parts.push(`${level}|${(await folders.read(dir, level)).signature}`);
    return parts.join('\n');
  }

  async function shared(): Promise<string> {
    const parts: string[] = [];
    for (const folder of SHARED) parts.push((await folders.read(root, folder)).signature);
    return parts.join('\n');
  }

  /** A series shows its episodes: which projects name it, and the state of each. */
  async function episodesOf(seriesDir: string): Promise<string> {
    const parts: string[] = [];
    for (const dir of await projectDirs(root)) {
      if (seriesOf(dir) !== seriesDir) continue;
      const file = (name: string) => statSync(join(dir, name), { throwIfNoEntry: false })?.mtimeMs ?? '-';
      parts.push(`${dir}:${(await folders.read(dir)).signature}:${file('project.yaml')}`);
    }
    return parts.join('\n');
  }

  function build(key: string, signature: string, load: () => Promise<unknown>): Promise<unknown> {
    const entry: Entry = { signature, builtAt: clock(), value: load() };
    entries.set(key, entry);
    // A failure is not kept: the next request tries again.
    entry.value.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.value;
  }

  /** `load`'s result for each folder, built only where a file it is made from changed. `what` names the kind of result. */
  async function all<T>(what: string, dirs: string[], load: (dir: string) => Promise<T>, scope: 'project' | 'series' = 'project'): Promise<T[]> {
    const common = await shared();
    const results = new Array<T>(dirs.length);
    let next = 0;
    const work = async () => {
      while (next < dirs.length) {
        const at = next++;
        const dir = dirs[at]!;
        const key = `${what}\n${dir}`;
        // Taken before the build, so a change while it runs is a new signature afterwards.
        const series = scope === 'project' ? seriesOf(dir) : undefined;
        const related = scope === 'series' ? await episodesOf(dir) : series ? `${(await folders.read(series)).signature}\n${await tree(series, 'sets')}` : '';
        const signature = [common, await signatureOf(dir, scope === 'series' ? CANON_TREES : PROJECT_TREES), related].join('\n\n');
        const kept = entries.get(key);
        if (kept?.signature === signature) {
          results[at] = (await kept.value) as T;
          if (clock() - kept.builtAt > maxAgeMs && entries.get(key) === kept) {
            kept.builtAt = clock();
            // Too old to trust for ever, good enough for now: built again behind the answer.
            void load(dir).then((value) => { if (entries.get(key) === kept) kept.value = Promise.resolve(value); }, () => undefined);
          }
        } else results[at] = (await build(key, signature, () => load(dir))) as T;
      }
    };
    await Promise.all(Array.from({ length: Math.min(BUILDS, dirs.length) }, work));
    // A project that went away leaves nothing behind.
    const present = new Set(dirs.map((dir) => `${what}\n${dir}`));
    for (const key of entries.keys()) if (key.startsWith(`${what}\n`) && !present.has(key)) entries.delete(key);
    return results;
  }

  return { all };
}

export type WorkspaceIndex = ReturnType<typeof workspaceIndex>;
