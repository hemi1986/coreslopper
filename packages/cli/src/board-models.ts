import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import {
  ProjectConfigSchema,
  SeriesSchema,
  ValidationError,
  effectiveShotChoice,
  explicitChoice,
  loadModelDefaults,
  loadModelsConfig,
  loadProject,
  modelCatalog,
  modelDefaultsPath,
  operationOfItem,
  readYamlFile,
  releaseStart,
  remainingBudget,
  resetStage,
  resetStagesFrom,
  resolveModel,
  saveState,
  stageViews,
  writeTextAtomic,
  type LoadedProject,
  type ModelChoice,
  type ModelsConfig,
  type ProjectConfig,
  type ResolvedModel,
  type Shot,
} from '@coreslopper/core';
import { modelChoiceInput } from './board-wizard.js';
import { quoteOperation } from './generate.js';
import { choiceProviders } from './new-project.js';
import { buildShotItems, entryShot, fl2vaFromPlain, loadQueue, queueBatchItem, runningPid, updateQueue, type QueueEntry } from './queue.js';
import { loadStatus } from './release-records.js';
import { collectSeriesStatus } from './series.js';

// The models of a production after it was created, and the workspace's default models (ADR 0078). The board is the
// writer: the model choice is the user's, so no agent and no stage calls this. A change never generates anything; what
// the user wants made again goes back into the generation queue, and the assets stage works it.

const STARTED = (entry: QueueEntry) => entry.status === 'passed' || entry.attempts.length > 0;
const PROMPT_FORMS = ['prompt', 'flex', 'fl2va', 'h3'] as const;

type Config = ProjectConfig;

/** What a change of the models would make again in one project. */
export interface ModelChangePlan {
  slug: string;
  title: string;
  /** The shots with an asset the change makes again, in queue order. */
  shots: string[];
  images: number;
  clips: number;
  lipsyncs: number;
  /** Of those, the ones whose own model stays but which start from a picture or clip that is made again. */
  dependents: number;
  /** The planned cost of one attempt each; free on a local, rented or mock provider. */
  estimateUsd: number;
  /** How many of them have no known price or length, so the estimate leaves them out. */
  unpriced: number;
  remainingUsd: number;
  /** Why the models cannot change now. */
  blocked?: string;
  /** Why the assets cannot be made again; the models can still change. */
  regenerateBlocked?: string;
}

interface ProjectChange {
  project: LoadedProject;
  config: Config;
  plan: ModelChangePlan;
  /** Queue ids to generate again, and the items they newly wait for. */
  again: Map<string, string[]>;
  /** Items with nothing generated yet whose model changes: their prompt form may no longer fit. */
  waiting: string[];
  models: ModelsConfig;
}

function withChoice<T extends { providers: Config['providers']; model_choice?: ModelChoice }>(config: T, choice: ModelChoice): T {
  return { ...config, providers: { ...config.providers, ...choiceProviders(choice) }, model_choice: choice };
}

function shotOf(project: LoadedProject, entry: QueueEntry): Shot | undefined {
  const id = entryShot(entry);
  return id ? project.storyboard?.shots.find((shot) => shot.id === id) : undefined;
}

function itemOptions(project: LoadedProject, entry: QueueEntry, config: Config) {
  const item = queueBatchItem(entry);
  const shot = shotOf(project, entry);
  return {
    operation: operationOfItem(item.operation, item.role),
    config,
    ...(shot ? { shot: { id: shot.id, choice: effectiveShotChoice(shot, config.model_choice) } } : {}),
  };
}

/** What an item runs on under a config; undefined when nothing can run it. */
function runsOn(project: LoadedProject, entry: QueueEntry, config: Config, models: ModelsConfig): ResolvedModel | undefined {
  try {
    return resolveModel(modelCatalog(models), itemOptions(project, entry, config));
  } catch {
    return undefined;
  }
}

const identity = (model: ResolvedModel | undefined) => JSON.stringify(model ? [model.provider, model.model, model.params] : null);

/** The files an item starts from, as its item names them. */
function sources(entry: QueueEntry): string[] {
  const references = Array.isArray(entry.item.references) ? entry.item.references : [];
  const guides = Array.isArray(entry.item.guideFrames) ? entry.item.guideFrames.map((guide: { image?: unknown }) => guide.image) : [];
  return [...references, ...guides].filter((path): path is string => typeof path === 'string');
}

