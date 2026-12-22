import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { ValidationError, formatZodError } from './errors.js';
import { kindProfile } from './kind-profile.js';
import { mergeSplitOverrides, mergeTiming, postCreditsIdClashes, splitOverrides, withPostCredits } from './timing.js';
import {
  BrandKitSchema,
  CharacterBibleSchema,
  ModelChoiceSchema,
  ModelsConfigSchema,
  type ModelChoice,
  ProjectConfigSchema,
  ReleaseStatusSchema,
  ScriptSchema,
  SeriesSchema,
  SeriesStateSchema,
  SetBibleSchema,
  StateSchema,
  StoryboardSchema,
  StyleBibleSchema,
  TakesSchema,
  TimingOverridesSchema,
  TimingSchema,
  type BrandKit,
  type CharacterBible,
  type ModelsConfig,
  type Format,
  type ProjectConfig,
  type ProjectKind,
  type Script,
  type Series,
  type SeriesState,
  type SetBible,
  type State,
  type Storyboard,
  type StyleBible,
  type Takes,
  type Timing,
  type TimingOverrides,
} from './schema.js';
import { POST_CREDITS_SCENE_ARTIFACT, createInitialState, hasPostCreditsScene, migrateState, removePostCreditsScene } from './state.js';
import { hashObject } from './hash.js';
import { releaseStart } from './release-start.js';

export interface ProjectPaths {
  root: string;
  config: string;
  state: string;
  brief: string;
  treatment: string;
  lyrics: string;
  song: string;
  /** Episode script. */
  script: string;
  /** Episode takes registry (`takes.json`). */
  takes: string;
  timing: string;
  overrides: string;
  effectiveTiming: string;
  /** A music video only: the timing of its post-credits track, from 0 (`post-credits-track`, ADR 0063). */
  postCreditsTiming: string;
  storyboard: string;
  storyboardMd: string;
  /** For an episode, the canon's style bible in the series folder. */
  style: string;
  /** For an episode, the canon's character bible in the series folder. */
  characters: string;
  /** Episode only: the series folder that holds the canon. */
  series?: string;
  /** Episode only: `series.yaml` of the series. */
  seriesConfig?: string;
  /** sets.yaml: the canon's set bible for an episode, the project's own (optional) for a music video. */
  sets?: string;
  review: string;
  contactSheet: string;
  renders: string;
  assets: string;
  manifest: string;
}

/**
 * The folder of a series canon. A series is a project of its own,
 * `projects/<slug>/` with a series.yaml, next to its episodes (ADR 0035).
 */
export function seriesDir(projectDir: string, series: string): string {
  return join(dirname(resolve(projectDir)), series);
}

/**
 * Paths of a project's artifacts. With an episode config, style, characters,
 * and sets point into the series canon instead of the project.
 */
export function projectPaths(projectDir: string, config?: Pick<ProjectConfig, 'kind' | 'series'>): ProjectPaths {
  const root = resolve(projectDir);
  const canon = kindProfile(config?.kind).canon === 'series' && config?.series ? seriesDir(root, config.series) : undefined;
  return {
    root,
    config: join(root, 'project.yaml'),
    state: join(root, 'state.json'),
    brief: join(root, 'brief.md'),
    treatment: join(root, 'treatment.md'),
    lyrics: join(root, 'lyrics.txt'),
    song: join(root, 'song.json'),
    script: join(root, 'script.yaml'),
    takes: join(root, 'takes.json'),
    timing: join(root, 'timing.json'),
    overrides: join(root, 'timing.overrides.json'),
    effectiveTiming: join(root, 'timing.effective.json'),
    postCreditsTiming: join(root, 'timing.post-credits.json'),
    storyboard: join(root, 'storyboard.yaml'),
    storyboardMd: join(root, 'storyboard.md'),
    style: join(canon ?? root, 'style.yaml'),
    characters: join(canon ?? root, 'characters.yaml'),
    sets: join(canon ?? root, 'sets.yaml'),
    ...(canon ? { series: canon, seriesConfig: join(canon, 'series.yaml') } : {}),
    review: join(root, 'review'),
    contactSheet: join(root, 'review', 'contact-sheet.svg'),
    renders: join(root, 'renders'),
    assets: join(root, 'assets'),
    manifest: join(root, 'assets', 'manifest.jsonl'),
  };
}

/** The project's audio relative to the project: the song, or the episode track of an episode or a meme. */
export function projectAudioPath(config: Pick<ProjectConfig, 'kind'>): string {
  return isScriptedKind(config.kind) ? 'audio/episode.wav' : 'audio/song.wav';
}

