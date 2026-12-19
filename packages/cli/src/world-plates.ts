import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readlinkSync, readdirSync, statSync } from 'node:fs';
import { copyFile, cp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import {
  ProjectConfigSchema,
  SeriesSchema,
  SetBibleSchema,
  ValidationError,
  WORLD_PLATES_VIEWER,
  WorldPlatesRecordSchema,
  isMeridianName,
  isSetWorldPath,
  loadDefaults,
  plateSizeOf,
  projectPaths,
  readYamlFile,
  worldPlateImagePath,
  worldPlatesRecordPath,
  writeJsonAtomic,
  type Format,
  type SetDefinition,
  type WorldPlateCredit,
  type WorldPlatesRecord,
} from '@coreslopper/core';
import { callMeridian, findMeridian, meridianStatus, type RunProcess } from './meridian.js';

/**
 * CMD-RenderWorldPlates for a project (ST-256): lets Meridian build the set worlds of the project's set bible and
 * render one still for every plate with a plate view. No provider is called and nothing is spent. A refusal renders
 * nothing and leaves earlier plates, their record and the set bible as they were.
 */

export interface WorldPlatesDeps {
  run?: RunProcess;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  log?: (line: string) => void;
}

export interface RenderedSetPlates {
  set: string;
  /** The plates rendered, each with its image relative to the project or canon. */
  plates: { id: string; ref: string }[];
  /** The plates of the set that were current and not rendered again. */
  current: string[];
  width: number;
  height: number;
}

export type WorldPlatesResult =
  /** EVT-WorldPlatesRendered: one entry per set that was rendered; `current` counts the plates left as they were. */
  | { kind: 'rendered'; sets: RenderedSetPlates[]; current: number; viewer?: string }
  /** EVT-WorldPlatesPlanned: Meridian solved the sets and every plate view; nothing was rendered or recorded. */
  | { kind: 'planned'; sets: { set: string; plates: string[] }[]; viewer?: string }
  /** Every plate is current: Meridian was not called. */
  | { kind: 'current'; plates: number }
  /** No set names a set world and has a plate with a plate view: nothing to render, nothing refused. */
  | { kind: 'nothing' };

export interface WorldPlatesOptions {
  /** Limit the run to this set. */
  set?: string;
  /** Let Meridian solve the sets and every plate view and write the plan viewer; render nothing. */
  plan?: boolean;
}

/** What a run reads and writes: a project or a series canon. */
interface Target {
  /** The folder with `sets/` and the plates; the plan viewer goes to `review/worlds/` in it. */
  folder: string;
  /** The set bible. */
  sets: string;
  master: Format;
  slug: string;
}

/** One plate of a run: the shot Meridian is asked for and the file its still is rendered to. */
interface PlatePlan {
  set: SetDefinition;
  plate: SetDefinition['plates'][number];
  view: Record<string, unknown>;
  shot: string;
  image: string;
  /** Rendered in this run; a current plate is only staged, so the plan viewer shows every plate view. */
  render: boolean;
}

const REFUSED = 'world plates is refused, nothing was rendered';

/** Folder names Meridian's own caches use inside a set folder; the hash and the copy leave it out. */
const CACHE_FOLDER = '.meridian';

function refusal(lines: string[]): ValidationError {
  return new ValidationError(REFUSED, lines);
}

/** The files of a set world as `[posix path, absolute path]`, sorted, without `.meridian/` at its root. */
function worldFiles(folder: string): [string, string][] {
  const files: [string, string][] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const name = relative(folder, path).split(sep).join('/');
      if (name === CACHE_FOLDER) continue;
      if (entry.isDirectory()) walk(path);
      else files.push([name, path]);
    }
  };
  walk(folder);
  return files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The hash of a set world: every file of its folder, by name and content, but not `.meridian/` (a link by its target). */
export function hashSetWorld(folder: string): string {
  const hash = createHash('sha256');
  for (const [name, path] of worldFiles(folder)) {
    const link = lstatSync(path).isSymbolicLink();
    const content = createHash('sha256').update(link ? Buffer.from(readlinkSync(path)) : readFileSync(path)).digest('hex');
    hash.update(`${name}\0${link ? 'link' : 'file'}\0${content}\n`);
  }
  return hash.digest('hex');
}

