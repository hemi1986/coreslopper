import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  CharacterBibleSchema,
  ProjectConfigSchema,
  SeriesSchema,
  SetBibleSchema,
  ValidationError,
  formatUsd,
  loadProject,
  loadSeries,
  nextStage,
  readYamlFile,
  repoRoot,
  uncommittedBudget,
  type ProjectConfig,
  type Series,
  kindProfile,
} from '@coreslopper/core';
import { formatSeconds } from './utils.js';

export interface EpisodeStatus {
  episode: number;
  title: string;
  slug?: string;
  stage?: string;
  status?: string;
  next?: string;
  spentUsd?: number;
  budgetUsd?: number;
  durationSeconds?: number;
  error?: string;
}

/** How much of a series budget is committed: canon spend plus every episode's budget. */
export interface SeriesBudget {
  totalUsd?: number;
  canonSpentUsd: number;
  episodeBudgetsUsd: number;
  /** Undefined without a series budget. */
  remainingUsd?: number;
}

/** The episode projects of a series: its siblings in `projects/` whose project.yaml names it. */
export async function episodeConfigs(seriesDir: string, slug: string) {
  const projectsDir = dirname(resolve(seriesDir));
  const configs: Array<{ dir: string; config: ProjectConfig }> = [];
  for (const entry of existsSync(projectsDir) ? readdirSync(projectsDir, { withFileTypes: true }) : []) {
    if (!entry.isDirectory()) continue;
    const dir = join(projectsDir, entry.name);
    if (!existsSync(join(dir, 'project.yaml'))) continue;
    try {
      const config = await readYamlFile(join(dir, 'project.yaml'), ProjectConfigSchema);
      if (kindProfile(config.kind).canon === 'series' && config.series === slug && config.episode !== undefined) configs.push({ dir, config });
    } catch {
      // A broken project.yaml belongs to that project's validation.
    }
  }
  return configs;
}

export async function seriesBudget(seriesDir: string): Promise<SeriesBudget> {
  const { series, state } = await loadSeries(seriesDir);
  const episodeBudgetsUsd = await committedEpisodeBudgets(seriesDir, series.slug);
  const canonSpentUsd = state.budget.spentUsd;
  return {
    totalUsd: series.budget_usd,
    canonSpentUsd,
    episodeBudgetsUsd,
    remainingUsd:
      series.budget_usd === undefined
        ? undefined
        : uncommittedBudget(series.budget_usd, canonSpentUsd, episodeBudgetsUsd, state.budget.reservedUsd),
  };
}

/** The budget every created episode of a series has already claimed. */
export async function committedEpisodeBudgets(seriesDir: string, slug: string): Promise<number> {
  return (await episodeConfigs(seriesDir, slug)).reduce((sum, { config }) => sum + config.budget_usd, 0);
}

export interface SeriesStatus {
  series: Series;
  budget: SeriesBudget;
  dir: string;
  characters: { id: string; face: string; voice: 'ok' | 'missing' | 'none'; refs: number }[];
  sets: { id: string; refs: number; plates: number }[];
  /** Prop references and how many of their reference images exist. */
  props: { id: string; refs: number }[];
  episodes: EpisodeStatus[];
}

/** The series folder for a slug or a path. */
export function seriesDirFromArg(arg: string, root = repoRoot()): string {
  const direct = resolve(process.cwd(), arg);
  if (existsSync(join(direct, 'series.yaml'))) return direct;
  const named = join(root, 'projects', arg);
  if (existsSync(join(named, 'series.yaml'))) return named;
  throw new ValidationError(`Series "${arg}" not found: neither ${direct} nor ${named} has a series.yaml.`);
}

/**
 * Collect the state of a series: its canon (characters with reference voice
 * and references, sets with references) and every episode, planned or not,
 * with its stage, spend, and length. Episodes are its siblings in `projects/`.
 */
