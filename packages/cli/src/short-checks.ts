import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listsMeasuredShort, loadDefaults, loadProject, repoRoot, releaseStart, type UploadData } from '@coreslopper/core';
import { SHORT_TARGET_SECONDS, readShortRecord, type ShortProbe } from './release-files.js';
import { loadStatus } from './release-records.js';
import { shortLearningsPath } from './short-learnings.js';
import { loadUploadData, shortVariantsOf } from './upload-text.js';

// The Short rows of `qa` (CMD-CheckRelease, ADR 0066): the opening verdict and the hook of every Short.

export interface ShortCheck {
  name: string;
  result: 'PASS' | 'FAIL' | 'WARN' | 'TODO' | 'N/A';
  evidence: string;
}

const OPENINGS = 'Short openings';
const HOOKS = 'Short hooks';

/** Both Short rows as N/A with one evidence text. */
export function shortRowsNotApplicable(evidence: string): ShortCheck[] {
  return [OPENINGS, HOOKS].map((name) => ({ name, result: 'N/A', evidence }));
}

/** What the Shorts row reads of the upload data: the `shorts_note` (why fewer than three Shorts exist) and the Short variants, each with the Short it varies. */
export interface ShortsUpload {
  note?: string;
  shortVariants: ReadonlyMap<string, string>;
}

/** The note and the Short variants of `review/upload.yaml`; none without readable upload data. */
export async function loadShortsUpload(root: string): Promise<ShortsUpload> {
  try {
    const upload = await loadUploadData(root);
    return { ...(upload.shorts_note ? { note: upload.shorts_note } : {}), shortVariants: shortVariantsOf(upload) };
  } catch {
    return { shortVariants: new Map() };
  }
}

/** `3 Shorts`, or `3 Shorts and 1 variant`: the Short variants are named apart, never counted among the three (ST-143). */
export function shortCountText(names: readonly string[], shortVariants: ReadonlyMap<string, string>): string {
  const variants = names.filter((name) => shortVariants.has(name)).length;
  const originals = names.length - variants;
  return variants ? `${originals} Shorts and ${variants} ${variants === 1 ? 'variant' : 'variants'}` : `${originals} Shorts`;
}

async function targetMax(): Promise<number> {
  try {
    return (await loadDefaults(repoRoot())).shorts.target_seconds.max;
  } catch {
    return SHORT_TARGET_SECONDS.max;
  }
}

/** Whether the workspace's `learnings/shorts.md` lists a measured Short; a missing or unreadable file lists none. */
async function learningsListMeasured(workspace: string | undefined): Promise<boolean> {
  if (!workspace) return false;
  try {
    return listsMeasuredShort(await readFile(shortLearningsPath(workspace), 'utf8'));
  } catch {
    return false;
  }
}

async function openingRow(renders: string, names: string[], shortVariants: ReadonlyMap<string, string>): Promise<ShortCheck> {
  const problems: string[] = [];
  for (const name of names) {
    let record;
    try {
      record = await readShortRecord(renders, name);
    } catch {
      problems.push(`${name}: Short record unreadable; run short again`);
      continue;
    }
    if (!record?.opening) problems.push(`${name}: no opening check; run short-opening`);
    else if (record.opening.verdict === 'SWIPE') problems.push(`${name}: SWIPE – ${record.opening.reason}`);
  }
  return problems.length
    ? { name: OPENINGS, result: 'FAIL', evidence: problems.join('; ') }
    : { name: OPENINGS, result: 'PASS', evidence: `${shortCountText(names, shortVariants)}, all STAY` };
}

/** The span of one lyric line in the project's effective timing; undefined when the project or the line cannot be read. */
async function lineSpan(root: string, id: string): Promise<{ start: number; end: number } | undefined> {
  try {
    const project = await loadProject(root);
    const line = (project.effectiveTiming ?? project.timing)?.lines.find((item) => item.id === id);
    return line ? { start: line.start, end: line.end } : undefined;
  } catch {
    return undefined;
  }
}

type ShortRecordRead = Awaited<ReturnType<typeof readShortRecord>>;

/** Where a cut Short starts and ends, and its frame rate; undefined for a record without a cut. */
const cutOf = (record: ShortRecordRead) =>
  record && 'start' in record ? { start: record.start, end: record.end, fps: record.fps } : undefined;

