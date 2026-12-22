import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parse as parseYaml, parseDocument, stringify } from 'yaml';
import {
  ValidationError,
  WORLD_PLAN_VIEWER,
  WorldRenderRecordSchema,
  checkWorldDirection,
  isMeridianName,
  isPinnedMeridianVersion,
  isSetWorldPath,
  loadDefaults,
  meridianShotName,
  plateSizeOf,
  sha256,
  storyboardShotOf,
  worldClipOrientations,
  worldClipPath,
  worldDirectionPath,
  worldRenderHashInput,
  worldRenderInputHash,
  worldRenderRecordPath,
  worldRenderState,
  worldShotAnchors,
  worldStageRecordPath,
  worldTake,
  writeJsonAtomic,
  type WorldClipOrientation,
  type WorldDirectionAction,
  type WorldDirectionEffect,
  type WorldDirectionSwitch,
  type WorldPlateCredit,
  type WorldRenderInputs,
  type WorldRenderRecord,
  type WorldRenderState,
  type WorldShotAnchor,
} from '@coreslopper/core';
import { callMeridian, findMeridian, meridianStatus, type MeridianStatus, type RunProcess } from './meridian.js';
import { projectSoundCues } from './script-canon.js';
import { episodeConfigs } from './series.js';
import { validateProject } from './validate.js';
import { creditsOf, hashSetWorld, installFile } from './world-plates.js';

/**
 * CMD-RenderWorldShots for a project (ST-260): writes Meridian's stage input from the validated storyboard, the set
 * worlds and the world directions, lets Meridian stage and render one clip per world shot and orientation, and files
 * the clips with the record. No provider is called and nothing is spent. A refusal leaves the earlier clips, the record
 * and the stage record as they were: everything is checked before Meridian runs, and everything is rendered before
 * anything is filed.
 *
 * ST-261: a plan stops after the stage and writes the plan viewer only; a draft renders with Meridian's draft profile;
 * a run on a current world render of the asked quality renders nothing.
 */

export interface WorldRenderDeps {
  run?: RunProcess;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  log?: (line: string) => void;
  /** Meridian's progress, as it arrives; default this process's stderr. */
  progress?: (text: string) => void;
}

export interface RenderedWorldShot {
  shot: string;
  set: string;
  frames: number;
  clips: { orientation: WorldClipOrientation; file: string }[];
}

export type WorldRenderResult =
  /** EVT-WorldShotsRendered. */
  | {
      kind: 'rendered';
      quality: 'draft' | 'final';
      meridianVersion: string;
      sets: string[];
      shots: RenderedWorldShot[];
      /** The plan viewer Meridian wrote, relative to the project. */
      viewer?: string;
    }
  /** EVT-WorldRenderPlanned: Meridian built the sets and solved every camera; nothing was rendered or recorded. */
  | { kind: 'planned'; sets: string[]; shots: string[]; viewer: string }
  /** The world render of the asked quality is current: Meridian was not called. */
  | { kind: 'current'; quality: 'draft' | 'final'; shots: string[] };

export interface WorldRenderOptions {
  /** Let Meridian build the sets and solve every camera and write the plan viewer; render nothing. */
  plan?: boolean;
  /** Render with Meridian's draft profile (640x360) in place of the final quality. */
  draft?: boolean;
  /** Start every part at rest: an episode's run continues no earlier episode (ST-262). */
  fresh?: boolean;
}

const REFUSED = 'world render is refused, nothing was filed and the earlier world render is kept';

/** Folder names Meridian's own caches use inside a set folder; the copy leaves it out. */
const CACHE_FOLDER = '.meridian';

/** The most fps Meridian takes (`docs/research/meridian-studio.md` F5). */
const MERIDIAN_FPS_MAX = 120;
/** The most frames of one take (F5). */
const MERIDIAN_FRAMES_MAX = 100_000;

const refusal = (lines: string[]): ValidationError => new ValidationError(REFUSED, lines);