async function planProject(dir: string, choice: ModelChoice, models: ModelsConfig): Promise<ProjectChange> {
  const project = await loadProject(dir);
  const config = withChoice(project.config, choice);
  const items = [...loadQueue(project.paths.assets).items].sort((a, b) => a.order - b.order);
  // Characters, sets and voices stay as they are: only what belongs to a shot is made again.
  const shotItems = items.filter((entry) => shotOf(project, entry));
  const moved = shotItems.filter((entry) => identity(runsOn(project, entry, project.config, models)) !== identity(runsOn(project, entry, config, models)));
  const again = new Map<string, string[]>(moved.filter(STARTED).map((entry) => [entry.id, []]));
  const direct = again.size;
  // A clip starts from its keyframe, a continued clip from the clip before it: made again with it, or the film would
  // still show the old picture.
  for (let grew = true; grew; ) {
    grew = false;
    for (const entry of shotItems) {
      if (!STARTED(entry)) continue;
      const from = shotItems.filter((other) => other !== entry && again.has(other.id) && (entry.after.includes(other.id) || sources(entry).includes(other.out)));
      if (!from.length) continue;
      const waits = again.get(entry.id);
      const next = from.map((other) => other.id);
      if (waits && next.every((id) => waits.includes(id))) continue;
      again.set(entry.id, next);
      grew = true;
    }
  }

  const chosen = shotItems.filter((entry) => again.has(entry.id));
  let estimateUsd = 0;
  let unpriced = 0;
  for (const entry of chosen) {
    try {
      const quote = quoteOperation(itemOptions(project, entry, config).operation, { ...itemOptions(project, entry, config), models });
      const units = quote.pricing.unit === 'second' ? entry.item.durationSeconds : 1;
      if (typeof units === 'number') estimateUsd += quote.cost(units);
      else if (quote.pricing.usd > 0) unpriced += 1;
    } catch {
      unpriced += 1;
    }
  }
  const pid = runningPid(project.paths.assets);
  const regenerateBlocked = await regenerationBlocked(project);
  return {
    project,
    config,
    models,
    again,
    waiting: moved.filter((entry) => !STARTED(entry)).map((entry) => entry.id),
    plan: {
      slug: config.slug,
      title: config.title,
      shots: [...new Set(chosen.map((entry) => entryShot(entry)!))],
      images: chosen.filter((entry) => entry.kind === 'image').length,
      clips: chosen.filter((entry) => entry.kind === 'clip' && entry.item.operation !== 'lipSync').length,
      lipsyncs: chosen.filter((entry) => entry.item.operation === 'lipSync').length,
      dependents: again.size - direct,
      estimateUsd,
      unpriced,
      remainingUsd: remainingBudget(project.state),
      ...(pid !== undefined ? { blocked: `${config.slug}: the generation queue is running (pid ${pid}); change the models when it has ended.` } : {}),
      ...(regenerateBlocked ? { regenerateBlocked } : {}),
    },
  };
}

/** Assets are not made again under a running stage, nor once the release is approved or has started. */
async function regenerationBlocked(project: LoadedProject): Promise<string | undefined> {
  const { slug } = project.config;
  const running = stageViews(project.state).find((stage) => stage.status === 'running');
  if (running) return `${slug}: the stage ${running.id} is running; generate again when it has ended.`;
  const status = await loadStatus(project.paths.root);
  const start = releaseStart(status);
  if (start) return `${slug}: the release has started (${start}), so its assets are not made again.`;
  if (status.approval) return `${slug}: the release is approved; revoke the approval first, or the autopilot posts the old videos.`;
  return undefined;
}

/** Whether an item's prompt form runs on a model, by the rules `generate` checks before a call. */
function promptFits(entry: QueueEntry, model: ResolvedModel | undefined): boolean {
  if (!model || model.provider === 'mock') return true;
  if (entry.item.fl2va !== undefined || (entry.item.flex !== undefined && entry.item.operation === 'lipSync')) return model.h3Max === true;
  return entry.item.h3 === undefined || model.h3 !== undefined;
}

/**
 * The prompt fields of a clip for its new model. A prompt `queue add` built from the storyboard is built again; one
 * written by hand stays while the model takes its form, else the agent rewrites it (`needsPrompt`).
 */