async function hooksRow(
  root: string,
  renders: string,
  names: string[],
  probe: (path: string) => Omit<ShortProbe, 'name'>,
  videoOf: (name: string) => string,
  workspace: string | undefined,
  upload: UploadData | undefined,
): Promise<ShortCheck> {
  if (!upload) {
    const missing = !existsSync(join(root, 'review', 'upload.yaml'));
    return { name: HOOKS, result: 'WARN', evidence: missing ? 'write review/upload.yaml' : 'review/upload.yaml does not validate; see Upload data' };
  }
  const max = await targetMax();
  const problems: string[] = [];
  const unapplied: string[] = [];
  // A check that cannot be made (no cut, no timing line) warns instead of passing unseen.
  const unchecked: string[] = [];
  const lines = new Map<string, string[]>();
  const records = new Map<string, ShortRecordRead>();
  const measured = await learningsListMeasured(workspace);
  const entryOf = new Map(upload.shorts.map((short) => [short.name, short]));
  const shortVariants = shortVariantsOf(upload);
  for (const name of names) {
    const entry = entryOf.get(name);
    if (!entry?.hook) {
      problems.push(`${name}: no hook in upload.yaml`);
      continue;
    }
    const record = await readShortRecord(renders, name).catch(() => undefined);
    records.set(name, record);
    const startLine = record && 'start_line' in record ? record.start_line : undefined;
    // A Short variant starts a line earlier or a word later: its hook line is its original's, checked below.
    if (!shortVariants.has(name) && entry.hook.line !== startLine) {
      problems.push(`${name}: hook line ${entry.hook.line}, but the Short starts on ${startLine ?? 'none'}`);
    }
    let duration = record && 'duration' in record ? record.duration : undefined;
    if (duration === undefined) {
      try {
        duration = probe(videoOf(name)).duration;
      } catch {
        // no ffprobe: the length cannot be judged here; the Shorts row says so
      }
    }
    if (duration !== undefined && duration > max && !entry.length_reason) {
      problems.push(`${name}: ${Number(duration.toFixed(1))} s is over the ${max} s target; give length_reason`);
    }
    if (measured && !entry.hook.applies) unapplied.push(`${name}: name the past result it applies (hook.applies)`);
    lines.set(entry.hook.line, [...(lines.get(entry.hook.line) ?? []), name]);
  }
  for (const [name, original] of shortVariants) {
    const hook = entryOf.get(name)?.hook;
    if (!names.includes(name) || !hook) continue;
    if (hook.line !== entryOf.get(original)?.hook?.line) problems.push(`${name}: a variant of ${original} must share its hook line`);
    // The window holds the hook line when it overlaps it: a Short variant that starts a word later begins inside the line.
    const cut = cutOf(records.get(name));
    const span = cut ? await lineSpan(root, hook.line) : undefined;
    if (!cut) unchecked.push(`${name}: no cut in its Short record; window and start not checked`);
    else if (!span) unchecked.push(`${name}: hook line ${hook.line} not in the timing; window not checked`);
    else if (!(cut.start < span.end && cut.end > span.start)) problems.push(`${name}: the hook line ${hook.line} is not in its window`);
    const first = cutOf(records.get(original) ?? (await readShortRecord(renders, original).catch(() => undefined)));
    if (cut && !first) unchecked.push(`${name}: no cut of ${original}; start not checked`);
    else if (cut && first && Math.abs(cut.start - first.start) <= 1 / cut.fps + 1e-6) problems.push(`${name} starts where ${original} starts`);
  }
  const related = (a: string, b: string) => shortVariants.get(a) === b || shortVariants.get(b) === a;
  for (const [line, shorts] of lines) {
    shorts.forEach((first, index) => {
      for (const other of shorts.slice(index + 1)) {
        if (!related(first, other)) problems.push(`${first} and ${other} open on the same hook line ${line}`);
      }
    });
  }
  if (problems.length) return { name: HOOKS, result: 'FAIL', evidence: problems.join('; ') };
  if (unchecked.length || unapplied.length) return { name: HOOKS, result: 'WARN', evidence: [...unchecked, ...unapplied].join('; ') };
  return { name: HOOKS, result: 'PASS', evidence: `${shortCountText(names, shortVariants)} on ${lines.size} hook lines` };
}

/**
 * The Short openings and Short hooks rows: N/A without Shorts and once the
 * release has started (a done mark or a live URL; the Shorts stay as posted).
 * With `paths.workspace`, a hook without `applies` warns once `learnings/shorts.md` lists a measured Short.
 */
export async function checkShortRows(
  paths: { root: string; renders: string; workspace?: string },
  names: string[],
  probe: (path: string) => Omit<ShortProbe, 'name'>,
  videoOf: (name: string) => string,
): Promise<ShortCheck[]> {
  if (!names.length) return shortRowsNotApplicable('no Shorts yet');
  if (releaseStart(await loadStatus(paths.root))) return shortRowsNotApplicable('the release has started; the Shorts stay as posted');
  const upload = await loadUploadData(paths.root).catch(() => undefined);
  return [
    await openingRow(paths.renders, names, shortVariantsOf(upload)),
    await hooksRow(paths.root, paths.renders, names, probe, videoOf, paths.workspace, upload),
  ];
}
