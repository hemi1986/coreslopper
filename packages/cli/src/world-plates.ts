import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readlinkSync, readdirSync, statSync } from 'node:fs';
import { copyFile, cp, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import {
  ProjectConfigSchema,
  SetBibleSchema,
  ValidationError,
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
  /** The plates rendered, each with its image relative to the project. */
  plates: { id: string; ref: string }[];
  width: number;
  height: number;
}

export type WorldPlatesResult =
  /** EVT-WorldPlatesRendered: one entry per set that was rendered. */
  | { kind: 'rendered'; sets: RenderedSetPlates[]; viewer?: string }
  /** No set names a set world and has a plate with a plate view: nothing to render, nothing refused. */
  | { kind: 'nothing' };

/** One plate of a run: the shot Meridian is asked for and the file its still is rendered to. */
interface PlatePlan {
  set: SetDefinition;
  plate: SetDefinition['plates'][number];
  view: Record<string, unknown>;
  shot: string;
  image: string;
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
async function installFile(source: string, destination: string): Promise<void> {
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

/**
 * Renders every plate with a plate view of the project's set bible from its set world: stage, then one frame per
 * plate. Throws a `ValidationError` for a refusal; everything it renders lies in `.cache/meridian/` until all of it
 * is rendered, and only then replaces the plates, their records and the set bible's references.
 */
export async function renderWorldPlates(root: string, projectDir: string, deps: WorldPlatesDeps = {}): Promise<WorldPlatesResult> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const workspace = resolve(root);
  const project = resolve(projectDir);
  const config = await readYamlFile(projectPaths(project).config, ProjectConfigSchema);
  const paths = projectPaths(project, config);
  if (paths.series) {
    throw new ValidationError('an episode takes its sets from the series canon; its plates are rendered with the canon, not here');
  }
  if (!paths.sets || !existsSync(paths.sets)) return { kind: 'nothing' };
  const bible = await readYamlFile(paths.sets, SetBibleSchema);

  const targets = bible.sets
    .filter((set) => set.world !== undefined && set.plates.some((plate) => plate.view !== undefined))
    .map((set) => ({ set, plates: set.plates.filter((plate) => plate.view !== undefined) }));
  if (!targets.length) return { kind: 'nothing' };

  // Refusals that name every set at once, before anything is built.
  const problems: string[] = [];
  const status = await meridianStatus(workspace, { run: deps.run, env: deps.env, platform: deps.platform });
  if (!status.ready) {
    const reason = status.reason ?? 'Meridian is not ready';
    for (const { set } of targets) problems.push(`set ${set.id}: ${reason}`);
  }
  const size = plateSizeOf(config.formats.master);
  for (const { set } of targets) {
    if (!isMeridianName(set.id)) problems.push(`set ${set.id}: Meridian takes no set named ${set.id}`);
    const world = set.world!;
    const venue = join(project, ...world.split('/'));
    if (!isSetWorldPath(set.id, world) || !existsSync(venue) || !statSync(venue).isFile()) {
      problems.push(`set ${set.id}: the venue file ${world} does not exist`);
    }
    if (size.problem) problems.push(`set ${set.id}: ${size.problem}`);
  }
  if (problems.length) throw refusal(problems);

  const quality = (await loadDefaults(workspace)).meridian;
  const target = findMeridian(workspace, { env: deps.env, platform: deps.platform });
  const meridian = { run: deps.run, env: deps.env };

  // The stage input: a copy of every set world beside the stage file, and one held shot per plate.
  const build = join(workspace, '.cache', 'meridian', `${config.slug}-world-plates`);
  await rm(build, { recursive: true, force: true });
  await mkdir(build, { recursive: true });
  const hashes = new Map<string, string>();
  const taken = new Set<string>();
  const plans: PlatePlan[] = [];
  const sets: Record<string, string> = {};
  for (const { set, plates } of targets) {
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
      });
    }
  }
  const stageFile = join(build, 'stage-input.yaml');
  await writeFile(
    stageFile,
    stringify({
      version: 1,
      id: 'world-plates',
      title: `${config.slug} world plates`.slice(0, 120),
      fps: 24,
      sets,
      shots: plans.map((plan) => ({
        ...plan.view,
        shot: plan.shot,
        world: plan.set.id,
        frames: 2,
        mode: 'hold',
        note: `${plan.set.name}: ${plan.plate.angle}`.slice(0, 600),
      })),
    }),
    'utf8',
  );

  const setIds = targets.map(({ set }) => set.id);
  const out = join(build, 'out');
  log(`→ Meridian builds ${setIds.length === 1 ? 'the set world' : 'the set worlds'} of ${setIds.join(', ')}`);
  const staged = await callMeridian(target, ['stage', stageFile, '--out', out], meridian);
  if (!staged.ok) throw refusal([refusedBy(staged.data, staged.message, plans, setIds)]);

  let locals: { shot?: unknown; world?: unknown; local?: unknown }[];
  try {
    const report = JSON.parse(readFileSync(join(out, 'stage.json'), 'utf8')) as { shots?: typeof locals };
    locals = report.shots ?? [];
  } catch {
    throw refusal(['Meridian wrote no stage.json']);
  }
  const firstFrame = (plan: PlatePlan): number | undefined => {
    const shot = locals.find((entry) => entry.shot === plan.shot && entry.world === plan.set.id);
    const start = Array.isArray(shot?.local) ? (shot.local as unknown[])[0] : undefined;
    return typeof start === 'number' ? start : undefined;
  };

  const sizes = new Map<PlatePlan, { width: number; height: number }>();
  for (const plan of plans) {
    const frame = firstFrame(plan);
    if (frame === undefined) throw refusal([`set ${plan.set.id}, plate ${plan.plate.id}: Meridian's stage.json has no frame for its shot`]);
    log(`→ Meridian renders ${plan.set.id}, ${plan.plate.id}`);
    await mkdir(dirname(plan.image), { recursive: true });
    const answer = await callMeridian(
      target,
      [
        'frame',
        join(out, 'sets', plan.set.id),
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
        plan.image,
      ],
      meridian,
    );
    if (!answer.ok) throw refusal([`set ${plan.set.id}, plate ${plan.plate.id}: ${answer.message}`]);
    const image = pngSize(plan.image);
    if (!image) throw refusal([`set ${plan.set.id}, plate ${plan.plate.id}: Meridian wrote no image`]);
    sizes.set(plan, image);
  }

  // The credits of the references a set world carries.
  const credits = new Map<string, WorldPlateCredit[]>();
  for (const { set } of targets) {
    const folder = join(build, 'sets', set.id);
    if (!existsSync(join(folder, 'references.yaml'))) continue;
    const answer = await callMeridian(target, ['references', folder], meridian);
    if (!answer.ok) throw refusal([`set ${set.id}: ${answer.message}`]);
    credits.set(set.id, creditsOf(answer.data));
  }

  // Everything is rendered. The set bible may have changed meanwhile: its refs go in by id into the file as it is now,
  // and a set or plate that is gone, or a file that no longer checks, refuses the run before anything is installed.
  const changed = (reason: string): ValidationError => refusal([`sets.yaml changed while Meridian rendered: ${reason}; nothing was installed`]);
  if (!existsSync(paths.sets)) throw changed('it is gone');
  const document = parseDocument(readFileSync(paths.sets, 'utf8'));
  if (document.errors.length) throw changed(`it no longer parses (${document.errors[0]!.message})`);
  const current = (document.toJS() as { sets?: { id?: unknown; plates?: { id?: unknown }[] }[] } | null)?.sets ?? [];
  for (const plan of plans) {
    const setIndex = current.findIndex((candidate) => candidate?.id === plan.set.id);
    const plateIndex = setIndex < 0 ? -1 : (current[setIndex]!.plates ?? []).findIndex((candidate) => candidate?.id === plan.plate.id);
    if (plateIndex < 0) throw changed(`set ${plan.set.id}, plate ${plan.plate.id} is gone`);
    document.setIn(['sets', setIndex, 'plates', plateIndex, 'ref'], worldPlateImagePath(plan.set.id, plan.plate.id));
  }
  const checked = SetBibleSchema.safeParse(document.toJS());
  if (!checked.success) throw changed(`it no longer checks (${checked.error.issues[0]?.message ?? 'invalid'})`);

  // The plates replace the earlier ones.
  const result: RenderedSetPlates[] = [];
  for (const { set } of targets) {
    const own = plans.filter((plan) => plan.set.id === set.id);
    for (const plan of own) await installFile(plan.image, join(project, ...worldPlateImagePath(set.id, plan.plate.id).split('/')));
    const dimensions = sizes.get(own[0]!)!;
    const record: WorldPlatesRecord = WorldPlatesRecordSchema.parse({
      version: 1,
      set: set.id,
      worldHash: hashes.get(set.id),
      meridianVersion: status.version ?? 'unknown',
      size: { orientation: size.orientation, shortSide: size.shortSide, ...dimensions },
      quality: { samples: quality.samples, rays: quality.rays },
      plates: own.map((plan) => ({ id: plan.plate.id, ref: worldPlateImagePath(set.id, plan.plate.id), view: plan.view })),
      credits: credits.get(set.id) ?? [],
    });
    await writeJsonAtomic(join(project, ...worldPlatesRecordPath(set.id).split('/')), record);
    result.push({ set: set.id, plates: record.plates.map(({ id, ref }) => ({ id, ref })), ...dimensions });
  }
  await writeFile(`${paths.sets}.tmp-${process.pid}`, String(document), 'utf8');
  await rename(`${paths.sets}.tmp-${process.pid}`, paths.sets);

  // Every run Meridian staged writes its plan viewer.
  let viewer: string | undefined;
  if (existsSync(join(out, 'Plan.html'))) {
    viewer = join('review', 'worlds', 'plates.html');
    await installFile(join(out, 'Plan.html'), join(project, viewer));
  }
  await rm(build, { recursive: true, force: true });
  return { kind: 'rendered', sets: result, ...(viewer ? { viewer } : {}) };
}

/** The lines `world plates` prints for a result. */
export function worldPlatesLines(result: WorldPlatesResult): string[] {
  if (result.kind === 'nothing') return ['No set with a set world has a plate with a plate view: nothing to render.'];
  const lines = result.sets.map(
    (set) => `✔ ${set.set}: ${set.plates.length} ${set.plates.length === 1 ? 'plate' : 'plates'} (${set.plates.map((plate) => plate.id).join(', ')}) at ${set.width}x${set.height}`,
  );
  if (result.viewer) lines.push(`Plan viewer: ${result.viewer}`);
  return lines;
}