async function promptFor(change: ProjectChange, entry: QueueEntry): Promise<{ prompt?: Record<string, unknown>; needsPrompt?: string }> {
  const { project, config, models } = change;
  const shot = shotOf(project, entry);
  const model = runsOn(project, entry, config, models);
  const written = shot?.prompts?.video;
  const built =
    entry.kind === 'clip' && shot && written !== undefined && entry.id === `clip:${shot.id}` &&
    (entry.item.prompt === written ||
      [true, false].some((endFrame) => entry.item.fl2va !== undefined && JSON.stringify(entry.item.fl2va) === JSON.stringify(fl2vaFromPlain(written, { endFrame }))));
  if (built) {
    try {
      const { items } = await buildShotItems({ ...project, config }, { kind: 'clip', shots: [shot.id] });
      const fresh = items.find((item) => item.id === entry.id) as Record<string, unknown> | undefined;
      if (fresh && fresh.operation === entry.item.operation) {
        return { prompt: Object.fromEntries(PROMPT_FORMS.filter((form) => fresh[form] !== undefined).map((form) => [form, fresh[form]])) };
      }
    } catch {
      // The storyboard cannot build the item now; what the item holds decides below.
    }
  }
  return promptFits(entry, model) ? {} : { needsPrompt: `the model changed to ${model!.label}, which does not take this prompt form; rewrite the prompt (queue retry --prompt)` };
}

async function writeConfig(path: string, choice: ModelChoice, check: (value: unknown) => unknown): Promise<void> {
  const document = parseDocument(await readFile(path, 'utf8'));
  for (const [group, provider] of Object.entries(choiceProviders(choice))) document.setIn(['providers', group], provider);
  document.set('model_choice', document.createNode(choice));
  check(document.toJS());
  await writeTextAtomic(path, document.toString());
}

async function applyProject(change: ProjectChange, choice: ModelChoice, regenerate: boolean): Promise<void> {
  const { project, again } = change;
  const redo = regenerate ? again : new Map<string, string[]>();
  const touched = loadQueue(project.paths.assets).items.filter((entry) => redo.has(entry.id) || change.waiting.includes(entry.id));
  const prompts = new Map(await Promise.all(touched.map(async (entry) => [entry.id, await promptFor(change, entry)] as const)));
  // The queue and the state first, the choice last: after a crash in between, the same change still sees the old models.
  if (touched.length) {
    updateQueue(project.paths.assets, (queue) => {
      let order = Math.max(0, ...queue.items.map((item) => item.order));
      for (const entry of [...queue.items].sort((a, b) => a.order - b.order)) {
        const next = prompts.get(entry.id);
        if (!next) continue;
        if (next.prompt) {
          for (const form of PROMPT_FORMS) delete entry.item[form];
          Object.assign(entry.item, next.prompt);
        }
        const waits = redo.get(entry.id);
        if (waits) {
          entry.attempt = Math.max(entry.attempt, ...entry.attempts.map((attempt) => attempt.n)) + 1;
          entry.after = [...new Set([...entry.after, ...waits])];
          entry.order = order += 1;
          entry.status = 'pending';
          entry.note = 'the models changed: generated again';
          delete entry.error;
          delete entry.focus;
          delete entry.provider;
        }
        if (next.needsPrompt) {
          entry.status = 'needs-fix';
          entry.note = next.needsPrompt;
        }
      }
    });
  }
  if (redo.size) {
    // The user asked for new assets, so a skipped assets stage opens too; a later skipped stage stays skipped.
    resetStage(project.state, 'assets');
    resetStagesFrom(project.state, 'assets');
    await saveState(project.paths.state, project.state);
  }
  await writeConfig(join(project.paths.root, 'project.yaml'), choice, (value) => ProjectConfigSchema.parse(value));
}

export interface ProductionModels {
  slug: string;
  title: string;
  /** A pick for every group, also where the file names none. */
  modelChoice: ModelChoice;
  /** A series: its episodes that exist. */
  episodes?: { slug: string; title: string; episode: number }[];
}

const isSeries = (dir: string) => existsSync(join(dir, 'series.yaml'));

async function seriesEpisodes(dir: string): Promise<{ slug: string; title: string; episode: number }[]> {
  return (await collectSeriesStatus(dir)).episodes.flatMap((episode) => (episode.slug ? [{ slug: episode.slug, title: episode.title, episode: episode.episode }] : []));
}

