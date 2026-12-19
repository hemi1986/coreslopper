import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { appendFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { ValidationError, ensureDir, worldDirectionPath, type WorldClipOrientation } from '@coreslopper/core';
import { claudeRunner } from './claude-agent.js';
import { makeComponentSheet, type FramePosition, type SheetTile } from './component-review.js';
import { clipFrame } from './image-ops.js';
import { VERDICT_JSON_SCHEMA, WORLD_BLOCKING_DEFECTS, judge, notesOnlyPass, type ImageVerdict } from './review-image.js';
import { validateProject } from './validate.js';
import { readWorldRenderRecord } from './world-render.js';

// A world shot is judged by one sheet of rendered frames (ST-266, CMD-GiveVerdict): the first, middle and last frame of
// each clip the world render filed for it. It has no keyframe to compare with; it is judged against what the storyboard
// and the set bible say.

/** The size a clip of each orientation is laid out with on the sheet. */
const CLIP_SIZES: Record<WorldClipOrientation, { width: number; height: number }> = {
  '16x9': { width: 1920, height: 1080 },
  '9x16': { width: 1080, height: 1920 },
};

export interface WorldReviewDeps {
  /** Writes one frame of a clip as PNG. */
  frame(clip: string, position: FramePosition, output: string): Promise<string>;
  /** Puts the tiles into one labelled sheet. */
  sheet(tiles: SheetTile[], output: string): Promise<void>;
  /** The art director (headless `claude`); default from the sheet's folder. */
  runner?: (prompt: string) => Promise<string>;
}

export interface ReviewWorldShotOptions {
  shot: string;
  attempt?: number;
  focus?: string;
  deps?: Partial<WorldReviewDeps>;
}

export const worldSheetPath = (assets: string, shot: string) => join(assets, 'review', 'sheets', `world-${shot}.png`);

export function buildWorldReviewPrompt(input: {
  projectDir: string;
  shot: string;
  sheet: string;
  /** The orientations the sheet shows, one block each. */
  orientations: readonly WorldClipOrientation[];
  description: string;
  set: { id: string; description: string };
  /** The world direction as its file holds it. */
  direction: { path: string; content: string };
  style: string;
  /** The quality of the world render; a draft is not judged for its picture quality. */
  quality: 'draft' | 'final';
  focus?: string;
  attempt?: number;
}): string {
  const formats = input.orientations.map((orientation) => orientation.replace('x', ':'));
  const lines = [
    `Review the world shot ${input.shot} of ${input.projectDir} by exactly this sheet of rendered frames: ${input.sheet}.`,
    `Meridian rendered it from the set world of set ${input.set.id}. The sheet holds the first, middle and last frame of its clip in ${formats.join(' and in ')}; the label under each tile names its shot, format and frame.`,
    `The shot's description: ${input.description}`,
    `Its set's description: ${input.set.description}`,
    `The world direction ${input.direction.path}, what was asked of Meridian:\n${input.direction.content.trim()}`,
    `Check it against the style bible ${input.style}.`,
    `Fail only for a blocking defect: ${WORLD_BLOCKING_DEFECTS}. A recognizable real person or trademark fails here as everywhere. Everything else (light, texture, small artefacts, taste, timing you cannot see in stills) is a note: the verdict stays pass and the note goes into issues prefixed "note:".`,
  ];
  if (input.quality === 'draft') {
    lines.push(
      'This is a draft at 640x360: judge it for all of these defects, but not for its picture quality (resolution, noise, aliasing, soft edges), which is neither a defect nor a note.',
    );
  }
  if ((input.attempt ?? 1) > 1) {
    lines.push(
      `This is attempt ${input.attempt}, rendered again to fix the previous blocking defects${input.focus ? `: ${input.focus}` : ''}. Check that those are fixed and that no new blocking defect appeared; raise no new notes.`,
    );
  } else if (input.focus) {
    lines.push(`Check in particular: ${input.focus}`);
  }
  lines.push(
    'Judge only this sheet. Answer with the structured verdict: verdict, score 0-10, issues (each "<issue> -> <fix>", naming the tile), and fix_prompt (what to change in the world direction or the set world to fix only the blocking defects, or "none").',
  );
  return lines.join('\n');
}

/** The frames of a clip `frames` long that `clipFrame` reads; the middle one is at half the clip's time. */
function clipPositions(frames: number): [FramePosition, number][] {
  const last = Math.max(0, frames - 1);
  return [
    ['first', 0],
    ['middle', Math.min(last, Math.ceil(frames / 2))],
    ['last', last],
  ];
}

/**
 * Build a world shot's sheet and let the art director judge it. The verdict is appended to `verdicts.jsonl` with the
 * subject `world:<shot>`. A shot that is no world shot, and one whose clips or world direction are not all there, is
 * refused before anything is judged.
 */
export async function reviewWorldShot(projectDir: string, options: ReviewWorldShotOptions): Promise<ImageVerdict> {
  if (existsSync(join(projectDir, 'series.yaml'))) throw new ValidationError('A series canon has no shots; pass a project.');
  const { project, resolved } = await validateProject(projectDir, { write: false });
  const projectRoot = project.paths.root;
  const shot = resolved.shots.find((candidate) => candidate.id === options.shot);
  if (!shot) throw new ValidationError(`Shot ${options.shot} is not in storyboard.yaml.`);
  if (shot.source !== 'world') throw new ValidationError(`${shot.id}: no world shot (its source is ${shot.source})`);
  const record = readWorldRenderRecord(projectRoot);
  const rendered = record?.shots.find((candidate) => candidate.shot === shot.id);
  if (!record || !rendered) throw new ValidationError(`${shot.id}: no clip; render the world shots first (world render <project>)`);
  const missing = rendered.clips.find((clip) => !existsSync(join(projectRoot, clip.file)));
  if (missing) {
    throw new ValidationError(`${shot.id}: the clip ${missing.file} is missing; render the world shots again (world render <project>)`);
  }
  const direction = join(projectRoot, worldDirectionPath(shot.id));
  if (!existsSync(direction)) throw new ValidationError(`${shot.id}: no world direction (${worldDirectionPath(shot.id)})`);
  // The validated storyboard names a set of the set bible for every world shot.
  const set = project.sets!.sets.find((candidate) => candidate.id === shot.refs.sets[0])!;

  const deps: WorldReviewDeps = { frame: clipFrame, sheet: makeComponentSheet, ...options.deps };
  const framesDir = join(project.paths.assets, 'review', 'frames', `world-${shot.id}`);
  await rm(framesDir, { recursive: true, force: true });
  await mkdir(framesDir, { recursive: true });
  const tiles: SheetTile[] = [];
  for (const { orientation, file } of rendered.clips) {
    for (const [position, frame] of clipPositions(rendered.frames)) {
      const image = await deps.frame(join(projectRoot, file), position, join(framesDir, `${position}-${orientation}.png`));
      tiles.push({ image, shot: shot.id, position, frame, format: orientation, size: CLIP_SIZES[orientation] });
    }
  }
  const sheet = worldSheetPath(project.paths.assets, shot.id);
  await ensureDir(dirname(sheet));
  await deps.sheet(tiles, sheet);

  const root = process.cwd();
  const rel = (path: string) => relative(root, path) || path;
  const prompt = buildWorldReviewPrompt({
    projectDir: rel(resolve(projectDir)),
    shot: shot.id,
    sheet: rel(sheet),
    orientations: rendered.clips.map((clip) => clip.orientation),
    description: shot.description,
    set: { id: set.id, description: set.description },
    direction: { path: rel(direction), content: readFileSync(direction, 'utf8') },
    style: rel(project.paths.style),
    quality: record.quality,
    focus: options.focus,
    attempt: options.attempt,
  });
  // A sheet in a media directory outside the workspace (CORESLOPPER_MEDIA_DIR): let the art director read it.
  const sheetDir = dirname(realpathSync(sheet));
  const extraDirs = relative(root, sheetDir).startsWith('..') ? [sheetDir] : [];
  const run = deps.runner ?? claudeRunner(root, extraDirs, { agent: 'art-director', label: 'Art-director review', schema: VERDICT_JSON_SCHEMA });
  const verdict: ImageVerdict = {
    image: rel(sheet),
    subject: `world:${shot.id}`,
    attempt: options.attempt ?? 1,
    ...notesOnlyPass(await judge(run, prompt)),
    reviewedAt: new Date().toISOString(),
    // Read before the frames were: a world render that files meanwhile leaves this verdict on the earlier one.
    worldRender: { inputHash: record.inputHash, quality: record.quality },
  };
  const log = join(project.paths.assets, 'review', 'verdicts.jsonl');
  await ensureDir(dirname(log));
  await appendFile(log, `${JSON.stringify(verdict)}\n`);
  return verdict;
}
