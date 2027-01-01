import { existsSync } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import {
  ValidationError,
  WORLD_CLIP_ORIENTATIONS,
  asErrorMessage,
  projectPaths,
  repoRoot,
  worldClipPath,
  worldRenderRecordPath,
  type ResolvedShot,
} from '@coreslopper/core';
import { acquireHolderLock } from './file-lock.js';
import { processAlive } from './gpu-server.js';
import { validateProject } from './validate.js';

// The contact sheet's stills (ST-082): a picture for every card that has no keyframe. A motion, mixed or world shot
// gets its middle frame rendered from the project's composition, a footage shot its clip's middle frame. Stills live
// in review/stills/<shot>.png, never in assets/keyframes/ (the generation's input). A still is outdated when the
// storyboard or the shot's asset – for a world shot its clips and the world render's record – is newer than it; a run
// renders only the missing and outdated ones. A failing still leaves review/stills/<shot>.error.txt, which the card
// shows, and the run goes on with the next shot.

/** Where a shot's still and its error live, relative to the project. */
export const STILLS_DIR = 'review/stills';
export const stillPath = (shot: string) => `${STILLS_DIR}/${shot}.png`;
export const stillErrorPath = (shot: string) => `${STILLS_DIR}/${shot}.error.txt`;

/** The sources that get a still: everything that is not an AI clip (those have their keyframe). */
export function getsStill(source: ResolvedShot['source']): boolean {
  return source === 'motion' || source === 'mixed' || source === 'footage' || source === 'world';
}

/** Renders frames of the project's composition; bundled once per run, closed at its end. */
export interface CompositionStills {
  still(frame: number, output: string): Promise<void>;
  close(): Promise<void>;
}

export interface StillsDeps {
  /** Bundle the project's composition (only when a motion, mixed or world still is due). */
  composition(projectDir: string): Promise<CompositionStills>;
  /** Write the middle frame of a clip as PNG. */
  clipMiddle(clip: string, output: string): Promise<void>;
}

export type StillStatus = 'rendered' | 'current' | 'failed';
export interface StillEvent {
  shot: string;
  status: StillStatus;
  /** A failed still's error as its card shows it (`cardError`). */
  error?: string;
}

export interface StillsSummary {
  rendered: number;
  current: number;
  failed: number;
}

/** The middle frame of a shot, in the composition's frames. */
export function middleFrame(shot: Pick<ResolvedShot, 'startFrame' | 'durationInFrames'>): number {
  return shot.startFrame + Math.floor(Math.max(0, shot.durationInFrames - 1) / 2);
}

async function mtime(path: string): Promise<number | undefined> {
  const info = await stat(path).catch(() => undefined);
  return info?.isFile() ? info.mtimeMs : undefined;
}

/**
 * Every file a shot renders from: its own `asset` and each layer's (a mixed shot keeps its clips in its layers). A
 * world shot's are the clips of its world render and the render's record: the clips keep the times Meridian wrote
 * them, and the record is written after them.
 */
export function shotAssets(shot: Pick<ResolvedShot, 'id' | 'source' | 'asset' | 'layers'>): string[] {
  const world =
    shot.source === 'world'
      ? [...WORLD_CLIP_ORIENTATIONS.map((orientation) => worldClipPath(shot.id, orientation)), worldRenderRecordPath]
      : [];
  return [shot.asset, ...(shot.layers ?? []).map((layer) => layer.asset), ...world].filter((path): path is string => Boolean(path));
}

/** Whether a shot's still exists and is newer than the storyboard and every asset the shot renders from. */
export async function stillCurrent(
  projectDir: string,
  shot: Pick<ResolvedShot, 'id' | 'source' | 'asset' | 'layers'>,
): Promise<boolean> {
  const still = await mtime(join(projectDir, stillPath(shot.id)));
  if (still === undefined) return false;
  const storyboard = await mtime(projectPaths(projectDir).storyboard);
  if (storyboard !== undefined && storyboard > still) return false;
  for (const path of shotAssets(shot)) {
    const asset = await mtime(resolve(projectDir, path));
    if (asset !== undefined && asset > still) return false;
  }
  return true;
}

/**
 * The error as a card shows it: the first line, with the project's absolute path made relative. The full message
 * stays in review/stills/<shot>.error.txt.
 */
export function cardError(message: string, projectDir: string): string {
  const line = message.split('\n').map((part) => part.trim()).find(Boolean) ?? message.trim();
  const base = resolve(projectDir);
  return line.split(`${base}${sep}`).join('').split(base).join('.');
}

