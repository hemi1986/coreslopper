import { existsSync } from 'node:fs';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';

// ADR 0064: a script line's spoken words moved from `text_de` to `text`, and
// the subtitle setting `de` became `spoken`. This migration renames both in
// every project's files as text, so comments, order and formatting stay. Take
// text hashes are computed from the words, not the field name, so every take
// stays current.

const LEGACY_KEY = /((?:^|[{,])[ \t]*(?:-[ \t]+)*)(["']?)text_de\2([ \t]*:)/gm;
const LEGACY_SETTING = /^(subtitles[ \t]*:[ \t]*)(["']?)de\2([ \t]*(?:#.*)?)$/m;

/** One file the migration rewrote, or would rewrite, relative to the workspace. */
export interface SpokenTextRewrite {
  file: string;
  /** How many `text_de` keys became `text`, or 1 for `subtitles: de` → `spoken`. */
  count: number;
}

export interface SpokenTextMigration {
  root: string;
  dryRun: boolean;
  rewrites: SpokenTextRewrite[];
  /** Files that hold the old names but could not be rewritten safely, with why; they stay as they are. */
  refused: { file: string; reason: string }[];
}

/** The parsed YAML with every `text_de` key renamed to `text`, the way the text rewrite should come out. */
function renamedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(renamedKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key === 'text_de' ? 'text' : key, renamedKeys(item)]));
}

function parsed(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  try {
    return { ok: true, value: parseYaml(text) };
  } catch (error) {
    return { ok: false, reason: (error as Error).message.split('\n')[0]! };
  }
}

/**
 * `script.yaml` with its `text_de` keys renamed to `text`. The rewrite is
 * checked against the parsed file: when the result is not the same script with
 * the keys renamed (a key the pattern cannot see, a line that already has
 * `text`), it gives a reason instead and the file stays as it is.
 */
export function renameSpokenText(text: string): { text: string; count: number } | { reason: string } {
  let count = 0;
  const next = text.replace(LEGACY_KEY, (_match, head: string, quote: string, colon: string) => {
    count += 1;
    return `${head}${quote}text${quote}${colon}`;
  });
  const before = parsed(text);
  if (!before.ok) return count ? { reason: `invalid YAML: ${before.reason}` } : { text, count: 0 };
  const expected = renamedKeys(before.value);
  if (!count) return isDeepStrictEqual(expected, before.value) ? { text, count: 0 } : { reason: 'a text_de key the migration cannot rewrite as text' };
  const after = parsed(next);
  if (!after.ok) return { reason: `the rewrite would not be valid YAML (${after.reason}); a line with both text and text_de?` };
  if (!isDeepStrictEqual(after.value, expected)) return { reason: 'a text_de key the migration cannot rewrite as text' };
  return { text: next, count };
}

/** `project.yaml` with `subtitles: de` renamed to `subtitles: spoken`, the line's comment kept. */
export function renameSubtitleSetting(text: string): { text: string; count: number } {
  const next = text.replace(LEGACY_SETTING, (_match, head: string, _quote: string, tail: string) => `${head}spoken${tail}`);
  return { text: next, count: next === text ? 0 : 1 };
}

/**
 * Rename `text_de` to `text` in every project's `script.yaml` and
 * `subtitles: de` to `spoken` in every `project.yaml` below `projects/`. A
 * second run finds nothing to do. A dry run reports the same plan and writes
 * nothing.
 */
export async function migrateSpokenText(root: string, options: { dryRun?: boolean } = {}): Promise<SpokenTextMigration> {
  const dryRun = Boolean(options.dryRun);
  const result: SpokenTextMigration = { root, dryRun, rewrites: [], refused: [] };
  const projectsRoot = join(root, 'projects');
  if (!existsSync(projectsRoot)) return result;
  const slugs = (await readdir(projectsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => entry.name)
    .sort();
  for (const slug of slugs) {
    for (const [name, rename] of [
      ['script.yaml', renameSpokenText],
      ['project.yaml', renameSubtitleSetting],
    ] as const) {
      const path = join(projectsRoot, slug, name);
      if (!existsSync(path)) continue;
      const before = await readFile(path, 'utf8');
      const file = `projects/${slug}/${name}`;
      const outcome = rename(before);
      if ('reason' in outcome) {
        result.refused.push({ file, reason: outcome.reason });
        continue;
      }
      if (!outcome.count) continue;
      result.rewrites.push({ file, count: outcome.count });
      if (!dryRun) await writeFile(path, outcome.text, 'utf8');
    }
  }
  return result;
}

/** One line per file the migration renamed, or would rename, for `update` and the command. */
export function spokenTextMigrationLines(result: SpokenTextMigration): string[] {
  const verb = result.dryRun ? 'would rename' : 'renamed';
  return result.rewrites.map(({ file, count }) =>
    file.endsWith('project.yaml') ? `${file}: ${verb} subtitles: de → spoken` : `${file}: ${verb} text_de → text (${count} line${count === 1 ? '' : 's'})`,
  );
}

/** Why a file with the old names was left as it is. */
export function refusedSpokenTextLine(refused: SpokenTextMigration['refused'][number]): string {
  return `${refused.file} still has text_de and was left as it is (${refused.reason}); rename it to text by hand.`;
}

export function printSpokenTextMigration(result: SpokenTextMigration): void {
  const lines = spokenTextMigrationLines(result);
  if (!lines.length && !result.refused.length) console.log('✔ Every script already uses text and every project spoken; nothing to rename.');
  for (const line of lines) console.log(`  ${line}`);
  for (const refused of result.refused) console.error(`  ! ${refusedSpokenTextLine(refused)}`);
  if (result.dryRun && result.rewrites.length) console.log('\nDry run: nothing was written. Run again without --dry-run to rename.');
  if (result.refused.length) process.exitCode = 1;
}