/** A WorldRenderRecord of an earlier run, or undefined when there is none or it does not check. */
export function readWorldRenderRecord(projectDir: string): WorldRenderRecord | undefined {
  try {
    const parsed = WorldRenderRecordSchema.safeParse(JSON.parse(readFileSync(join(projectDir, ...worldRenderRecordPath.split('/')), 'utf8')));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** One world shot of a run. */
interface WorldShotPlan {
  id: string;
  /** The name Meridian knows it by. */
  name: string;
  set: string;
  frames: number;
  startFrame: number;
  description: string;
  direction: Record<string, unknown>;
  actions: Partial<WorldDirectionAction>[];
  effects: WorldDirectionEffect[];
  switches: Partial<WorldDirectionSwitch>[];
  take: Record<string, unknown>;
}

function stringsOf(value: unknown, into: string[] = [], depth = 0): string[] {
  if (depth > 6 || into.length >= 8) return into;
  if (typeof value === 'string') into.push(value);
  else if (Array.isArray(value)) for (const entry of value) stringsOf(entry, into, depth + 1);
  else if (value && typeof value === 'object') for (const entry of Object.values(value)) stringsOf(entry, into, depth + 1);
  return into;
}

/**
 * What Meridian said went wrong, as the refusal gives it: its message – else the text of its report – with the names
 * it knows the shots by (`s001`, `shot-001`) replaced by the storyboard's ids. The set follows when the answer names one.
 */
function refusedBy(data: Record<string, unknown>, message: string | undefined, plans: WorldShotPlan[]): string {
  const ids = plans.map((plan) => plan.id);
  // Meridian knows a shot as its take name (`s001`) and, in `produce`, as its edit id (`shot-001`, by edit position, F7 and
  // F11); neither is a storyboard id, so both are translated in one pass and the two id spaces never mix.
  const known = (name: string): string | undefined => {
    const edit = /^shot-(\d{3,})$/.exec(name);
    return edit ? ids[Number(edit[1]) - 1] : storyboardShotOf(name, ids);
  };
  const names = (text: string): string => text.replace(/\b(?:s|shot-)\d{3,}\b/g, (name) => known(name) ?? name);
  const said = message ?? "Meridian's answer was not ok";
  const detail = typeof data.message === 'string' && data.message.trim() ? [] : stringsOf(data.report ?? data.check ?? data.blocked);
  const text = names([said, ...detail].join(': '));
  if (ids.some((id) => text.includes(id))) return text;
  const shot = typeof data.shot === 'string' ? known(data.shot) : undefined;
  const set = typeof data.world === 'string' ? data.world : plans.find((plan) => plan.id === shot)?.set;
  const where = shot ? `${shot}${set ? ` (set ${set})` : ''}: ` : set ? `set ${set}: ` : '';
  return `${where}${text}`;
}

/** The set of this run that Meridian says is not the one of `--match` (F9), or undefined when it says something else. */
function differingSet(message: string | undefined, sets: string[]): string | undefined {
  const named = /([a-z][a-z0-9_-]*): physical set differs from --match/.exec(message ?? '')?.[1];
  return named && sets.includes(named) ? named : undefined;
}

/** A directory's `.yaml` files by name (without `.yaml`), sorted; empty when there is none. */
function directionFiles(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.yaml'))
    .map((entry) => entry.name.slice(0, -'.yaml'.length))
    .sort();
}

/** The earlier episode a world render starts from (ST-262). */
interface EarlierWorld {
  episode: string;
  /** Its stage.json as it lies there: what Meridian matches and what the input hash covers. */
  stage: Buffer;
  /** The file holds no stage record, so which sets it names is unknown. */
  unreadable?: true;
}

/** The names of the sets a stage record holds, or undefined when the file is no stage record. */
function stageSets(stage: Buffer): string[] | undefined {
  try {
    const { sets } = JSON.parse(stage.toString('utf8')) as { sets?: unknown };
    return sets && typeof sets === 'object' && !Array.isArray(sets) ? Object.keys(sets) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the project holds a stage record a later episode can continue from. */
function hasStageRecord(projectDir: string): boolean {
  const file = join(projectDir, ...worldStageRecordPath.split('/'));
  return existsSync(file) && stageSets(readFileSync(file)) !== undefined;
}

/**
 * The nearest earlier episode of a series – the highest episode number below `number` – whose stage record names one of
 * `sets`, or undefined when there is none. A stage record that cannot be read ends the search: an older episode would
 * not be the nearest one.
 */
async function earlierWorld(seriesDir: string, series: string, number: number, sets: string[]): Promise<EarlierWorld | undefined> {
  const earlier = (await episodeConfigs(seriesDir, series))
    .filter(({ config }) => config.episode! < number)
    .sort((a, b) => b.config.episode! - a.config.episode! || a.config.slug.localeCompare(b.config.slug));
  for (const { dir, config } of earlier) {
    const file = join(dir, ...worldStageRecordPath.split('/'));
    if (!existsSync(file)) continue;
    const stage = readFileSync(file);
    const named = stageSets(stage);
    if (!named) return { episode: config.slug, stage, unreadable: true };
    if (named.some((set) => sets.includes(set))) return { episode: config.slug, stage };
  }
  return undefined;
}

/**
 * What a project's world shots would be rendered from now, read without Meridian: the one assembly of
 * `WorldRenderInputs`, so that `world render` and every reader of the world render's state agree. `inputs` is undefined
 * when something does not check, and `problems` says what. A storyboard that does not validate is refused by throwing.
 */
export async function gatherWorldRender(root: string, projectDir: string) {
  // The validated storyboard: a storyboard that does not check is refused by the storyboard's own checks.
  const { project, resolved } = await validateProject(resolve(projectDir), { write: false });
  const { config, paths } = project;
  const projectRoot = paths.root;
  const setsRoot = dirname(paths.sets ?? join(paths.root, 'sets.yaml'));
  const master = config.formats.master;
  const size = plateSizeOf(master);
  const orientations = worldClipOrientations([master, ...config.formats.derivatives]);
  const { samples, rays, crf } = (await loadDefaults(resolve(root))).meridian;

  const problems: string[] = [];
  const worldShots = resolved.shots.filter((shot) => shot.source === 'world');

  if (worldShots.length === 0) problems.push('no world shot in the storyboard');
  if (size.problem) problems.push(size.problem);
  if (master.fps > MERIDIAN_FPS_MAX) problems.push(`the master format runs at ${master.fps} fps; Meridian takes at most ${MERIDIAN_FPS_MAX}`);

  // The world directions: one per world shot, each checked as it is written, none for another shot.
  const timing = project.effectiveTiming;
  const cues = await projectSoundCues(project);
  const plans: WorldShotPlan[] = [];
  const directions = join(projectRoot, 'assets', 'worlds');
  for (const [index, shot] of worldShots.entries()) {
    const file = worldDirectionPath(shot.id);
    const set = shot.refs.sets[0] ?? '';
    if (shot.durationInFrames > MERIDIAN_FRAMES_MAX) {
      problems.push(`${shot.id}: ${shot.durationInFrames} frames; Meridian takes at most ${MERIDIAN_FRAMES_MAX} for one shot`);
    }
    if (!existsSync(join(projectRoot, file))) {
      problems.push(`${shot.id}: no world direction (${file})`);
      continue;
    }
    let data: unknown;
    try {
      data = parseYaml(readFileSync(join(projectRoot, file), 'utf8'));
    } catch (error) {
      problems.push(`${file}: invalid YAML: ${(error as Error).message}`);
      continue;
    }
    if (!timing) {
      problems.push(`timing.json is missing in ${projectRoot}`);
      continue;
    }
    const checked = checkWorldDirection({
      shotId: shot.id,
      shot: { source: shot.source, startFrame: shot.startFrame, durationInFrames: shot.durationInFrames },
      data,
      timing,
      fps: master.fps,
      cues,
    });
    if (checked.problems.length > 0) {
      problems.push(...checked.problems);
      continue;
    }
    const direction = data as Record<string, unknown>;
    const name = meridianShotName(index);
    plans.push({
      id: shot.id,
      name,
      set,
      frames: shot.durationInFrames,
      startFrame: shot.startFrame,
      description: shot.description,
      direction,
      actions: checked.actions,
      effects: checked.effects,
      switches: checked.switches,
      take: worldTake({
        name,
        set,
        frames: shot.durationInFrames,
        description: shot.description,
        direction,
        actions: checked.actions,
        effects: checked.effects,
        switches: checked.switches,
      }),
    });
  }
  // A world direction belongs to a world shot: a file for another shot fails the same check.
  const worldIds = new Set(worldShots.map((shot) => shot.id));
  for (const name of directionFiles(directions).filter((candidate) => !worldIds.has(candidate))) {
    const other = resolved.shots.find((shot) => shot.id === name);
    problems.push(
      ...checkWorldDirection({
        shotId: name,
        shot: other && { source: other.source, startFrame: other.startFrame, durationInFrames: other.durationInFrames },
        data: undefined,
        timing: timing!,
        fps: master.fps,
        cues,
      }).problems,
    );
  }

  // The set worlds the shots use: the venue file of each must be there.
  const setIds = [...new Set(worldShots.map((shot) => shot.refs.sets[0] ?? ''))].filter(Boolean);
  const bible = project.sets?.sets ?? [];
  for (const id of setIds) {
    const set = bible.find((candidate) => candidate.id === id);
    const world = set?.world;
    if (!set || world === undefined) {
      problems.push(`set ${id}: has no set world`);
      continue;
    }
    if (!isMeridianName(id)) problems.push(`set ${id}: Meridian takes no set named ${id}`);
    const venue = join(setsRoot, ...world.split('/'));
    if (!isSetWorldPath(id, world) || !existsSync(venue) || !statSync(venue).isFile()) {
      problems.push(`set ${id}: the venue file ${world} does not exist`);
    }
  }

  // What the world render would be rendered from now; read only when everything above checks.
  let inputs: WorldRenderInputs | undefined;
  // An episode continues from the earlier episode that rendered one of its sets; a music video and a meme never do.
  let earlier: EarlierWorld | undefined;
  if (problems.length === 0) {
    if (paths.series && config.series && config.episode !== undefined) {
      earlier = await earlierWorld(paths.series, config.series, config.episode, setIds);
    }
    inputs = {
      ...(earlier ? { continuedFrom: { episode: earlier.episode, stageHash: sha256(earlier.stage) } } : {}),
      fps: master.fps,
      orientations,
      shots: plans.map((plan) => ({ shot: plan.id, set: plan.set, frames: plan.frames, take: plan.take })),
      worlds: Object.fromEntries(setIds.map((id) => [id, hashSetWorld(join(setsRoot, 'sets', id, 'world'))])),
      final: { shortSide: size.shortSide, samples, rays, crf },
    };
  }

  return { project, resolved, setsRoot, orientations, worldShots, plans, setIds, bible, problems, inputs, earlier };
}

/**
 * Renders every world shot of a project from its set worlds and world directions, in both orientations Meridian
 * solves, and files the clips as `assets/worlds/<shot>.16x9.mp4` and `<shot>.9x16.mp4`. Throws a `ValidationError`
 * for a refusal.
 */
export async function renderWorldShots(
  root: string,
  projectDir: string,
  deps: WorldRenderDeps = {},
  options: WorldRenderOptions = {},
): Promise<WorldRenderResult> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const progress = deps.progress ?? ((text: string) => void process.stderr.write(text));
  const workspace = resolve(root);
  if (options.plan && options.draft) throw new ValidationError('world render takes --plan or --draft, not both');

  const { project, orientations, plans, setIds, setsRoot, bible, problems, inputs, earlier } = await gatherWorldRender(
    workspace,
    projectDir,
  );
  const { config, paths } = project;
  const projectRoot = paths.root;
  const master = config.formats.master;
  const portrait = orientations.includes('9x16');
  const quality = options.draft ? 'draft' : 'final';
  const directions = join(projectRoot, 'assets', 'worlds');

  // Meridian's doctor is asked at most once, and only when something depends on its answer.
  let asked: Promise<MeridianStatus> | undefined;
  const askMeridian = () => (asked ??= meridianStatus(workspace, { run: deps.run, env: deps.env, platform: deps.platform }));
  // Whether another Meridian is installed by now than the one of `version`: its sets would not match that world
  // render's stage record (F9). The workspace's installation is the pinned one, so the pinned version needs no question.
  const otherMeridian = async (version: string): Promise<boolean> => {
    const { source } = findMeridian(workspace, { env: deps.env, platform: deps.platform });
    if (source === 'workspace' && isPinnedMeridianVersion(version)) return false;
    const installed = (await askMeridian()).version;
    return installed !== undefined && installed !== version;
  };

  // A run on a current world render of the asked quality renders nothing; a plan renders nothing anyway.
  if (inputs && !options.plan) {
    const record = readWorldRenderRecord(projectRoot);
    const state = worldRenderState(record, inputs, (file) => existsSync(join(projectRoot, file)));
    // A run that asks for another start than the world render had renders it again: `--fresh` one that continued an
    // episode, a run without it a fresh one that now has an earlier episode to continue from.
    const otherStart = options.fresh
      ? record?.continuedFrom !== undefined
      : record?.fresh === true && earlier !== undefined && !earlier.unreadable;
    if (record && state === (options.draft ? 'draft' : 'current') && !otherStart) {
      // It is rendered again all the same when a later episode could not continue from it.
      if (hasStageRecord(projectRoot) && !(await otherMeridian(record.meridianVersion))) {
        return { kind: 'current', quality, shots: record.shots.map((shot) => shot.shot) };
      }
    }
    // A draft would replace the clips of the final world render with 640x360 ones.
    if (options.draft && state === 'current') throw refusal(['the world render is final and current']);
  }

  if (earlier?.unreadable && !options.fresh) {
    problems.push(`${earlier.episode}'s ${worldStageRecordPath} cannot be read: render that episode again, or run with --fresh`);
  }

  const status = await askMeridian();
  if (!status.ready) problems.unshift(status.reason ?? 'Meridian is not ready');
  if (problems.length || !inputs) throw refusal(problems);
  // The earlier episode this run starts from; `--fresh` starts from none.
  const from = options.fresh ? undefined : earlier;
  const hashInput = worldRenderHashInput(options.fresh ? { ...inputs, continuedFrom: undefined } : inputs, quality);
  const { settings } = hashInput;

  const meridianTarget = findMeridian(workspace, { env: deps.env, platform: deps.platform });
  const meridian = { run: deps.run, env: deps.env, onProgress: progress };

  // The stage input: a copy of every set world beside the stage file, and the world shots in storyboard order.
  // A plan has its own folder, so it leaves the one of a render that is still running alone.
  const build = join(workspace, '.cache', 'meridian', `${config.slug}-world-${options.plan ? 'plan' : 'render'}`);
  const cache = join(workspace, '.cache', 'meridian', 'cache');
  await rm(build, { recursive: true, force: true });
  await mkdir(build, { recursive: true });
  await mkdir(cache, { recursive: true });
  const sets: Record<string, string> = {};
  for (const id of setIds) {
    const folder = join(setsRoot, 'sets', id, 'world');
    await cp(folder, join(build, 'sets', id), {
      recursive: true,
      verbatimSymlinks: true,
      filter: (source) => relative(folder, source) !== CACHE_FOLDER,
    });
    sets[id] = `sets/${id}/${bible.find((candidate) => candidate.id === id)!.world!.split('/').pop()}`;
  }
  const stageFile = join(build, 'stage-input.yaml');
  await writeFile(
    stageFile,
    stringify({
      version: 1,
      id: 'world-render',
      title: `${config.slug} world render`.slice(0, 120),
      fps: master.fps,
      sets,
      shots: plans.map((plan) => plan.take),
    }),
    'utf8',
  );

  // The earlier episode's stage record as it was hashed: Meridian requires the same sets and carries what was moved (F9).
  const carried: string[] = [];
  if (from) {
    const match = join(build, 'earlier-stage.json');
    await writeFile(match, from.stage);
    carried.push('--match', match, '--carry');
  }

  const out = join(build, 'stage');
  log(`→ Meridian builds ${setIds.length === 1 ? 'the set world' : 'the set worlds'} of ${setIds.join(', ')}`);
  if (from) log(`→ continuing from ${from.episode}'s world render`);
  const staged = await callMeridian(meridianTarget, ['stage', stageFile, '--out', out, '--cache', cache, ...carried], meridian);
  if (!staged.ok) {
    const set = from && differingSet(staged.message, setIds);
    throw refusal([
      set
        ? `set ${set} differs from ${from!.episode}'s world render: render that episode again, or run with --fresh`
        : refusedBy(staged.data, staged.message, plans),
    ]);
  }

  // Every run Meridian staged writes its plan viewer, also one whose render is refused later.
  let viewer: string | undefined;
  if (existsSync(join(out, 'Plan.html'))) {
    await installFile(join(out, 'Plan.html'), join(projectRoot, ...WORLD_PLAN_VIEWER.split('/')));
    viewer = WORLD_PLAN_VIEWER;
  }
  if (options.plan) {
    if (!viewer) throw refusal(['Meridian wrote no Plan.html']);
    await rm(build, { recursive: true, force: true });
    return { kind: 'planned', sets: setIds, shots: plans.map((plan) => plan.id), viewer };
  }

  // The production Meridian staged: portrait when the project has a format taller than wide.
  const productionFile = join(out, 'production.yaml');
  if (!existsSync(productionFile)) throw refusal(['Meridian wrote no production.yaml']);
  const production = parseDocument(readFileSync(productionFile, 'utf8'));
  production.set('portrait', portrait);
  await writeFile(productionFile, String(production), 'utf8');

  const produced = join(build, 'produce');
  const effort = options.draft ? 'draft quality, 640x360' : 'final quality, about 2 s a frame and orientation at 1920x1080 on a fast GPU';
  log(`→ Meridian renders ${plans.length === 1 ? 'one world shot' : `${plans.length} world shots`} (${effort})`);
  // A draft is Meridian's own profile; the final quality is the workspace's on top of the master profile.
  const profile = options.draft
    ? ['--profile', 'draft']
    : [
        '--profile',
        'master',
        '--height',
        String(settings.shortSide),
        '--samples',
        String(settings.samples),
        '--rays',
        String(settings.rays),
        '--crf',
        String(settings.crf),
      ];
  const answer = await callMeridian(
    meridianTarget,
    ['produce', productionFile, '--out', produced, ...profile, '--cache', cache],
    { ...meridian, relaySignals: true },
  );
  if (!answer.ok) throw refusal([refusedBy(answer.data, answer.message, plans)]);
  if (answer.data.complete !== true) throw refusal(['Meridian did not complete the production']);

  // The clips by their place in the edit (F11): production.json lists them in edit order with the stage file's names.
  let edited: { id?: unknown; original?: unknown }[];
  try {
    const document = JSON.parse(readFileSync(join(produced, 'production.json'), 'utf8')) as { edit?: { shots?: typeof edited } };
    edited = Array.isArray(document.edit?.shots) ? document.edit.shots : [];
  } catch {
    throw refusal(['Meridian wrote no production.json']);
  }
  if (edited.length !== plans.length) {
    throw refusal([`Meridian's production holds ${edited.length} shots, the storyboard has ${plans.length} world shots`]);
  }
  const clipSource = (plan: WorldShotPlan, index: number, orientation: WorldClipOrientation): string => {
    const entry = edited.find((candidate) => candidate.original === plan.name) ?? edited[index];
    const id = typeof entry?.id === 'string' ? entry.id : '';
    return join(produced, orientation, 'clips', `${id}.mp4`);
  };
  for (const [index, plan] of plans.entries()) {
    for (const orientation of orientations) {
      const file = clipSource(plan, index, orientation);
      if (!existsSync(file) || !statSync(file).isFile()) {
        throw refusal([`${plan.id}: Meridian wrote no ${orientation} clip (${relative(build, file)})`]);
      }
    }
  }

  // The stage record is filed with the clips, so it is checked with them.
  if (!existsSync(join(out, 'stage.json'))) throw refusal(['Meridian wrote no stage.json']);

  // The credits Meridian reports for the sets' references (F16).
  let credits: WorldPlateCredit[] = [];
  const creditsFile = join(produced, 'credits.json');
  if (existsSync(creditsFile)) {
    try {
      credits = creditsOf(JSON.parse(readFileSync(creditsFile, 'utf8')) as Record<string, unknown>);
    } catch {
      throw refusal(['Meridian wrote a credits.json that is no JSON']);
    }
  }

  const record = WorldRenderRecordSchema.parse({
    version: 1,
    meridianVersion: status.version ?? 'unknown',
    quality,
    settings,
    inputHash: worldRenderInputHash(hashInput),
    fps: master.fps,
    sets: setIds,
    shots: plans.map((plan) => ({
      shot: plan.id,
      set: plan.set,
      frames: plan.frames,
      clips: orientations.map((orientation) => ({ orientation, file: worldClipPath(plan.id, orientation) })),
    })),
    credits,
    ...(from ? { continuedFrom: from.episode } : {}),
    ...(options.fresh && paths.series ? { fresh: true } : {}),
  });

  // Everything is rendered: the clips replace the earlier ones, then the stage record, then the record.
  for (const [index, plan] of plans.entries()) {
    for (const orientation of orientations) {
      await installFile(clipSource(plan, index, orientation), join(projectRoot, ...worldClipPath(plan.id, orientation).split('/')));
    }
  }
  await installFile(join(out, 'stage.json'), join(projectRoot, ...worldStageRecordPath.split('/')));
  await writeJsonAtomic(join(projectRoot, ...worldRenderRecordPath.split('/')), record);

  // Clips of shots that are no longer world shots, and of an orientation the project no longer has, are removed.
  const kept = new Set(record.shots.flatMap((shot) => shot.clips.map((clip) => basename(clip.file))));
  for (const name of await readdir(directions).catch(() => [] as string[])) {
    if (/\.(16x9|9x16)\.mp4$/.test(name) && !kept.has(name)) await rm(join(directions, name), { force: true });
  }

  await rm(build, { recursive: true, force: true });

  return {
    kind: 'rendered',
    quality,
    meridianVersion: record.meridianVersion,
    sets: record.sets,
    shots: record.shots.map((shot) => ({ ...shot })),
    ...(viewer ? { viewer } : {}),
  };
}

/** A world shot as `world shots` lists it (RM-WorldShots, ST-263). */
export interface ListedWorldShot {
  shot: string;
  set: string;
  /** The shot's first frame in the film. */
  startFrame: number;
  frames: number;
  /** The master's frame rate. */
  fps: number;
  /** Whether `assets/worlds/<shot>.yaml` is there, checked or not. */
  worldDirection: boolean;
  /** The state of the production's world render, which covers all world shots. */
  worldRender: WorldRenderState;
  /** What inside the shot its world direction can move on. */
  anchors: WorldShotAnchor[];
}

/**
 * Every world shot of the validated storyboard in its order. Meridian is not asked and nothing is written. A project
 * without a world shot lists none; a storyboard that does not validate is refused by throwing.
 */
export async function listWorldShots(root: string, projectDir: string): Promise<ListedWorldShot[]> {
  const { project, worldShots, inputs } = await gatherWorldRender(root, projectDir);
  const projectRoot = project.paths.root;
  const worldRender = worldRenderState(readWorldRenderRecord(projectRoot), inputs, (file) => existsSync(join(projectRoot, file)));
  return worldShots.map((shot) => ({
    shot: shot.id,
    set: shot.refs.sets[0] ?? '',
    startFrame: shot.startFrame,
    frames: shot.durationInFrames,
    fps: project.config.formats.master.fps,
    worldDirection: existsSync(join(projectRoot, worldDirectionPath(shot.id))),
    worldRender,
    // A validated project has its timing.
    anchors: worldShotAnchors(project.effectiveTiming!, shot, project.config.formats.master.fps),
  }));
}

/** The lines `world shots` prints without `--json`, and for a project without a world shot with it too. */
export function worldShotLines(shots: ListedWorldShot[]): string[] {
  if (shots.length === 0) return ['no world shots'];
  return shots.map((shot) =>
    [
      shot.shot,
      `set ${shot.set}`,
      `starts at frame ${shot.startFrame}`,
      `${shot.frames} frames at ${shot.fps} fps`,
      `world direction: ${shot.worldDirection ? 'yes' : 'no'}`,
      `world render: ${shot.worldRender.replace('-', ' ')}`,
    ].join('  '),
  );
}

/** The lines `world render` prints for a result. */
export function worldRenderLines(result: WorldRenderResult): string[] {
  const count = `${result.shots.length} ${result.shots.length === 1 ? 'world shot' : 'world shots'}`;
  if (result.kind === 'current') {
    return [`world render: ${result.shots.length} ${result.shots.length === 1 ? 'shot' : 'shots'} current`];
  }
  if (result.kind === 'planned') return [`✔ ${count} planned, nothing rendered`, `Plan viewer: ${result.viewer}`];
  const lines = [`✔ ${count} rendered in ${result.quality} quality with Meridian ${result.meridianVersion}`];
  for (const shot of result.shots) {
    lines.push(`  ${shot.shot} (set ${shot.set}, ${shot.frames} frames): ${shot.clips.map((clip) => basename(clip.file)).join(', ')}`);
  }
  if (result.viewer) lines.push(`Plan viewer: ${result.viewer}`);
  return lines;
}
