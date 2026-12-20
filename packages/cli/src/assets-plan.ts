import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ValidationError, drawnComponents, loadDefaults, loadProject, type MotionManifest, type Shot, type Storyboard, type WorldRenderState } from '@coreslopper/core';
import { loadMotionRegistry } from './local-motion.js';
import { entryShot, loadQueue, type Queue, type QueueEntry } from './queue.js';
import type { ImageVerdict } from './review-image.js';
import { readVerdicts } from './verdicts.js';
import { listWorldShots, readWorldRenderRecord } from './world-render.js';

// RM-AssetPackages (ST-154): the assets stage cut into asset packages, each one stage runner in a fresh context. The
// packages and their status are derived from the project's files – the storyboard, the motion registry, the verdict
// log, the generation queue and, for the world shots, the world directions and the world render – with no state of
// their own, so a stopped run resumes by itself.

/** Failed verdicts after which a component or a world shot is accepted as it is. */
export const VERDICT_LIMIT = 3;

export interface AssetPackage {
  /** `component:<Name>`, `batch:<n>` or `world`. */
  id: string;
  kind: 'component' | 'batch' | 'world';
  /** The planned component of a component package. */
  component?: string;
  /** The shots of the package, in storyboard order. */
  shots: string[];
  status: 'done' | 'open';
  /** Why the package is open, or why it is done when that is not the plain case. */
  reason: string;
}

/** What the world package reads of the project's world directions and world render. */
export interface WorldPackageState {
  /** The world shots without a world direction. */
  missingDirections: string[];
  /** The state of the production's world render, which covers all world shots. */
  render: WorldRenderState;
  /** The input hash in the world render's record, when there is one. */
  inputHash?: string;
}

export interface AssetPlanInput {
  storyboard: Pick<Storyboard, 'components' | 'shots'>;
  /** The motion registry: built-in and local components. */
  registry: MotionManifest;
  /** The project's verdict log, oldest first. */
  verdicts: readonly Pick<ImageVerdict, 'subject' | 'verdict' | 'worldRender'>[];
  queue: Pick<Queue, 'items'>;
  batchSize: number;
  /** Read for a storyboard with world shots; without it their world render counts as not rendered. */
  world?: WorldPackageState;
}

/** An AI shot: an `ai-clip` shot, or a `mixed` shot with an AI layer. */
export function isAiShot(shot: Pick<Shot, 'source' | 'layers'>): boolean {
  if (shot.source === 'ai-clip') return true;
  return shot.source === 'mixed' && (shot.layers ?? []).some((layer) => layer.type === 'ai-clip');
}

/**
 * The asset packages of a storyboard: one per planned component, then the AI shots in batches, then one for all world
 * shots, which one world render covers (ADR 0075 decision 5).
 */
export function assetPackages(input: AssetPlanInput): AssetPackage[] {
  const { storyboard, registry, verdicts, queue } = input;
  if (!Number.isInteger(input.batchSize) || input.batchSize < 1) throw new ValidationError(`asset_batch_size must be a positive integer (got ${input.batchSize}).`);
  const components = (storyboard.components ?? []).map(({ name }): AssetPackage => {
    const shots = storyboard.shots.filter((shot) => drawnComponents(shot).includes(name)).map((shot) => shot.id);
    return { id: `component:${name}`, kind: 'component', component: name, shots, ...componentStatus(name, registry, verdicts) };
  });
  const ai = storyboard.shots.filter(isAiShot).map((shot) => shot.id);
  const batches: AssetPackage[] = [];
  for (let start = 0; start < ai.length; start += input.batchSize) {
    const shots = ai.slice(start, start + input.batchSize);
    batches.push({ id: `batch:${batches.length + 1}`, kind: 'batch', shots, ...batchStatus(shots, queue.items) });
  }
  const worldShots = storyboard.shots.filter((shot) => shot.source === 'world').map((shot) => shot.id);
  const world: AssetPackage[] =
    worldShots.length > 0 ? [{ id: 'world', kind: 'world', shots: worldShots, ...worldStatus(worldShots, input.world, verdicts) }] : [];
  return [...components, ...batches, ...world];
}

const RENDER_REASON: Record<Exclude<WorldRenderState, 'current'>, string> = {
  'not-rendered': 'world render not rendered',
  changed: 'world render changed',
  draft: 'world render is a draft',
};

function worldStatus(
  shots: readonly string[],
  world: WorldPackageState = { missingDirections: [], render: 'not-rendered' },
  log: AssetPlanInput['verdicts'],
): Pick<AssetPackage, 'status' | 'reason'> {
  if (world.missingDirections.length > 0) return { status: 'open', reason: `no world direction: ${world.missingDirections.join(', ')}` };
  if (world.render !== 'current') return { status: 'open', reason: RENDER_REASON[world.render] };
  const unjudged: string[] = [];
  const failing: string[] = [];
  const accepted: string[] = [];
  for (const shot of shots) {
    const verdicts = log.filter((verdict) => verdict.subject === `world:${shot}`);
    // Only a verdict on the current final world render closes the shot: it names the input hash and quality it judged.
    const latest = verdicts.filter((verdict) => verdict.worldRender?.quality === 'final' && verdict.worldRender.inputHash === world.inputHash).at(-1);
    if (!latest) {
      unjudged.push(shot);
      continue;
    }
    if (latest.verdict === 'pass') continue;
    // Failed verdicts count over every world render, drafts too, as a component's count over every build of it: each
    // fix renders anew, so a count on the current render alone would never reach the limit.
    const failed = verdicts.filter((verdict) => verdict.verdict === 'fail').length;
    if (failed >= VERDICT_LIMIT) accepted.push(shot);
    else failing.push(`${shot} (${failed} of ${VERDICT_LIMIT})`);
  }
  const open = [
    ...(unjudged.length > 0 ? [`no verdict on the current world render: ${unjudged.join(', ')}`] : []),
    ...(failing.length > 0 ? [`last verdict failed: ${failing.join(', ')}`] : []),
  ];
  if (open.length > 0) return { status: 'open', reason: open.join('; ') };
  return { status: 'done', reason: accepted.length > 0 ? `accepted after ${VERDICT_LIMIT} failed verdicts: ${accepted.join(', ')}` : '' };
}