export async function collectSeriesStatus(seriesDir: string): Promise<SeriesStatus> {
  const series = await readYamlFile(join(seriesDir, 'series.yaml'), SeriesSchema);
  const charactersPath = join(seriesDir, 'characters.yaml');
  const setsPath = join(seriesDir, 'sets.yaml');
  const characters = existsSync(charactersPath)
    ? (await readYamlFile(charactersPath, CharacterBibleSchema)).characters.map((character) => ({
        id: character.id,
        face: character.face,
        voice: (character.voice
          ? existsSync(resolve(seriesDir, character.voice.ref))
            ? 'ok'
            : 'missing'
          : 'none') as 'ok' | 'missing' | 'none',
        refs: character.refs.filter((ref) => existsSync(resolve(seriesDir, ref))).length,
      }))
    : [];
  const setBible = existsSync(setsPath) ? await readYamlFile(setsPath, SetBibleSchema) : undefined;
  const sets = (setBible?.sets ?? []).map((set) => ({
    id: set.id,
    refs: set.refs.filter((ref) => existsSync(resolve(seriesDir, ref))).length,
    plates: set.plates.filter((plate) => plate.ref && existsSync(resolve(seriesDir, plate.ref))).length,
  }));
  const props = (setBible?.props ?? []).map((prop) => ({
    id: prop.id,
    refs: prop.refs.filter((ref) => existsSync(resolve(seriesDir, ref))).length,
  }));

  const found = new Map<number, EpisodeStatus>();
  for (const { dir, config } of await episodeConfigs(seriesDir, series.slug)) {
    if (config.episode === undefined) continue;
    const status: EpisodeStatus = { episode: config.episode, title: config.title, slug: config.slug, budgetUsd: config.budget_usd };
    try {
      const project = await loadProject(dir);
      status.stage = project.state.stage;
      status.status = project.state.status;
      status.next = nextStage(project.state)?.id ?? 'done';
      status.spentUsd = project.state.budget.spentUsd;
      status.durationSeconds = project.timing?.audio.duration;
    } catch (error) {
      status.error = (error as Error).message;
    }
    if (found.has(config.episode)) {
      status.error = `episode ${config.episode} also in projects/${found.get(config.episode)!.slug}`;
    }
    found.set(config.episode, status);
  }

  const episodes: EpisodeStatus[] = series.episodes.map(
    (planned) => found.get(planned.episode) ?? { episode: planned.episode, title: planned.title },
  );
  for (const [episode, status] of found) {
    if (!series.episodes.some((planned) => planned.episode === episode)) episodes.push(status);
  }
  episodes.sort((a, b) => a.episode - b.episode);
  return { series, budget: await seriesBudget(seriesDir), dir: seriesDir, characters, sets, props, episodes };
}

export async function printSeriesStatus(seriesArg: string): Promise<void> {
  const status = await collectSeriesStatus(seriesDirFromArg(seriesArg));
  const { series } = status;
  console.log(`${series.title} (${series.slug})`);
  const master = series.formats.master;
  console.log(`Master: ${master.aspect} ${master.width}x${master.height} @ ${master.fps}fps`);
  const limits = series.limits;
  console.log(
    `Limits: ${limits.episode_seconds ? `episode ${limits.episode_seconds.min}–${limits.episode_seconds.max}s` : 'no episode length'}` +
      ` · ${limits.lipsync_seconds_max ? `lip-sync ≤ ${limits.lipsync_seconds_max}s` : 'no lip-sync limit'}`,
  );
  console.log(
    `Canon: ${status.characters.length} character(s), ${status.sets.length} set(s)` +
      (status.characters.length
        ? ` · ${status.characters.map((c) => `${c.id} [${c.face}, voice ${c.voice}, ${c.refs} ref(s)]`).join('; ')}`
        : ''),
  );
  if (status.sets.length) {
    console.log(`Sets: ${status.sets.map((set) => `${set.id} [${set.refs} ref(s), ${set.plates} plate(s)]`).join('; ')}`);
  }
  if (status.props.length) console.log(`Props: ${status.props.map((prop) => `${prop.id} [${prop.refs} ref(s)]`).join('; ')}`);
  const budget = status.budget;
  console.log(
    budget.totalUsd === undefined
      ? `Series budget: none · canon spent ${formatUsd(budget.canonSpentUsd)}`
      : `Series budget: ${formatUsd(budget.totalUsd)} · canon spent ${formatUsd(budget.canonSpentUsd)} · episode budgets ${formatUsd(budget.episodeBudgetsUsd)} · uncommitted ${formatUsd(budget.remainingUsd!)}`,
  );

  console.log('Ep  Slug                  Stage           Status    Spent / Budget     Length   Next');
  for (const episode of status.episodes) {
    const number = String(episode.episode).padEnd(3);
    if (!episode.slug) {
      console.log(`${number} ${'-'.padEnd(21)} not created: ${episode.title}`);
      continue;
    }
    if (episode.error) {
      console.log(`${number} ${episode.slug.padEnd(21)} error: ${episode.error}`);
      continue;
    }
    const money = `${formatUsd(episode.spentUsd ?? 0)} / ${formatUsd(episode.budgetUsd ?? 0)}`;
    const length = episode.durationSeconds !== undefined ? formatSeconds(episode.durationSeconds) : '-';
    console.log(
      `${number} ${episode.slug.padEnd(21)} ${(episode.stage ?? '-').padEnd(15)} ${(episode.status ?? '-').padEnd(9)} ${money.padEnd(18)} ${length.padEnd(8)} ${episode.next ?? '-'}`,
    );
  }
  const created = status.episodes.filter((episode) => episode.slug && !episode.error);
  const spent = created.reduce((sum, episode) => sum + (episode.spentUsd ?? 0), 0);
  const budgeted = created.reduce((sum, episode) => sum + (episode.budgetUsd ?? 0), 0);
  console.log(
    `Episodes: ${created.length} created of ${status.episodes.length} · ${formatUsd(spent)} spent / ${formatUsd(budgeted)} budgeted`,
  );
}