/** Kinds whose audio is built from a script, takes, and an episode track instead of a song. */
export function isScriptedKind(kind: ProjectKind | undefined): boolean {
  return kindProfile(kind).toneSource === 'script';
}

/** The folder under `templates/` a project of this kind is created from. */
export function projectTemplate(kind: ProjectKind | undefined): string {
  if (kind === 'episode') return 'episode';
  if (kind === 'meme') return 'meme';
  return 'project';
}

/** Format ID for an aspect ratio, as used in render file names: "9:16" -> "9x16". */
export function formatId(aspect: Format['aspect']): string {
  return aspect.replace(':', 'x');
}

export async function readYamlFile<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    throw new ValidationError(`Cannot read ${path}: ${(error as Error).message}`);
  }
  return parseYamlText(raw, path, schema);
}

/** YAML text checked by a schema, with the errors `readYamlFile` gives for the file at `path`. */
export function parseYamlText<T>(raw: string, path: string, schema: z.ZodType<T>): T {
  let data: unknown;
  try {
    data = parseYaml(raw);
  } catch (error) {
    throw new ValidationError(`Invalid YAML in ${path}: ${(error as Error).message}`);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ValidationError(`Invalid ${path}`, formatZodError(result.error));
  }
  return result.data;
}

export async function readJsonFile<T>(path: string, schema: z.ZodType<T>): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch (error) {
    throw new ValidationError(`Cannot read ${path}: ${(error as Error).message}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch (error) {
    throw new ValidationError(`Invalid JSON in ${path}: ${(error as Error).message}`);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ValidationError(`Invalid ${path}`, formatZodError(result.error));
  }
  return result.data;
}

export async function ensureDir(path: string): Promise<void> {
  await mkdir(path, { recursive: true });
}

export async function writeTextAtomic(path: string, content: string): Promise<void> {
  await ensureDir(dirname(path));
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(temporary, content, 'utf8');
  await rename(temporary, path);
}

export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await writeTextAtomic(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function pathExists(path: string): boolean {
  return existsSync(path);
}

export function repoRoot(start = process.cwd()): string {
  let current = resolve(start);
  while (true) {
    const packagePath = join(current, 'package.json');
    if (existsSync(packagePath)) {
      try {
        const parsed = JSON.parse(readFileSync(packagePath, 'utf8')) as { name?: string };
        if (parsed.name === 'coreslopper') return current;
      } catch {
        // Keep walking.
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new ValidationError(`Could not find the coreslopper repository root from ${start}.`);
    }
    current = parent;
  }
}

export interface LoadedProject {
  config: ProjectConfig;
  state: State;
  timing?: Timing;
  overrides: TimingOverrides;
  effectiveTiming?: Timing;
  storyboard?: Storyboard;
  style?: StyleBible;
  characters?: CharacterBible;
  /** Episode only: the series config of the canon. */
  series?: Series;
  /** The sets, plates, and props: the canon's sets.yaml for an episode, the project's optional sets.yaml for a music video. */
  sets?: SetBible;
  /** An episode's or a meme's script; a music video's post-credits scene, only while script.yaml is the scene the hook accepted (ADR 0063). */
  script?: Script;
  /** An episode's or a meme's takes; a music video's, only while it has a post-credits scene. */
  takes?: Takes;
  /**
   * A music video only: the timing of its post-credits track, from 0, while it
   * was built from the recorded scene. The effective timing then carries the
   * scene after the song (ADR 0063).
   */
  postCreditsTiming?: Timing;
  /**
   * A music video only: the ids of timing overrides for its recorded
   * post-credits scene that the effective timing leaves out, because the
   * scene's track is not built from the recorded scene (not yet, or stale).
   */
  waitingSceneOverrides?: string[];
  /**
   * A music video only: the ids of timing overrides that are no section or line
   * of the song or of its post-credits scene (a scene line renamed or removed,
   * the scene removed). The effective timing leaves them out; `validate` refuses them.
   */
  unknownOverrides?: string[];
  paths: ProjectPaths;
}

/**
 * Load a project. An episode's style, characters, and sets come from its
 * series canon; the storyboard's `style` and `characters` path fields are not
 * used, so an episode cannot redirect its canon.
 */
/**
 * Load a project. `configText` stands in for project.yaml's text on disk: a
 * dry run of the spoken-text migration loads the project as its planned
 * rename of project.yaml would leave it (ADR 0064).
 */
export async function loadProject(projectDir: string, options: { configText?: string } = {}): Promise<LoadedProject> {
  const configPath = projectPaths(projectDir).config;
  const config =
    options.configText === undefined
      ? await readYamlFile(configPath, ProjectConfigSchema)
      : parseYamlText(options.configText, configPath, ProjectConfigSchema);
  const paths = projectPaths(projectDir, config);
  const state = pathExists(paths.state)
    ? migrateState(await readJsonFile(paths.state, StateSchema), config)
    : createInitialState(config, config.workflow.version);
  const timing = pathExists(paths.timing) ? await readJsonFile(paths.timing, TimingSchema) : undefined;
  const overrides = pathExists(paths.overrides)
    ? await readJsonFile(paths.overrides, TimingOverridesSchema)
    : TimingOverridesSchema.parse({});
  const storyboard = pathExists(paths.storyboard)
    ? await readYamlFile(paths.storyboard, StoryboardSchema)
    : undefined;
  const style = pathExists(paths.style) ? await readYamlFile(paths.style, StyleBibleSchema) : undefined;
  const characters = pathExists(paths.characters)
    ? await readYamlFile(paths.characters, CharacterBibleSchema)
    : undefined;

  const sets = paths.sets && pathExists(paths.sets) ? await readYamlFile(paths.sets, SetBibleSchema) : undefined;

  if (!isScriptedKind(config.kind)) {
    const script = await acceptedScene(state, paths);
    const takes = script && pathExists(paths.takes) ? await readJsonFile(paths.takes, TakesSchema) : undefined;
    const built = script && timing ? await builtSceneTiming(state, paths) : undefined;
    // A track whose ids clash with the song's is no part of the video; validate names the clash.
    const postCreditsTiming = built && timing && postCreditsIdClashes(timing, built).length === 0 ? built : undefined;
    const base = timing && postCreditsTiming ? withPostCredits(timing, postCreditsTiming) : timing;
    // An override of an id the effective timing does not hold is left out: a scene's waits for its next build.
    // When the rest does not merge, the unknown ids are named first (ST-103).
    const scene = base ? splitOverrides(overrides, base, postCreditsSceneIds(script)) : undefined;
    const effectiveTiming = base && scene ? mergeSplitOverrides(base, scene, hasPostCreditsScene(state)) : undefined;
    return {
      config,
      state,
      timing,
      overrides,
      effectiveTiming,
      storyboard,
      style,
      characters,
      sets,
      script,
      ...(takes ? { takes } : {}),
      ...(postCreditsTiming ? { postCreditsTiming } : {}),
      ...(scene && scene.waiting.length > 0 ? { waitingSceneOverrides: scene.waiting } : {}),
      ...(scene && scene.unknown.length > 0 ? { unknownOverrides: scene.unknown } : {}),
      paths,
    };
  }
  const effectiveTiming = timing ? mergeTiming(timing, overrides) : undefined;
  const script = pathExists(paths.script) ? await readYamlFile(paths.script, ScriptSchema) : undefined;
  const takes = pathExists(paths.takes) ? await readJsonFile(paths.takes, TakesSchema) : undefined;
  if (config.kind === 'meme') {
    // A meme has no series: its bibles are its own, written after the script.
    return { config, state, timing, overrides, effectiveTiming, storyboard, style, characters, sets, script, takes, paths };
  }

  if (!paths.seriesConfig || !pathExists(paths.seriesConfig)) {
    throw new ValidationError(
      `Episode "${config.slug}" belongs to series "${config.series}", but ${paths.seriesConfig ?? 'its series.yaml'} does not exist.`,
    );
  }
  const series = await readYamlFile(paths.seriesConfig, SeriesSchema);

  return {
    config,
    state,
    timing,
    overrides,
    effectiveTiming,
    storyboard,
    style,
    characters,
    series,
    sets,
    script,
    takes,
    paths,
  };
}

/** What a post-credits scene is recorded by: the hash of its parsed script, so a comment or a reformat changes nothing. */
export function postCreditsSceneHash(script: Script): string {
  return hashObject(script);
}

/** A music video's script.yaml as it is on disk, checked by the schema; undefined when there is none. The hook and `validate` read it, nothing else. */
export async function readSceneFile(paths: Pick<ProjectPaths, 'script'>): Promise<Script | undefined> {
  return pathExists(paths.script) ? readYamlFile(paths.script, ScriptSchema) : undefined;
}

/**
 * A music video's post-credits scene, as every consumer sees it: script.yaml
 * only while it is the scene the hook accepted (its hash is the recorded
 * one). A script.yaml without a record, with another hash, or that fails the
 * schema is no scene: `validate` names it, and `post-credits remove` deletes it.
 *
 * A recorded scene whose script.yaml was deleted by hand loses the scene as
 * `post-credits remove` would remove it, in memory; the next state write saves
 * it, and the release status saves it before the release can start
 * (`release-records.ts`). Once the release has started nothing changes: the
 * scene stays recorded, and `validate` names the missing file.
 */
async function acceptedScene(state: State, paths: ProjectPaths): Promise<Script | undefined> {
  if (!pathExists(paths.script)) {
    if (hasPostCreditsScene(state) && !(await releaseHasStarted(paths))) removePostCreditsScene(state);
    return undefined;
  }
  if (!hasPostCreditsScene(state)) return undefined;
  const script = await readSceneFile(paths).catch((error: unknown) => {
    if (error instanceof ValidationError) return undefined;
    throw error;
  });
  return script && postCreditsSceneHash(script) === state.artifacts[POST_CREDITS_SCENE_ARTIFACT] ? script : undefined;
}

/**
 * The timing of a music video's post-credits track, only while
 * `post-credits-track` built it from the recorded scene: a track of an older
 * scene is no part of the video until it is built again.
 */
async function builtSceneTiming(state: State, paths: ProjectPaths): Promise<Timing | undefined> {
  if (!pathExists(paths.postCreditsTiming)) return undefined;
  const timing = await readJsonFile(paths.postCreditsTiming, TimingSchema).catch((error: unknown) => {
    if (error instanceof ValidationError) return undefined;
    throw error;
  });
  return timing?.meta.scene === state.artifacts[POST_CREDITS_SCENE_ARTIFACT] ? timing : undefined;
}

/** The ids of a music video's recorded post-credits scene: its scenes and its lines. */
export function postCreditsSceneIds(script?: Script): Set<string> {
  const ids = new Set<string>();
  for (const scene of script?.scenes ?? []) {
    ids.add(scene.id);
    for (const line of scene.lines) ids.add(line.id);
  }
  return ids;
}

/** Whether the release status holds a done mark or a live URL; read without its lock, as the file is written atomically. */
async function releaseHasStarted(paths: Pick<ProjectPaths, 'review'>): Promise<boolean> {
  const statusPath = join(paths.review, 'release-status.json');
  return pathExists(statusPath) && releaseStart(await readJsonFile(statusPath, ReleaseStatusSchema)) !== undefined;
}

export async function saveState(path: string, state: State): Promise<void> {
  await writeJsonAtomic(path, state);
}

export async function writeEffectiveTiming(project: LoadedProject): Promise<void> {
  if (!project.effectiveTiming) return;
  await writeJsonAtomic(project.paths.effectiveTiming, project.effectiveTiming);
}

export async function loadModelsConfig(root = repoRoot()): Promise<ModelsConfig> {
  return readYamlFile(join(root, 'config', 'models.yaml'), ModelsConfigSchema);
}

/** `config/model-choice.yaml`: the workspace's default models, which a new production starts with (ADR 0078). */
export const ModelDefaultsSchema = z.object({ version: z.literal(1).default(1), model_choice: ModelChoiceSchema }).strict();

/** The workspace's default model choice, or undefined when none is saved. */
export async function loadModelDefaults(root = repoRoot()): Promise<ModelChoice | undefined> {
  const path = modelDefaultsPath(root);
  return existsSync(path) ? (await readYamlFile(path, ModelDefaultsSchema)).model_choice : undefined;
}

export function modelDefaultsPath(root: string): string {
  return join(root, 'config', 'model-choice.yaml');
}

export const DefaultsSchema = z.object({
  version: z.literal(1).default(1),
  formats: z.object({
    master: z.object({
      aspect: z.string().default('16:9'),
      width: z.number().int().positive().default(1920),
      height: z.number().int().positive().default(1080),
      fps: z.number().int().positive().default(30),
    }),
    derivatives: z
      .array(
        z.object({
          aspect: z.string(),
          width: z.number().int().positive(),
          height: z.number().int().positive(),
        }),
      )
      .default([
        { aspect: '9:16', width: 1080, height: 1920 },
        { aspect: '1:1', width: 1080, height: 1080 },
      ]),
  }),
  budget: z.object({
    minimum_usd: z.number().positive().default(5),
    suggested_usd: z.number().positive().default(50),
  }),
  render: z.object({
    loudness_lufs: z.number().default(-14),
    /** Integrated loudness every episode speech take is mixed at, before the mix is levelled. */
    speech_lufs: z.number().default(-20),
    true_peak_dbtp: z.number().default(-1),
    video_bitrate: z.string().default('12M'),
  }),
  /** The Short target: the length `short` aims at; a cut outside it warns, 60 s stays the limit. */
  shorts: z
    .object({
      target_seconds: z
        .object({
          min: z.number().min(1).default(10),
          max: z.number().max(60).default(20),
        })
        .refine((target) => target.min < target.max, { message: 'min must be below max' })
        .default({ min: 10, max: 20 }),
    })
    .default({ target_seconds: { min: 10, max: 20 } }),
  /** The board's hosted agent sessions (ADR 0069): `agent: false` leaves the board with the command to copy only. */
  board: z.object({ agent: z.boolean().default(true) }).default({ agent: true }),
  /**
   * The final quality Meridian renders plates and world shots with (ADR 0075, feature `meridian`): `samples` and `rays`
   * are its `--samples` and `--rays`, `crf` the clips' quality. A workspace whose file lacks the block gets these.
   */
  meridian: z
    .object({
      samples: z.number().int().min(1).max(256).default(48),
      rays: z.number().int().min(64).max(4096).multipleOf(64).default(512),
      crf: z.number().int().min(0).max(30).default(14),
    })
    .default({ samples: 48, rays: 512, crf: 14 }),
  asset_batch_size: z.number().int().positive().default(5),
  retries: z.object({
    max_attempts: z.number().int().positive().default(4),
    base_delay_ms: z.number().int().positive().default(1000),
    request_timeout_ms: z.number().int().positive().default(180_000),
  }),
});

export type Defaults = z.infer<typeof DefaultsSchema>;

export async function loadDefaults(root = repoRoot()): Promise<Defaults> {
  return readYamlFile(join(root, 'config', 'defaults.yaml'), DefaultsSchema);
}

export interface ResolvedBrand {
  kit: BrandKit;
  /** Absolute directory that holds brand.yaml; font and logo paths are relative to it. */
  dir: string;
  /** `project` for `<project>/brand/brand.yaml`, `repo` for `brand/<id>/brand.yaml`. */
  origin: 'project' | 'repo';
}

/**
 * Brand kit for a project: a project-local `brand/brand.yaml` overrides the
 * shared `brand/<project.brand>/brand.yaml` from the workspace. Returns
 * undefined when neither exists.
 */
export async function loadBrand(projectDir: string, brandId?: string, root = repoRoot()): Promise<ResolvedBrand | undefined> {
  const local = join(resolve(projectDir), 'brand');
  if (existsSync(join(local, 'brand.yaml'))) {
    return { kit: await readYamlFile(join(local, 'brand.yaml'), BrandKitSchema), dir: local, origin: 'project' };
  }
  if (brandId) {
    const shared = join(root, 'brand', brandId);
    if (existsSync(join(shared, 'brand.yaml'))) {
      return { kit: await readYamlFile(join(shared, 'brand.yaml'), BrandKitSchema), dir: shared, origin: 'repo' };
    }
  }
  return undefined;
}

export interface SeriesPaths {
  root: string;
  config: string;
  state: string;
  bible: string;
  style: string;
  characters: string;
  sets: string;
  /** Canon generations land here before the skill files them under characters/ and sets/; gitignored. */
  assets: string;
  manifest: string;
}

export function seriesPaths(seriesRoot: string): SeriesPaths {
  const root = resolve(seriesRoot);
  return {
    root,
    config: join(root, 'series.yaml'),
    state: join(root, 'state.json'),
    bible: join(root, 'bible.md'),
    style: join(root, 'style.yaml'),
    characters: join(root, 'characters.yaml'),
    sets: join(root, 'sets.yaml'),
    assets: join(root, 'assets'),
    manifest: join(root, 'assets', 'manifest.jsonl'),
  };
}

export function createSeriesState(series: Pick<Series, 'slug' | 'budget_usd'>): SeriesState {
  return {
    version: 1,
    series: series.slug,
    budget: { totalUsd: series.budget_usd ?? 0, spentUsd: 0, reservedUsd: 0 },
    updatedAt: new Date().toISOString(),
  };
}

export interface LoadedSeries {
  series: Series;
  /** The canon spend; an initial state when state.json does not exist yet. */
  state: SeriesState;
  paths: SeriesPaths;
}

export async function loadSeries(seriesRoot: string): Promise<LoadedSeries> {
  const paths = seriesPaths(seriesRoot);
  const series = await readYamlFile(paths.config, SeriesSchema);
  const state = pathExists(paths.state) ? await readJsonFile(paths.state, SeriesStateSchema) : createSeriesState(series);
  return { series, state, paths };
}
