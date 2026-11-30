import { existsSync } from 'node:fs';
import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { join, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  POST_CREDITS_SCENE_ARTIFACT,
  SUBTITLED_LINE_KINDS,
  ScriptSchema,
  hashObject,
  postCreditsSceneHash,
  writeJsonAtomic,
  writeTextAtomic,
  type Script,
} from '@coreslopper/core';

// ADR 0064: a script line's spoken words moved from `text_de` to `text`, and
// the subtitle setting `de` became `spoken`. This migration renames both in
// every project's files as text, so comments, order and formatting stay. Take
// text hashes are computed from the words, not the field name, so every take
// stays current. A music video's recorded post-credits scene is hashed with
// its key names, so its records move to the renamed scene's hash.

const LEGACY_KEY = /((?:^|[{,])[ \t]*(?:-[ \t]+)*)(["']?)text_de\2([ \t]*:)/gm;
const LEGACY_SETTING = /^(subtitles[ \t]*:[ \t]*)(["']?)de\2([ \t]*(?:#.*)?)$/m;
/** Whether a file holds an old name at all; it decides whether a file the migration cannot read is worth a refusal. */
const LEGACY_HINT = /text_de|subtitles\W{0,8}de\b/;

/** One file the migration rewrote, or would rewrite, relative to the workspace. */
export interface SpokenTextRewrite {
  file: string;
  /** How many `text_de` keys became `text`, or 1 for `subtitles: de` → `spoken`. */
  count: number;
  /** The records of a recorded post-credits scene moved to the renamed scene's hash, relative to the workspace. */
  carried?: string[];
}

export interface SpokenTextMigration {
  root: string;
  dryRun: boolean;
  rewrites: SpokenTextRewrite[];
  /** Files that hold the old names but could not be rewritten safely, with why; they stay as they are. */
  refused: { file: string; reason: string }[];
}

type Renamed = { text: string; count: number } | { reason: string };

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
export function renameSpokenText(text: string): Renamed {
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

/** The top-level `subtitles` of a parsed project.yaml. */
function subtitleSetting(value: unknown): unknown {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>).subtitles : undefined;
}

/**
 * `project.yaml` with `subtitles: de` renamed to `subtitles: spoken`, the
 * line's comment kept. Checked like the script: the parsed result must be the
 * same settings with `spoken` in place of `de`; a `de` the pattern cannot see
 * gives a reason instead.
 */
export function renameSubtitleSetting(text: string): Renamed {
  const before = parsed(text);
  if (!before.ok) return { text, count: 0 };
  if (subtitleSetting(before.value) !== 'de') return { text, count: 0 };
  const next = text.replace(LEGACY_SETTING, (_match, head: string, _quote: string, tail: string) => `${head}spoken${tail}`);
  const after = parsed(next);
  const expected = { ...(before.value as Record<string, unknown>), subtitles: 'spoken' };
  if (next === text || !after.ok || !isDeepStrictEqual(after.value, expected)) {
    return { reason: 'a subtitles: de the migration cannot rewrite as spoken' };
  }
  return { text: next, count: 1 };
}

/** A script as the schema before ADR 0064 parsed it: the words of every spoken and chat line under `text_de`. */
function legacyScene(script: Script): unknown {
  const kinds: readonly string[] = SUBTITLED_LINE_KINDS;
  return {
    ...script,
    scenes: script.scenes.map((scene) => ({
      ...scene,
      lines: scene.lines.map((line) => {
        if (!kinds.includes(line.kind) || !('text' in line)) return line;
        const { text, ...rest } = line;
        return { ...rest, text_de: text };
      }),
    })),
  };
}

function readJson(text: string): Record<string, any> | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The records of a music video's post-credits scene that name the scene
 * before the rename: `post-credits-scene:hash` in state.json and the built
 * track's `meta.scene`. Both were taken from the parsed script with its key
 * names, so a record that equals the old scene's hash moves to the renamed
 * scene's hash: the scene stays recorded and its track current. A record of
 * another scene (an edit the hook never accepted) stays as it is.
 */
async function sceneRecords(projectDir: string, renamed: string): Promise<{ file: string; write: () => Promise<void> }[]> {
  const statePath = join(projectDir, 'state.json');
  if (!existsSync(statePath)) return [];
  const yaml = parsed(renamed);
  const script = yaml.ok ? ScriptSchema.safeParse(yaml.value) : undefined;
  if (!script?.success) return [];
  const before = hashObject(legacyScene(script.data));
  const after = postCreditsSceneHash(script.data);
  const records: { file: string; write: () => Promise<void> }[] = [];
  const timingPath = join(projectDir, 'timing.post-credits.json');
  const timing = existsSync(timingPath) ? readJson(await readFile(timingPath, 'utf8')) : undefined;
  if (timing?.meta?.scene === before) {
    records.push({ file: 'timing.post-credits.json', write: () => writeJsonAtomic(timingPath, { ...timing, meta: { ...timing.meta, scene: after } }) });
  }
  const state = readJson(await readFile(statePath, 'utf8'));
  if (state?.artifacts?.[POST_CREDITS_SCENE_ARTIFACT] === before) {
    records.push({
      file: 'state.json',
      write: () => writeJsonAtomic(statePath, { ...state, artifacts: { ...state.artifacts, [POST_CREDITS_SCENE_ARTIFACT]: after } }),
    });
  }
  return records;
}

/** Why a project file is not read or written in place: a link, or a path outside projects/. Undefined for a plain file inside. */
async function outsideReason(path: string, projectsRoot: string): Promise<string | undefined> {
  if ((await lstat(path)).isSymbolicLink()) return 'a link';
  const real = await realpath(path);
  return real.startsWith(`${await realpath(projectsRoot)}${sep}`) ? undefined : 'it resolves outside projects/';
}

const FILES = [
  ['script.yaml', renameSpokenText],
  ['project.yaml', renameSubtitleSetting],
] as const;

/**
 * Rename `text_de` to `text` in every project's `script.yaml` and
 * `subtitles: de` to `spoken` in every `project.yaml` below `projects/`, and
 * move a recorded post-credits scene's records with it. A second run finds
 * nothing to do. A dry run reports the same plan and writes nothing; `skip`
 * leaves out paths (relative to the workspace) a dry run of `update` would
 * have replaced first. A linked project folder is not entered; a linked file,
 * a file outside projects/ and a file that is not UTF-8 are never written:
 * holding an old name, they are refused.
 */
export async function migrateSpokenText(root: string, options: { dryRun?: boolean; skip?: ReadonlySet<string> } = {}): Promise<SpokenTextMigration> {
  const dryRun = Boolean(options.dryRun);
  const result: SpokenTextMigration = { root, dryRun, rewrites: [], refused: [] };
  const projectsRoot = join(root, 'projects');
  if (!existsSync(projectsRoot)) return result;
  const slugs = (await readdir(projectsRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const slug of slugs) {
    const projectDir = join(projectsRoot, slug);
    for (const [name, rename] of FILES) {
      const path = join(projectDir, name);
      const file = `projects/${slug}/${name}`;
      if (options.skip?.has(file) || !existsSync(path)) continue;
      const bytes = await readFile(path);
      let before: string;
      try {
        before = decoder.decode(bytes);
      } catch {
        if (LEGACY_HINT.test(bytes.toString('latin1'))) result.refused.push({ file, reason: 'it is not UTF-8 text' });
        continue;
      }
      const outcome = rename(before);
      if ('reason' in outcome) {
        result.refused.push({ file, reason: outcome.reason });
        continue;
      }
      if (!outcome.count) continue;
      const outside = await outsideReason(path, projectsRoot);
      if (outside) {
        result.refused.push({ file, reason: outside });
        continue;
      }
      const records = name === 'script.yaml' ? await sceneRecords(projectDir, outcome.text) : [];
      result.rewrites.push({ file, count: outcome.count, ...(records.length ? { carried: records.map((record) => `projects/${slug}/${record.file}`) } : {}) });
      if (dryRun) continue;
      // The records first: a run cut off before the script is written finds the old script and its records again.
      for (const record of records) await record.write();
      await writeTextAtomic(path, outcome.text);
    }
  }
  return result;
}

/** One line per file the migration renamed, or would rename, for `update` and the command. */
export function spokenTextMigrationLines(result: SpokenTextMigration): string[] {
  const verb = result.dryRun ? 'would rename' : 'renamed';
  return result.rewrites.map(({ file, count, carried }) => {
    const what = file.endsWith('project.yaml') ? 'subtitles: de → spoken' : `text_de → text (${count} line${count === 1 ? '' : 's'})`;
    const scene = carried?.length ? `; the post-credits scene stays recorded (${carried.join(', ')})` : '';
    return `${file}: ${verb} ${what}${scene}`;
  });
}

/** Why a file with the old names was left as it is. */
export function refusedSpokenTextLine(refused: SpokenTextMigration['refused'][number]): string {
  return `${refused.file} was left as it is (${refused.reason}); rename text_de to text and subtitles: de to spoken by hand.`;
}

export function printSpokenTextMigration(result: SpokenTextMigration): void {
  const lines = spokenTextMigrationLines(result);
  if (!lines.length && !result.refused.length) console.log('✔ Every script already uses text and every project spoken; nothing to rename.');
  for (const line of lines) console.log(`  ${line}`);
  for (const refused of result.refused) console.error(`  ! ${refusedSpokenTextLine(refused)}`);
  if (result.dryRun && result.rewrites.length) console.log('\nDry run: nothing was written. Run again without --dry-run to rename.');
  if (result.refused.length) process.exitCode = 1;
}