/** The world directions and the world render as `world shots` lists them, for a storyboard with world shots. */
async function worldPackageState(projectDir: string): Promise<WorldPackageState> {
  const shots = await listWorldShots(process.cwd(), projectDir);
  return {
    missingDirections: shots.filter((shot) => !shot.worldDirection).map((shot) => shot.shot),
    render: shots[0]?.worldRender ?? 'not-rendered',
    inputHash: readWorldRenderRecord(projectDir)?.inputHash,
  };
}

function componentStatus(
  name: string,
  registry: MotionManifest,
  log: AssetPlanInput['verdicts'],
): Pick<AssetPackage, 'status' | 'reason'> {
  if (!Object.hasOwn(registry, name)) return { status: 'open', reason: 'not in the registry' };
  const verdicts = log.filter((verdict) => verdict.subject === `component:${name}`);
  const latest = verdicts.at(-1);
  if (!latest) return { status: 'open', reason: 'no verdict' };
  if (latest.verdict === 'pass') return { status: 'done', reason: '' };
  const failed = verdicts.filter((verdict) => verdict.verdict === 'fail').length;
  if (failed >= VERDICT_LIMIT) return { status: 'done', reason: `accepted after ${VERDICT_LIMIT} failed verdicts` };
  return { status: 'open', reason: `last verdict failed (${failed} of ${VERDICT_LIMIT})` };
}

/** The queue items of a shot: those judged as the shot, generated for it, or named after it (`clip:shot-007`). */
function itemsOf(items: readonly QueueEntry[], shot: string): QueueEntry[] {
  return items.filter((item) => item.review?.shot === shot || entryShot(item) === shot);
}

function batchStatus(shots: readonly string[], items: readonly QueueEntry[]): Pick<AssetPackage, 'status' | 'reason'> {
  let missing = 0;
  let failed = 0;
  let waiting = 0;
  for (const shot of shots) {
    const own = itemsOf(items, shot);
    if (own.length === 0) missing += 1;
    for (const item of own) {
      // An accepted item is `passed` as well (queue accept).
      if (item.status === 'needs-fix' || item.status === 'error') failed += 1;
      else if (item.status !== 'passed') waiting += 1;
    }
  }
  if (missing + failed + waiting === 0) return { status: 'done', reason: '' };
  const counts = [
    [missing, 'missing'],
    [failed, 'failed'],
    [waiting, 'waiting'],
  ] as const;
  return { status: 'open', reason: counts.filter(([count]) => count > 0).map(([count, label]) => `${count} ${label}`).join(', ') };
}

export interface AssetsPlanOptions {
  /** Default: `asset_batch_size` of the workspace's `config/defaults.yaml`. */
  batchSize?: number;
  /** Default: the workspace's motion registry. */
  registry?: MotionManifest;
}

/** Read a project's files and derive its asset packages. Writes nothing. */
export async function assetsPlan(projectDir: string, options: AssetsPlanOptions = {}): Promise<AssetPackage[]> {
  if (existsSync(join(projectDir, 'series.yaml'))) throw new ValidationError('A series canon has no assets stage; pass a project.');
  const project = await loadProject(projectDir);
  if (!project.storyboard) throw new ValidationError(`storyboard.yaml is missing in ${project.paths.root}.`);
  const hasWorldShots = project.storyboard.shots.some((shot) => shot.source === 'world');
  return assetPackages({
    storyboard: project.storyboard,
    registry: options.registry ?? (await loadMotionRegistry()).manifest,
    verdicts: readVerdicts(join(project.paths.assets, 'review', 'verdicts.jsonl')),
    queue: loadQueue(project.paths.assets),
    batchSize: options.batchSize ?? (await loadDefaults()).asset_batch_size,
    ...(hasWorldShots ? { world: await worldPackageState(project.paths.root) } : {}),
  });
}

/** The first open package, if any. */
export function nextPackage(packages: readonly AssetPackage[]): AssetPackage | undefined {
  return packages.find((entry) => entry.status === 'open');
}

/** One line per package (`<id>  <status>  <shots>  <reason>`), then the next package or that all are done. */
export function formatAssetsPlan(packages: readonly AssetPackage[]): string {
  const next = nextPackage(packages);
  const footer = next ? `Next: ${next.id}` : 'All asset packages done.';
  if (packages.length === 0) return footer;
  const id = Math.max(...packages.map((entry) => entry.id.length));
  const shots = packages.map((entry) => entry.shots.join(',') || '-');
  const width = Math.max(...shots.map((text) => text.length));
  const lines = packages.map((entry, index) => `${entry.id.padEnd(id)}  ${entry.status.padEnd(4)}  ${shots[index]!.padEnd(width)}  ${entry.reason}`.trimEnd());
  return `${lines.join('\n')}\n${footer}`;
}
