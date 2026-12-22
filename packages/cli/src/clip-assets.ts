import { posix, relative } from 'node:path';
import type { Shot } from '@coreslopper/core';

// Which file an AI shot plays. The storyboard says it: an `ai-clip` shot in its `asset`, a mixed shot in the `asset`
// of its AI-clip layer, or else in the shot's own `asset` (older storyboards) – the renderer draws the ASSET PENDING placeholder for a shot or layer without one and looks
// nowhere else. The queue files a shot's approved clip and writes that path (`writeClipAssets`); the checks here
// find the AI shots that would still render the placeholder.

type ClipShot = Pick<Shot, 'id' | 'source' | 'asset' | 'layers'>;

/** A project-relative path as the storyboard writes it: forward slashes, no `./`. */
export function assetPath(path: string): string {
  return posix.normalize(path.replaceAll('\\', '/'));
}

/** Whether a path is the shot's own clip: `assets/clips/<shot>.<ext>`, or its `_upscaled` variant (restore pass). */
export function isOwnClip(shot: string, path: string): boolean {
  const id = shot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^assets/clips/${id}(_upscaled)?\\.[a-z0-9]+$`).test(assetPath(path));
}

/** Where a shot names its AI clip: the shot's `asset`, or the `asset` of layer `layer` of a mixed shot. */
export interface ClipAssetField {
  /** The index in `layers` of a mixed shot's AI-clip layer; undefined for the shot's own `asset`. */
  layer?: number;
  asset?: string;
}

/** The fields that name a shot's AI clips: one for an `ai-clip` shot, one per AI-clip layer of a mixed shot. */
export function clipAssetFields(shot: ClipShot): ClipAssetField[] {
  if (shot.source === 'ai-clip') return [{ ...(shot.asset !== undefined ? { asset: shot.asset } : {}) }];
  if (shot.source !== 'mixed') return [];
  // A layer without its own `asset` plays the shot's, as the renderer does.
  return (shot.layers ?? []).flatMap((layer, index) => {
    if (layer.type !== 'ai-clip') return [];
    const asset = layer.asset ?? shot.asset;
    return [{ layer: index, ...(asset !== undefined ? { asset } : {}) }];
  });
}

/**
 * The field a filed clip of the shot is written to: the first that names no file yet or one of the shot's own clips.
 * A field that names another file – a still, another shot's clip – is the storyboard's choice and is never the
 * target; a shot without such a field (or one that is no AI shot) has none.
 */
export function clipAssetTarget(shot: ClipShot): ClipAssetField | undefined {
  return clipAssetFields(shot).find((field) => field.asset === undefined || isOwnClip(shot.id, field.asset));
}

/** The storyboard path of a field, as a message names it: `asset`, or `layers.1.asset`. */
export function clipAssetFieldName(field: Pick<ClipAssetField, 'layer'>): string {
  return field.layer === undefined ? 'asset' : `layers.${field.layer}.asset`;
}

export interface ClipAssetProblem {
  shot: string;
  layer?: number;
  /** `no-asset`: the field is empty. `missing-file`: it names a file the project does not hold. */
  problem: 'no-asset' | 'missing-file';
  asset?: string;
}

/**
 * The AI shots that render the placeholder: an `ai-clip` shot or an AI-clip layer without an `asset`, or with one
 * that names a file that does not exist. A shot that plays a still or another shot's clip is fine while that file
 * exists. `exists` takes the path as the storyboard writes it, relative to the project.
 */
export function clipAssetProblems(shots: readonly ClipShot[], exists: (asset: string) => boolean): ClipAssetProblem[] {
  const problems: ClipAssetProblem[] = [];
  for (const shot of shots) {
    for (const field of clipAssetFields(shot)) {
      const where = { shot: shot.id, ...(field.layer !== undefined ? { layer: field.layer } : {}) };
      if (!field.asset) problems.push({ ...where, problem: 'no-asset' });
      else if (!exists(field.asset)) problems.push({ ...where, problem: 'missing-file', asset: field.asset });
    }
  }
  return problems;
}

/** `shot-003`, or `shot-003 (layers.1)` for a mixed shot's layer. */
export function clipAssetWhere(problem: Pick<ClipAssetProblem, 'shot' | 'layer'>): string {
  return problem.layer === undefined ? problem.shot : `${problem.shot} (layers.${problem.layer})`;
}

/** The command that writes the `asset` path of every clip the queue has filed; named wherever a path is missing. */
export const WRITE_CLIP_ASSETS = 'queue assets';

/** A project as a message's command names it: relative to the working directory when it lies inside it. */
export function projectArgument(root: string, cwd = process.cwd()): string {
  const path = relative(cwd, root);
  if (path === '') return '.';
  return path.startsWith('..') ? root : path;
}

export interface ClipAssetReport {
  /** AI shots whose clip the queue has filed, but whose storyboard field does not name it yet. */
  unwritten: ClipAssetProblem[];
  /** AI shots without an `asset`; with the filed clips known, those without a filed clip to name. */
  noAsset: ClipAssetProblem[];
  /** AI shots whose `asset` names a file that does not exist. */
  missingFile: ClipAssetProblem[];
}

/**
 * The problems sorted by what repairs them. `filed` holds the shots whose own clip the queue has filed and that file
 * exists: for those, `queue assets` writes the path; a shot's first empty field is the one it writes. Without `filed`
 * (the queue was not read) every empty field counts as `noAsset`.
 */
export function clipAssetReport(problems: readonly ClipAssetProblem[], filed: ReadonlySet<string> = new Set()): ClipAssetReport {
  const report: ClipAssetReport = { unwritten: [], noAsset: [], missingFile: [] };
  const written = new Set<string>();
  for (const problem of problems) {
    if (problem.problem === 'missing-file') report.missingFile.push(problem);
    else if (filed.has(problem.shot) && !written.has(problem.shot)) {
      written.add(problem.shot);
      report.unwritten.push(problem);
    } else report.noAsset.push(problem);
  }
  return report;
}

/** How many AI shots or layers the report names. */
export function clipAssetCount(report: ClipAssetReport): number {
  return report.unwritten.length + report.noAsset.length + report.missingFile.length;
}

/** One sentence per kind of problem, each naming its shots and what to do. Empty when the report is. */
export function clipAssetMessages(report: ClipAssetReport, project = '<project>'): string[] {
  const list = (problems: readonly ClipAssetProblem[]) => problems.map(clipAssetWhere).join(', ');
  const command = `npm run cli -- ${WRITE_CLIP_ASSETS} ${project}`;
  const messages: string[] = [];
  if (report.unwritten.length > 0) {
    messages.push(
      `The clip is filed, but storyboard.yaml does not name it as the asset of ${list(report.unwritten)}: the render draws a placeholder there. ` +
        `Run \`${command}\`: it writes the path of every clip the queue has filed.`,
    );
  }
  if (report.noAsset.length > 0) {
    messages.push(
      `AI clip without an asset: ${list(report.noAsset)}. The render draws a placeholder there. ` +
        `\`${command}\` writes the path of every clip the queue has filed; for a shot without a filed clip, queue its clip (queue add --kind clip) or set \`asset\` to the file it plays.`,
    );
  }
  if (report.missingFile.length > 0) {
    messages.push(
      `The asset of an AI clip does not exist: ${report.missingFile.map((problem) => `${clipAssetWhere(problem)} ${problem.asset}`).join(', ')}. ` +
        'File the clip there (queue accept, or generate it again), or correct `asset`.',
    );
  }
  return messages;
}