/** Width and height of a PNG from its header, or undefined when the file is no PNG. */
export function pngSize(file: string): { width: number; height: number } | undefined {
  let header: Buffer;
  try {
    header = readFileSync(file).subarray(0, 24);
  } catch {
    return undefined;
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (header.length < 24 || !header.subarray(0, 8).equals(signature) || header.subarray(12, 16).toString('latin1') !== 'IHDR') return undefined;
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) };
}

/** Moves a file into place by rename; across file systems it is copied beside its destination first. */
export async function installFile(source: string, destination: string): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  try {
    await rename(source, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    const staged = `${destination}.tmp-${process.pid}`;
    await copyFile(source, staged);
    await rename(staged, destination);
    await rm(source, { force: true });
  }
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** The credits of a `references --json` answer: its references of role texture, mesh or plate (F16). */
export function creditsOf(data: Record<string, unknown>): WorldPlateCredit[] {
  const list = data.references ?? data.assets;
  const entries: [string | undefined, unknown][] = Array.isArray(list)
    ? list.map((entry): [string | undefined, unknown] => [undefined, entry])
    : list && typeof list === 'object'
      ? Object.entries(list)
      : [];
  const credits: WorldPlateCredit[] = [];
  for (const [key, entry] of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const reference = entry as Record<string, unknown>;
    const role = text(reference.role);
    const id = text(reference.id) ?? key;
    if (!id || !role || !['texture', 'mesh', 'plate'].includes(role)) continue;
    credits.push({
      id,
      role,
      ...(text(reference.title) ? { title: text(reference.title) } : {}),
      ...(text(reference.credit) ? { credit: text(reference.credit) } : {}),
      ...(text(reference.rights) ? { rights: text(reference.rights) } : {}),
    });
  }
  return credits;
}

/** The shot name of a plate: its id when Meridian takes it as a name and no plate has it yet, else a counter. */
function shotName(plateId: string, taken: Set<string>): string {
  let name = isMeridianName(plateId) && !taken.has(plateId) ? plateId : '';
  for (let n = taken.size + 1; !name; n += 1) {
    const candidate = `plate-${String(n).padStart(3, '0')}`;
    if (!taken.has(candidate)) name = candidate;
  }
  taken.add(name);
  return name;
}

/** Whether `name` stands in `text` as a whole name (`hall` is not in `hallway: …`). */
function mentions(text: string, name: string): boolean {
  return new RegExp(`(^|[^a-z0-9_-])${name}([^a-z0-9_-]|$)`).test(text);
}

/** What went wrong in a Meridian answer, with the set and plate it names. */
function refusedBy(
  data: Record<string, unknown>,
  message: string | undefined,
  plans: PlatePlan[],
  sets: string[],
): string {
  const named = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);
  const said = message ?? "Meridian's answer was not ok";
  const world = named(data.world) ?? sets.find((set) => mentions(said, set));
  const shot = named(data.shot) ?? plans.find((plan) => (!world || plan.set.id === world) && mentions(said, plan.shot))?.shot;
  const plan = shot ? plans.find((candidate) => candidate.shot === shot && (!world || candidate.set.id === world)) : undefined;
  const setId = world ?? plan?.set.id;
  const where = setId ? `set ${setId}${plan ? `, plate ${plan.plate.id}` : ''}: ` : '';
  return `${where}${said}`;
}