export async function productionModels(root: string, dir: string): Promise<ProductionModels> {
  const catalog = modelCatalog(await loadModelsConfig(root));
  if (!isSeries(dir)) {
    const { config } = await loadProject(dir);
    return { slug: config.slug, title: config.title, modelChoice: explicitChoice(catalog, config) };
  }
  const series = await readYamlFile(join(dir, 'series.yaml'), SeriesSchema);
  return { slug: series.slug, title: series.title, modelChoice: explicitChoice(catalog, series), episodes: await seriesEpisodes(dir) };
}

export interface ModelChangeInput {
  modelChoice?: unknown;
  /** Only say what the change would make again; write nothing. */
  preview?: unknown;
  /** A project: make the assets again whose model changes. Required once there are any. */
  regenerate?: unknown;
  /** A series: the episodes that take the change along, each with its own `regenerate`. */
  episodes?: unknown;
}

export interface ModelChangeResult {
  /** Per project the change reaches: the project itself, or the chosen episodes of a series (every one in a preview). */
  plans: ModelChangePlan[];
  changed: boolean;
  /** The projects whose assets went back into the queue. */
  regenerating: string[];
}

/** The answer to "generate again?", required once a project has assets the change would make again. */
function answer(plan: ModelChangePlan, value: unknown): boolean {
  if (value !== undefined && typeof value !== 'boolean') throw new ValidationError('regenerate is true or false');
  if (!plan.shots.length) return false;
  if (value === undefined) throw new ValidationError(`${plan.slug} has assets of ${plan.shots.length} shot(s) on the old models: say whether to generate them again`);
  if (value && plan.regenerateBlocked) throw new ValidationError(plan.regenerateBlocked);
  return value;
}

/**
 * Change the models of a project or a series, or only say what that means (`preview`). A project whose shots have
 * assets on another model needs the user's answer whether to make them again; without them the models just change. A
 * series changes its canon's models for new episodes, and those of the existing episodes the user chose. Everything is
 * checked before the first file is written.
 */
export async function changeModels(root: string, dir: string, input: ModelChangeInput): Promise<ModelChangeResult> {
  const choice = await modelChoiceInput(root, input.modelChoice);
  if (!choice) throw new ValidationError('the model choice is missing');
  const models = await loadModelsConfig(root);
  const series = isSeries(dir);
  const episodes = series ? (await seriesEpisodes(dir)).map((episode) => episode.slug) : [];
  const chosen = new Map<string, unknown>();
  if (!series) chosen.set(basename(dir), input.regenerate);
  else if (input.preview === true) for (const slug of episodes) chosen.set(slug, undefined);
  else {
    if (input.episodes !== undefined && !Array.isArray(input.episodes)) throw new ValidationError('episodes is a list of { slug, regenerate }');
    for (const entry of (input.episodes ?? []) as { slug?: unknown; regenerate?: unknown }[]) {
      if (typeof entry?.slug !== 'string' || !episodes.includes(entry.slug)) throw new ValidationError(`${String(entry?.slug)} is not an episode of this series`);
      chosen.set(entry.slug, entry.regenerate);
    }
  }
  const changes = await Promise.all([...chosen.keys()].map((slug) => planProject(join(root, 'projects', slug), choice, models)));
  const plans = changes.map((change) => change.plan);
  if (input.preview === true) return { plans, changed: false, regenerating: [] };

  const blocked = plans.find((plan) => plan.blocked);
  if (blocked) throw new ValidationError(blocked.blocked!);
  const answers = [...chosen.values()].map((value, index) => answer(changes[index]!.plan, value));
  if (series) await writeConfig(join(dir, 'series.yaml'), choice, (value) => SeriesSchema.parse(value));
  for (const [index, change] of changes.entries()) await applyProject(change, choice, answers[index]!);
  return { plans, changed: true, regenerating: plans.filter((_, index) => answers[index]).map((plan) => plan.slug) };
}

/** Save the models a new production starts with; existing ones keep theirs. */
export async function saveModelDefaults(root: string, input: { modelChoice?: unknown }): Promise<{ modelChoice?: ModelChoice }> {
  const choice = await modelChoiceInput(root, input.modelChoice);
  if (!choice) throw new ValidationError('the model choice is missing');
  const header = '# The models a new production starts with (the board: Production, Default models). Existing productions keep theirs.\n';
  await writeTextAtomic(modelDefaultsPath(root), header + stringify({ version: 1, model_choice: choice }));
  const saved = await loadModelDefaults(root);
  return saved ? { modelChoice: saved } : {};
}
