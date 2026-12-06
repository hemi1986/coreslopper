import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listsMeasuredShort, loadDefaults, repoRoot, releaseStart, type UploadData } from '@coreslopper/core';
import { SHORT_TARGET_SECONDS, readShortRecord, type ShortProbe } from './release-files.js';
import { loadStatus } from './release-records.js';
import { shortLearningsPath } from './short-learnings.js';
import { loadUploadData } from './upload-text.js';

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

/** The `shorts_note` of the upload data: why fewer than three Shorts exist. Undefined without upload data. */
export async function loadShortsNote(root: string): Promise<string | undefined> {
  try {
    return (await loadUploadData(root)).shorts_note;
  } catch {
    return undefined;
  }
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

async function openingRow(renders: string, names: string[]): Promise<ShortCheck> {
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
    : { name: OPENINGS, result: 'PASS', evidence: `${names.length} Shorts, all STAY` };
}

async function hooksRow(
  root: string,
  renders: string,
  names: string[],
  probe: (path: string) => Omit<ShortProbe, 'name'>,
  videoOf: (name: string) => string,
  workspace: string | undefined,
): Promise<ShortCheck> {
  let upload: UploadData;
  try {
    upload = await loadUploadData(root);
  } catch {
    const missing = !existsSync(join(root, 'review', 'upload.yaml'));
    return { name: HOOKS, result: 'WARN', evidence: missing ? 'write review/upload.yaml' : 'review/upload.yaml does not validate; see Upload data' };
  }
  const max = await targetMax();
  const problems: string[] = [];
  const unapplied: string[] = [];
  const lines = new Map<string, string[]>();
  const measured = await learningsListMeasured(workspace);
  for (const name of names) {
    const entry = upload.shorts.find((short) => short.name === name);
    if (!entry?.hook) {
      problems.push(`${name}: no hook in upload.yaml`);
      continue;
    }
    const record = await readShortRecord(renders, name).catch(() => undefined);
    const startLine = record && 'start_line' in record ? record.start_line : undefined;
    if (entry.hook.line !== startLine) {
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
  for (const [line, shorts] of lines) {
    for (const other of shorts.slice(1)) problems.push(`${shorts[0]} and ${other} open on the same hook line ${line}`);
  }
  if (problems.length) return { name: HOOKS, result: 'FAIL', evidence: problems.join('; ') };
  if (unapplied.length) return { name: HOOKS, result: 'WARN', evidence: unapplied.join('; ') };
  return { name: HOOKS, result: 'PASS', evidence: `${names.length} Shorts on ${lines.size} hook lines` };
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
  return [await openingRow(paths.renders, names), await hooksRow(paths.root, paths.renders, names, probe, videoOf, paths.workspace)];
}
