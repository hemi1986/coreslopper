import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';
import {
  MEASUREMENT_POINTS,
  ProjectConfigSchema,
  UploadShortHookSchema,
  loadProject,
  readYamlFile,
  renderShortLearnings,
  writeTextAtomic,
  type LearnedMeasurement,
  type LearnedShort,
  type MeasuredPlatform,
  type ShortMeasurements,
} from '@coreslopper/core';
import { withFileLock } from './file-lock.js';
import { loadCalendar } from './release-calendar.js';
import { readShortRecord } from './release-files.js';
import { loadShortMeasurements, shortMeasurementsPath, shortNote } from './short-measurements.js';
import { uploadPaths } from './upload-text.js';

// RM-ShortLearnings (ADR 0066): `learnings/shorts.md` at the workspace root, generated whole from the records of every
// project, never edited by hand. Every saved measurement and `short-learnings` write it; the same records give the
// same bytes. The workspace owns the folder: `update` leaves it alone.

export const shortLearningsPath = (root: string) => join(resolve(root), 'learnings', 'shorts.md');

export interface ShortLearningsResult {
  path: string;
  /** How many measured Shorts the file lists. */
  shorts: number;
  /** Projects left out because their numbers file does not read, each with the reason. */
  skipped: string[];
}

/** The Shorts of one project's numbers file: `short:<name>:<platform>` keys, grouped by Short name. */
function measuredNames(measurements: ShortMeasurements): Map<string, LearnedMeasurement[]> {
  const byName = new Map<string, LearnedMeasurement[]>();
  for (const [id, points] of Object.entries(measurements.measurements)) {
    const match = /^short:(.+):(youtube|tiktok|instagram)$/.exec(id);
    if (!match) continue;
    const [, name = '', platform = ''] = match;
    for (const point of MEASUREMENT_POINTS) {
      const measurement = points[point];
      if (!measurement) continue;
      const list = byName.get(name) ?? [];
      list.push({ platform: platform as MeasuredPlatform, point, hours: measurement.hours_after_post, numbers: measurement.numbers });
      byName.set(name, list);
    }
  }
  return byName;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The Short entries of `review/upload.yaml`, read one by one: a part that does not validate leaves the rest readable. */
async function uploadEntries(projectDir: string): Promise<Map<string, Record<string, unknown>> | undefined> {
  const path = uploadPaths(projectDir).data;
  if (!existsSync(path)) return undefined;
  try {
    const data: unknown = parse(await readFile(path, 'utf8'));
    const shorts = isRecord(data) && Array.isArray(data.shorts) ? data.shorts : [];
    return new Map(shorts.flatMap((entry): [string, Record<string, unknown>][] => (isRecord(entry) && typeof entry.name === 'string' ? [[entry.name, entry]] : [])));
  } catch {
    return undefined;
  }
}

/** One project's measured Shorts, with what the other records of the project add. */
async function projectShorts(projectDir: string, slug: string): Promise<LearnedShort[]> {
  const measurements = await loadShortMeasurements(projectDir);
  const names = measuredNames(measurements);
  if (names.size === 0) return [];
  const config = await readYamlFile(join(projectDir, 'project.yaml'), ProjectConfigSchema).catch(() => undefined);
  const calendar = await loadCalendar(projectDir).catch(() => undefined);
  const uploads = await uploadEntries(projectDir);
  const loaded = await loadProject(projectDir).catch(() => undefined);
  const timing = loaded?.effectiveTiming ?? loaded?.timing;
  const shorts: LearnedShort[] = [];
  for (const [name, list] of names) {
    const record = await readShortRecord(join(projectDir, 'renders'), name).catch(() => undefined);
    const entry = uploads?.get(name);
    const hook = entry ? UploadShortHookSchema.safeParse(entry.hook) : undefined;
    // The earliest post of the Short that has a measurement.
    const posts = [...new Set(list.map((item) => item.platform))]
      .map((platform) => calendar?.events.find((event) => event.id === `short:${name}:${platform}`)?.at)
      .filter((at): at is string => at !== undefined)
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    const cut = record && 'loop' in record ? record : undefined;
    const note = shortNote(measurements, name);
    shorts.push({
      projectSlug: slug,
      projectTitle: config?.title ?? slug,
      name,
      measurements: list,
      ...(posts[0] ? { postedAt: posts[0] } : {}),
      ...(cut ? { length: cut.duration, loop: cut.loop, opener: cut.opener ?? null } : {}),
      ...(entry ? { variantOf: typeof entry.variant_of === 'string' && entry.variant_of ? entry.variant_of : null } : {}),
      ...(hook?.success ? { frame0: hook.data.frame0, whyStop: hook.data.why_stop, ...(hook.data.applies ? { applied: hook.data.applies } : {}) } : {}),
      ...(hook?.success && timing ? lineText(timing.lines, hook.data.line) : {}),
      ...(record?.opening ? { stopper: record.opening.stopper, firstLine: record.opening.first_line } : {}),
      ...(note ? { note } : {}),
    });
  }
  return shorts;
}

const lineText = (lines: { id: string; text: string }[], id: string): { hookLine?: string } => {
  const text = lines.find((line) => line.id === id)?.text;
  return text ? { hookLine: text } : {};
};

/** The text of `learnings/shorts.md` for the workspace at `root`; a project whose numbers do not read is named in `skipped`. */
export async function buildShortLearnings(root: string): Promise<{ text: string; shorts: number; skipped: string[] }> {
  const projects = join(resolve(root), 'projects');
  const entries = await readdir(projects, { withFileTypes: true }).catch(() => []);
  const shorts: LearnedShort[] = [];
  const skipped: string[] = [];
  for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const dir = join(projects, entry.name);
    if (!existsSync(shortMeasurementsPath(dir))) continue;
    try {
      shorts.push(...(await projectShorts(dir, entry.name)));
    } catch (error) {
      skipped.push(`${entry.name}: ${(error as Error).message}`);
    }
  }
  return { text: renderShortLearnings(shorts), shorts: shorts.length, skipped };
}

/** Write `learnings/shorts.md` whole: atomic, under one lock, because every project's save writes the same file. */
export async function writeShortLearnings(root: string): Promise<ShortLearningsResult> {
  const path = shortLearningsPath(root);
  return withFileLock(join(resolve(root), 'learnings', '.shorts.lock'), async () => {
    const { text, shorts, skipped } = await buildShortLearnings(root);
    await writeTextAtomic(path, text);
    return { path, shorts, skipped };
  });
}