/** The default deps: Remotion's renderStill on the bundled MusicVideo composition (as `thumbnail` and `qa`), ffmpeg for a clip. */
export const defaultStillsDeps: StillsDeps = {
  async composition(projectDir) {
    const [{ renderStill, selectComposition }, { buildVideoProps, bundleFor, frameGl, renderLimits }] = await Promise.all([
      import('@remotion/renderer'),
      import('./render.js'),
    ]);
    const { props, motion } = await buildVideoProps({ projectDir });
    const root = repoRoot();
    const workDir = join(root, '.cache', 'render', `${props.project.slug}-stills`);
    await mkdir(workDir, { recursive: true });
    const serveUrl = await bundleFor(props, root, workDir);
    try {
      const composition = await selectComposition({ serveUrl, id: 'MusicVideo', inputProps: props });
      const limits = renderLimits();
      return {
        still: async (frame, output) => {
          await renderStill({
            composition,
            serveUrl,
            output,
            frame,
            inputProps: props,
            imageFormat: 'png',
            scale: 0.5,
            overwrite: true,
            chromiumOptions: { gl: frameGl(props, motion, frame) },
            offthreadVideoCacheSizeInBytes: limits.offthreadVideoCacheSizeInBytes,
            mediaCacheSizeInBytes: limits.mediaCacheSizeInBytes,
          });
        },
        close: async () => {
          await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
          await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
        },
      };
    } catch (error) {
      await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
      await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  },
  async clipMiddle(clip, output) {
    const { clipFrame } = await import('./image-ops.js');
    await clipFrame(clip, 'middle', output);
  },
};

export const STILLS_RUNNING = 'Stills are being rendered for this project already; wait until that run ends.';

/**
 * The shots a run will look at, from the validated storyboard (read-only). Throws the project's ValidationError before
 * anything is rendered, so the board can refuse the run with a 400 instead of starting its stream.
 */
export async function stillShots(projectDir: string): Promise<ResolvedShot[]> {
  const { resolved } = await validateProject(projectDir, { write: false });
  return resolved.shots.filter((shot) => getsStill(shot.source));
}

/**
 * Render the missing and outdated stills of a project, one event per shot. A shot that fails records its error and the
 * run goes on; a bundle that fails fails every motion and mixed still of the run.
 */
export async function renderStills(
  projectDir: string,
  options: {
    deps?: StillsDeps;
    progress?: (event: StillEvent) => void;
    shots?: ResolvedShot[];
    /** The repository or workspace root an asset must stay inside (default: the one around the working directory). */
    root?: string;
  } = {},
): Promise<StillsSummary> {
  const deps = options.deps ?? defaultStillsDeps;
  const root = options.root ?? repoRoot();
  const shots = options.shots ?? (await stillShots(projectDir));
  const dir = join(projectDir, STILLS_DIR);
  await mkdir(dir, { recursive: true });
  const release = await acquireHolderLock(join(dir, '.run.lock'), { staleMs: 6 * 60 * 60 * 1000, alive: processAlive });
  if (!release) throw new ValidationError(STILLS_RUNNING);
  const summary: StillsSummary = { rendered: 0, current: 0, failed: 0 };
  let composition: Promise<CompositionStills> | undefined;
  try {
    for (const shot of shots) {
      const event = await stillFor(projectDir, root, shot, deps, () => (composition ??= deps.composition(projectDir)));
      summary[event.status] += 1;
      options.progress?.(event);
    }
  } finally {
    if (composition) await composition.then((stills) => stills.close(), () => undefined);
    await release();
  }
  return summary;
}

async function stillFor(
  projectDir: string,
  root: string,
  shot: ResolvedShot,
  deps: StillsDeps,
  composition: () => Promise<CompositionStills>,
): Promise<StillEvent> {
  const errorFile = join(projectDir, stillErrorPath(shot.id));
  if (await stillCurrent(projectDir, shot)) {
    await rm(errorFile, { force: true });
    return { shot: shot.id, status: 'current' };
  }
  const output = join(projectDir, stillPath(shot.id));
  try {
    if (shot.source === 'footage') {
      if (!shot.asset) throw new ValidationError(`${shot.id} is a footage shot without an asset.`);
      // The same rule as a render: an asset outside the repository or workspace is refused.
      const { publicAsset } = await import('./render.js');
      const clip = join(root, publicAsset(shot.asset, projectDir, root)!);
      if (!existsSync(clip)) throw new ValidationError(`Missing footage ${shot.asset}.`);
      await deps.clipMiddle(clip, output);
    } else {
      await (await composition()).still(middleFrame(shot), output);
    }
    if (!existsSync(output)) throw new Error(`No still was written for ${shot.id}.`);
    await rm(errorFile, { force: true });
    return { shot: shot.id, status: 'rendered' };
  } catch (error) {
    const message = asErrorMessage(error);
    await writeFile(errorFile, `${message}\n`);
    return { shot: shot.id, status: 'failed', error: cardError(message, projectDir) };
  }
}
