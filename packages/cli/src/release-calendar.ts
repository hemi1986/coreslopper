import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { stringify } from 'yaml';
import {
  ProjectConfigSchema,
  ReleaseCalendarSchema,
  ReleaseManifestSchema,
  readJsonFile,
  ValidationError,
  buildCalendar,
  loadReleaseSchedule,
  mainVideoReel,
  releasedPublicly,
  zonedToday,
  readYamlFile,
  writeTextAtomic,
  type CalendarInput,
  type ReleaseCalendar,
  type ReleaseSchedule,
  type ReleaseShape,
  type UploadData,
  kindProfile,
} from '@coreslopper/core';
import { loadStatus, updateStatus } from './release-records.js';
import { shortVariantsOf } from './upload-text.js';

// The project side of the release calendar: where it lives and the other
// projects it must not collide with. Its done marks are release records.

export const calendarPath = (projectRoot: string) => join(projectRoot, 'review', 'calendar.yaml');

export async function loadCalendar(projectRoot: string): Promise<ReleaseCalendar | undefined> {
  const path = calendarPath(projectRoot);
  return existsSync(path) ? readYamlFile(path, ReleaseCalendarSchema) : undefined;
}

/** The project directories beside this one (every project of the workspace). */
export async function siblingProjects(projectRoot: string): Promise<string[]> {
  const parent = dirname(projectRoot);
  const entries = await readdir(parent, { withFileTypes: true }).catch(() => []);
  return entries
    .filter((entry) => entry.isDirectory() && existsSync(join(parent, entry.name, 'project.yaml')))
    .map((entry) => join(parent, entry.name))
    .sort();
}

/**
 * The calendars of every other publicly released project in the workspace, read for the plan of one project. A
 * project with distribution internal or a demo production is no other release: its calendar books no release day and
 * no slot for another project's plan, even when it stays on disk (CMD-PlanReleaseCalendar; ST-040, ST-068). An unreadable calendar is skipped; a project
 * whose `project.yaml` cannot be read counts as public, so a broken file keeps its booking rather than silently
 * freeing a day or a slot.
 */
export async function otherCalendars(projectRoot: string): Promise<ReleaseCalendar[]> {
  const calendars: ReleaseCalendar[] = [];
  for (const dir of await siblingProjects(projectRoot)) {
    if (dir === projectRoot) continue;
    const config = await readYamlFile(join(dir, 'project.yaml'), ProjectConfigSchema).catch(() => undefined);
    if (config && !releasedPublicly(config)) continue;
    const calendar = await loadCalendar(dir).catch(() => undefined);
    if (calendar) calendars.push(calendar);
  }
  return calendars;
}

/** What goes into the calendar, from the upload data and the Shorts on disk. */
export function calendarInput(options: {
  slug: string;
  title: string;
  kind: CalendarInput['kind'];
  /** The release shape; a short episode has no Shorts, community post, main-video Reel or LinkedIn post (ADR 0057). */
  shape: ReleaseShape;
  releaseDate?: string;
  data?: UploadData;
  shorts: string[];
  /** The main video's length: over 180 s it gets no Reel. */
  durationSeconds?: number;
}): CalendarInput {
  const { data } = options;
  // A meme is posted, not announced, and has no main-video Reel, X, LinkedIn, or microsite: it has three platform texts.
  const meme = kindProfile(options.kind).releaseForm === 'meme';
  const shortEpisode = options.shape === 'short-episode';
  // A variant is posted after its original, whatever the file names sort like: the slot days follow this order (ST-143).
  const shortVariants = shortVariantsOf(data);
  const ordered = [...options.shorts.filter((name) => !shortVariants.has(name)), ...options.shorts.filter((name) => shortVariants.has(name))];
  const entryOf = new Map((data?.shorts ?? []).map((entry) => [entry.name, entry]));
  const shorts = (shortEpisode ? [] : ordered).map((name) => {
    const short = entryOf.get(name);
    if (!short) return { name, platforms: ['youtube', 'tiktok', 'instagram'] as CalendarInput['shorts'][number]['platforms'] };
    const platforms: CalendarInput['shorts'][number]['platforms'] = ['youtube'];
    if (short.tiktok || short.platforms.includes('tiktok')) platforms.push('tiktok');
    if (short.instagram) platforms.push('instagram');
    if (short.x) platforms.push('x');
    return { name, platforms };
  });
  return {
    slug: options.slug,
    title: options.title,
    kind: options.kind,
    shape: options.shape,
    releaseDate: options.releaseDate,
    shorts,
    announcement: !meme && Boolean(data?.announcement),
    communityPost: !meme && !shortEpisode && Boolean(data?.main.community_post),
    instagramPost: !meme && !shortEpisode && Boolean(data?.instagram_post) && mainVideoReel(options.durationSeconds),
    x: !meme && Boolean(data?.x),
    linkedin: !meme && !shortEpisode && data?.linkedin?.decision === 'post',
    microsite: !meme && Boolean(data?.microsite),
  };
}