/** A value as text with its keys in order, so two plate views compare by what they say. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${stable(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The record of a set's rendered plates, or undefined when there is none or it does not check. */
export function readWorldPlatesRecord(folder: string, setId: string): WorldPlatesRecord | undefined {
  try {
    const parsed = WorldPlatesRecordSchema.safeParse(JSON.parse(readFileSync(join(folder, ...worldPlatesRecordPath(setId).split('/')), 'utf8')));
    return parsed.success && parsed.data.set === setId ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** One set of a run: the plates with a plate view and, of them, the ones that have to be rendered. */
interface SetRun {
  set: SetDefinition;
  plates: SetDefinition['plates'];
  /** The ids of the plates that are current: the set world and the view of the record, the size, the quality, and the image. */
  current: Set<string>;
  hash?: string;
  record?: WorldPlatesRecord;
}

/**
 * Which plates of a set are current: its set world hashes as the record says, the master format and the quality are
 * the record's, and the plate's view and ref are the record's and set bible's and its image is there. Nothing else is
 * asked of Meridian.
 */
function currentPlates(
  folder: string,
  set: SetDefinition,
  plates: SetDefinition['plates'],
  size: ReturnType<typeof plateSizeOf>,
  quality: { samples: number; rays: number },
): Pick<SetRun, 'current' | 'hash' | 'record'> {
  const current = new Set<string>();
  const world = join(folder, 'sets', set.id, 'world');
  let hash: string | undefined;
  try {
    hash = statSync(world).isDirectory() ? hashSetWorld(world) : undefined;
  } catch {
    hash = undefined;
  }
  const record = readWorldPlatesRecord(folder, set.id);
  if (
    hash === undefined ||
    !record ||
    record.world !== set.world ||
    record.worldHash !== hash ||
    record.size.orientation !== size.orientation ||
    record.size.shortSide !== size.shortSide ||
    record.quality.samples !== quality.samples ||
    record.quality.rays !== quality.rays
  ) {
    return { current, hash, record };
  }
  for (const plate of plates) {
    const image = worldPlateImagePath(set.id, plate.id);
    const recorded = record.plates.find((entry) => entry.id === plate.id);
    const file = join(folder, ...image.split('/'));
    if (
      recorded &&
      recorded.ref === image &&
      plate.ref === image &&
      stable(recorded.view) === stable(plate.view) &&
      existsSync(file) &&
      statSync(file).isFile()
    ) {
      current.add(plate.id);
    }
  }
  return { current, hash, record };
}

/**
 * Renders every plate with a plate view of the project's set bible from its set world: stage, then one frame per
 * plate. Throws a `ValidationError` for a refusal; everything it renders lies in `.cache/meridian/` until all of it
 * is rendered, and only then replaces the plates, their records and the set bible's references.
 */
export async function renderWorldPlates(
  root: string,
  projectDir: string,
  deps: WorldPlatesDeps = {},
  options: WorldPlatesOptions = {},
): Promise<WorldPlatesResult> {
  const project = resolve(projectDir);
  const config = await readYamlFile(projectPaths(project).config, ProjectConfigSchema);
  const paths = projectPaths(project, config);
  if (paths.series) {
    throw new ValidationError(
      'an episode takes its sets from the series canon; its plates are rendered with the canon: world plates --series <series>',
    );
  }
  return runWorldPlates(root, { folder: project, sets: paths.sets ?? join(project, 'sets.yaml'), master: config.formats.master, slug: config.slug }, deps, options);
}

/** The same for a series canon: its set bible, with the size of the series' master format (CMD-RenderWorldPlates `--series`). */
export async function renderCanonWorldPlates(
  root: string,
  seriesDir: string,
  deps: WorldPlatesDeps = {},
  options: WorldPlatesOptions = {},
): Promise<WorldPlatesResult> {
  const folder = resolve(seriesDir);
  const series = await readYamlFile(join(folder, 'series.yaml'), SeriesSchema);
  return runWorldPlates(root, { folder, sets: join(folder, 'sets.yaml'), master: series.formats.master, slug: series.slug }, deps, options);
}

async function runWorldPlates(root: string, target: Target, deps: WorldPlatesDeps, options: WorldPlatesOptions): Promise<WorldPlatesResult> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const workspace = resolve(root);
  const project = target.folder;
  const plan = options.plan === true;
  if (!existsSync(target.sets)) return { kind: 'nothing' };
  const bible = await readYamlFile(target.sets, SetBibleSchema);

  let named = bible.sets.filter((set) => set.world !== undefined);
  if (options.set !== undefined) {
    const one = bible.sets.find((set) => set.id === options.set);
    if (!one || one.world === undefined) {
      const have = named.map((set) => set.id);
      throw refusal([
        `set ${options.set} ${one ? 'has no set world' : 'is not in the set bible'}; ${have.length ? `sets with a set world: ${have.join(', ')}` : 'no set has a set world'}`,
      ]);
    }
    named = [one];
  }
  const size = plateSizeOf(target.master);
  const quality = (await loadDefaults(workspace)).meridian;

  const all: SetRun[] = named
    .map((set) => ({ set, plates: set.plates.filter((plate) => plate.view !== undefined) }))
    .filter(({ plates }) => plates.length > 0)
    .map(({ set, plates }) => ({ set, plates, ...(plan ? { current: new Set<string>() } : currentPlates(project, set, plates, size, quality)) }));
  if (!all.length) return { kind: 'nothing' };

  // The sets with a plate to render, and with them the plates that stay. A plan solves every plate view. Once anything
  // renders, Meridian stages every plate view of every set in scope, so the plan viewer shows them all (user, 2026-12-19).
  const targets = all.filter((run) => run.plates.some((plate) => !run.current.has(plate.id)));
  const currentCount = all.reduce((sum, run) => sum + run.current.size, 0);
  if (!targets.length) return { kind: 'current', plates: currentCount };

  // Refusals that name every set at once, before anything is built.
  const problems: string[] = [];
  const status = await meridianStatus(workspace, { run: deps.run, env: deps.env, platform: deps.platform });
  if (!status.ready) {
    const reason = status.reason ?? 'Meridian is not ready';
    for (const { set } of all) problems.push(`set ${set.id}: ${reason}`);
  }
  for (const { set } of all) {
    if (!isMeridianName(set.id)) problems.push(`set ${set.id}: Meridian takes no set named ${set.id}`);
    const world = set.world!;
    const venue = join(project, ...world.split('/'));
    if (!isSetWorldPath(set.id, world) || !existsSync(venue) || !statSync(venue).isFile()) {
      problems.push(`set ${set.id}: the venue file ${world} does not exist`);
    }
    if (size.problem) problems.push(`set ${set.id}: ${size.problem}`);
  }
  if (problems.length) throw refusal(problems);

  const meridianTarget = findMeridian(workspace, { env: deps.env, platform: deps.platform });
  const meridian = { run: deps.run, env: deps.env };

  // The stage input: a copy of every set world beside the stage file, and one held shot per plate to render.
  const build = join(workspace, '.cache', 'meridian', `${target.slug}-world-plates`);
  await rm(build, { recursive: true, force: true });
  await mkdir(build, { recursive: true });
  const hashes = new Map<string, string>();
  const taken = new Set<string>();
  const plans: PlatePlan[] = [];
  const sets: Record<string, string> = {};
  for (const { set, plates, current } of all) {
    const folder = join(project, 'sets', set.id, 'world');
    hashes.set(set.id, hashSetWorld(folder));
    await cp(folder, join(build, 'sets', set.id), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (source) => relative(folder, source) !== CACHE_FOLDER,
    });
    sets[set.id] = `sets/${set.id}/${set.world!.split('/').pop()}`;
    for (const plate of plates) {
      plans.push({
        set,
        plate,
        view: plate.view!,
        shot: shotName(plate.id, taken),
        image: join(build, 'plates', set.id, `${plate.id}.png`),
        render: !current.has(plate.id),
      });
    }
  }
  const stageFile = join(build, 'stage-input.yaml');
  await writeFile(
    stageFile,
    stringify({
      version: 1,
      id: 'world-plates',
      title: `${target.slug} world plates`.slice(0, 120),
      fps: 24,
      sets,
      shots: plans.map((entry) => ({
        ...entry.view,
        shot: entry.shot,
        world: entry.set.id,
        frames: 2,
        mode: 'hold',
        note: `${entry.set.name}: ${entry.plate.angle}`.slice(0, 600),
      })),
    }),
    'utf8',
  );

  const setIds = all.map(({ set }) => set.id);
  const renders = plans.filter((entry) => entry.render);
  const out = join(build, 'out');
  log(`→ Meridian ${plan ? 'plans' : 'builds'} ${setIds.length === 1 ? 'the set world' : 'the set worlds'} of ${setIds.join(', ')}`);
  const staged = await callMeridian(meridianTarget, ['stage', stageFile, '--out', out], meridian);
  if (!staged.ok) throw refusal([refusedBy(staged.data, staged.message, plans, setIds)]);

  // Every run Meridian staged writes its plan viewer.
  const writeViewer = async (): Promise<string | undefined> => {
    if (!existsSync(join(out, 'Plan.html'))) return undefined;
    await installFile(join(out, 'Plan.html'), join(project, ...WORLD_PLATES_VIEWER.split('/')));
    return WORLD_PLATES_VIEWER;
  };
  if (plan) {
    const viewer = await writeViewer();
    await rm(build, { recursive: true, force: true });
    return {
      kind: 'planned',
      sets: all.map(({ set, plates }) => ({ set: set.id, plates: plates.map((plate) => plate.id) })),
      ...(viewer ? { viewer } : {}),
    };
  }

  let locals: { shot?: unknown; world?: unknown; local?: unknown }[];
  try {
    const report = JSON.parse(readFileSync(join(out, 'stage.json'), 'utf8')) as { shots?: typeof locals };
    locals = Array.isArray(report.shots) ? report.shots : [];
  } catch {
    throw refusal(['Meridian wrote no stage.json']);
  }
  const firstFrame = (entry: PlatePlan): number | undefined => {
    const shot = locals.find((candidate) => candidate.shot === entry.shot && candidate.world === entry.set.id);
    const start = Array.isArray(shot?.local) ? (shot.local as unknown[])[0] : undefined;
    return typeof start === 'number' ? start : undefined;
  };

  const sizes = new Map<PlatePlan, { width: number; height: number }>();
  for (const entry of renders) {
    const frame = firstFrame(entry);
    if (frame === undefined) throw refusal([`set ${entry.set.id}, plate ${entry.plate.id}: Meridian's stage.json has no frame for its shot`]);
    log(`→ Meridian renders ${entry.set.id}, ${entry.plate.id}`);
    await mkdir(dirname(entry.image), { recursive: true });
    const answer = await callMeridian(
      meridianTarget,
      [
        'frame',
        join(out, 'sets', entry.set.id),
        '--frame',
        String(frame),
        ...(size.orientation === 'portrait' ? ['--portrait'] : []),
        '--profile',
        'master',
        '--height',
        String(size.shortSide),
        '--samples',
        String(quality.samples),
        '--rays',
        String(quality.rays),
        '--out',
        entry.image,
      ],
      meridian,
    );
    if (!answer.ok) throw refusal([`set ${entry.set.id}, plate ${entry.plate.id}: ${answer.message}`]);
    const image = pngSize(entry.image);
    if (!image) throw refusal([`set ${entry.set.id}, plate ${entry.plate.id}: Meridian wrote no image`]);
    sizes.set(entry, image);
  }

  // The credits of the references a set world carries.
  const credits = new Map<string, WorldPlateCredit[]>();
  for (const { set } of targets) {
    const folder = join(build, 'sets', set.id);
    if (!existsSync(join(folder, 'references.yaml'))) continue;
    const answer = await callMeridian(meridianTarget, ['references', folder], meridian);
    if (!answer.ok) throw refusal([`set ${set.id}: ${answer.message}`]);
    credits.set(set.id, creditsOf(answer.data));
  }

  // Everything is rendered. The set bible may have changed meanwhile: its refs go in by id into the file as it is now,
  // and a set or plate that is gone, or a file that no longer checks, refuses the run before anything is installed.
  const changed = (reason: string): ValidationError => refusal([`sets.yaml changed while Meridian rendered: ${reason}; nothing was installed`]);
  if (!existsSync(target.sets)) throw changed('it is gone');
  const document = parseDocument(readFileSync(target.sets, 'utf8'));
  if (document.errors.length) throw changed(`it no longer parses (${document.errors[0]!.message})`);
  const present = (document.toJS() as { sets?: { id?: unknown; plates?: { id?: unknown }[] }[] } | null)?.sets ?? [];
  for (const entry of renders) {
    const setIndex = present.findIndex((candidate) => candidate?.id === entry.set.id);
    const plateIndex = setIndex < 0 ? -1 : (present[setIndex]!.plates ?? []).findIndex((candidate) => candidate?.id === entry.plate.id);
    if (plateIndex < 0) throw changed(`set ${entry.set.id}, plate ${entry.plate.id} is gone`);
    document.setIn(['sets', setIndex, 'plates', plateIndex, 'ref'], worldPlateImagePath(entry.set.id, entry.plate.id));
  }
  const checked = SetBibleSchema.safeParse(document.toJS());
  if (!checked.success) throw changed(`it no longer checks (${checked.error.issues[0]?.message ?? 'invalid'})`);

  // The plates replace the earlier ones; a plate that is current keeps its image and its entry in the record.
  const result: RenderedSetPlates[] = [];
  for (const { set, plates, current, record: earlier } of targets) {
    const own = renders.filter((entry) => entry.set.id === set.id);
    for (const entry of own) await installFile(entry.image, join(project, ...worldPlateImagePath(set.id, entry.plate.id).split('/')));
    const dimensions = sizes.get(own[0]!)!;
    const record: WorldPlatesRecord = WorldPlatesRecordSchema.parse({
      version: 1,
      set: set.id,
      world: set.world,
      worldHash: hashes.get(set.id),
      meridianVersion: status.version ?? 'unknown',
      size: { orientation: size.orientation, shortSide: size.shortSide, ...dimensions },
      quality: { samples: quality.samples, rays: quality.rays },
      plates: plates.map((plate) => {
        const kept = current.has(plate.id) ? earlier?.plates.find((entry) => entry.id === plate.id) : undefined;
        return kept ?? { id: plate.id, ref: worldPlateImagePath(set.id, plate.id), view: plate.view };
      }),
      credits: credits.get(set.id) ?? [],
    });
    await writeJsonAtomic(join(project, ...worldPlatesRecordPath(set.id).split('/')), record);
    result.push({
      set: set.id,
      plates: own.map((entry) => ({ id: entry.plate.id, ref: worldPlateImagePath(set.id, entry.plate.id) })),
      current: plates.filter((plate) => current.has(plate.id)).map((plate) => plate.id),
      ...dimensions,
    });
  }
  await writeFile(`${target.sets}.tmp-${process.pid}`, String(document), 'utf8');
  await rename(`${target.sets}.tmp-${process.pid}`, target.sets);

  const viewer = await writeViewer();
  await rm(build, { recursive: true, force: true });
  return { kind: 'rendered', sets: result, current: currentCount, ...(viewer ? { viewer } : {}) };
}

const plateCount = (count: number): string => `${count} ${count === 1 ? 'plate' : 'plates'}`;

/** The lines `world plates` prints for a result. */
export function worldPlatesLines(result: WorldPlatesResult): string[] {
  if (result.kind === 'nothing') return ['No set with a set world has a plate with a plate view: nothing to render.'];
  if (result.kind === 'current') return [`world plates: ${plateCount(result.plates)} current`];
  if (result.kind === 'planned') {
    const lines = result.sets.map((set) => `✔ ${set.set}: ${plateCount(set.plates.length)} planned (${set.plates.join(', ')}), nothing rendered`);
    if (result.viewer) lines.push(`Plan viewer: ${result.viewer}`);
    return lines;
  }
  const lines = result.sets.map(
    (set) => `✔ ${set.set}: ${plateCount(set.plates.length)} (${set.plates.map((plate) => plate.id).join(', ')}) at ${set.width}x${set.height}`,
  );
  if (result.viewer) lines.push(`Plan viewer: ${result.viewer}`);
  if (result.current > 0) lines.push(`world plates: ${plateCount(result.current)} current`);
  return lines;
}