/** Plan (or update) the project's calendar under the workspace schedule and write review/calendar.yaml. */
export async function planCalendar(
  projectRoot: string,
  input: CalendarInput,
  options: { root: string; now: Date; replan?: boolean; schedule?: ReleaseSchedule },
): Promise<ReleaseCalendar> {
  const schedule = options.schedule ?? (await loadReleaseSchedule(options.root));
  const calendar = buildCalendar(input, {
    schedule,
    now: options.now,
    existing: await loadCalendar(projectRoot).catch(() => undefined),
    others: await otherCalendars(projectRoot),
    replan: options.replan,
  });
  const header = '# Release calendar, written by `release`. Times you move here are kept; `calendar --replan` plans again.\n';
  await writeTextAtomic(calendarPath(projectRoot), header + stringify(ReleaseCalendarSchema.parse(calendar)));
  return calendar;
}

/** The vertical version's Short name (the slug) when the release folder holds it, as `release` plans its calendar; else none. */
async function placedVerticalVersion(projectRoot: string, slug: string): Promise<string[]> {
  const { releaseDir } = await import('./release.js');
  const manifestPath = join(releaseDir(projectRoot), 'manifest.json');
  if (!existsSync(manifestPath)) return [];
  const manifest = await readJsonFile(manifestPath, ReleaseManifestSchema).catch(() => undefined);
  const video = `shorts/${slug}-9x16.mp4`;
  return manifest?.files.some((file) => file.kind === 'short' && file.path === video) && existsSync(join(releaseDir(projectRoot), video)) ? [slug] : [];
}

/** `calendar <project>`: plan the calendar alone, from the upload data and the Shorts in renders/shorts/. */
export async function runCalendar(options: {
  projectDir: string;
  root: string;
  replan?: boolean;
  /** Mark every event up to the end of this day (`YYYY-MM-DD` or `today`) as done: for a song that is already out. */
  doneUntil?: string;
  now?: Date;
  log?: (line: string) => void;
}): Promise<ReleaseCalendar> {
  const { loadProject, releaseIdentity, getsReleasePackage, releaseForm } = await import('@coreslopper/core');
  const { listShorts, shortName } = await import('./release-files.js');
  const { loadUploadData, uploadPaths } = await import('./upload-text.js');
  const { songJson } = await import('./release.js');
  const project = await loadProject(options.projectDir);
  // A demo production still plans its own calendar; it only books nothing for another project's plan (ST-068).
  if (!getsReleasePackage(project.config)) {
    throw new ValidationError(`${project.config.slug} is not released publicly (distribution: internal): it gets no release calendar.`);
  }
  const data = existsSync(uploadPaths(project.paths.root).data) ? await loadUploadData(project.paths.root) : undefined;
  const identity = releaseIdentity(project.config, await songJson(project));
  const duration = (project.effectiveTiming ?? project.timing)?.audio.duration;
  const form = releaseForm({ kind: project.config.kind, master: project.config.formats.master, durationSeconds: duration });
  // A horizontal episode up to 3 minutes posts its vertical version instead of its cut Shorts – the one `release` placed, as `release` plans it (ADR 0057).
  const shorts = form.shorts === 'vertical-version' ? await placedVerticalVersion(project.paths.root, project.config.slug) : (await listShorts(project.paths.renders)).map((file) => shortName(file)!).filter(Boolean);
  const calendar = await planCalendar(
    project.paths.root,
    calendarInput({
      slug: project.config.slug,
      title: identity.title,
      kind: project.config.kind,
      shape: form.shape,
      releaseDate: project.config.release?.release_date,
      data,
      shorts,
      durationSeconds: duration,
    }),
    { root: options.root, now: options.now ?? new Date(), replan: options.replan },
  );
  const log = options.log ?? ((line: string) => console.log(line));
  if (options.doneUntil) {
    const now = options.now ?? new Date();
    const until = options.doneUntil === 'today' ? zonedToday(now, calendar.timezone) : options.doneUntil;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until)) throw new ValidationError('--done-until takes YYYY-MM-DD or today');
    const status = await loadStatus(project.paths.root);
    const past = calendar.events.filter((event) => event.at.slice(0, 10) <= until && !status.items[event.id]?.done);
    for (const event of past) await updateStatus(project.paths.root, event.id, { done: true }, now);
    log(`Marked ${past.length} event(s) up to ${until} as done.`);
  }
  log(`Release calendar: ${calendarPath(project.paths.root)}`);
  log(`  Release day ${calendar.release_date}${calendar.proposed ? ' (proposed: set release.release_date in project.yaml to fix it)' : ''}, ${calendar.events.length} events`);
  for (const event of calendar.events) log(`  ${event.at.slice(0, 16).replace('T', ' ')}  ${event.platform.padEnd(11)} ${event.step}${event.item !== 'main' ? ` ${event.item}` : ''}`);
  return calendar;
}
