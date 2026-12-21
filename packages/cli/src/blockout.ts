import { readFile } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import {
  BlockoutRenderRecordSchema,
  BlockoutSchema,
  ValidationError,
  blockoutFramesForShot,
  blockoutProblems,
  blockoutSize,
  ensureDir,
  formatZodError,
  repoRoot,
  sha256,
  writeJsonAtomic,
  type Blockout,
  type LoadedProject,
  type ResolvedShot,
} from '@coreslopper/core';
import type { BlockoutProps } from '../../remotion/src/types.js';
import { webpackOverrideFor } from '../../remotion/webpack-override.js';
import { validateProject } from './validate.js';

export interface BlockoutOptions {
  projectDir: string;
  shot: string;
}

export interface BlockoutPaths {
  dir: string;
  file: string;
  preview: string;
  depth: string;
  record: string;
}

/** The files of one shot's blockout: the input, both videos and the render record beside them. */
export function blockoutPaths(projectDir: string, shot: string): BlockoutPaths {
  const dir = join(projectDir, 'assets', 'blockouts');
  return {
    dir,
    file: join(dir, `${shot}.json`),
    preview: join(dir, `${shot}.preview.mp4`),
    depth: join(dir, `${shot}.depth.mp4`),
    record: join(dir, `${shot}.render.json`),
  };
}

interface CheckedBlockout {
  project: LoadedProject;
  shot: ResolvedShot;
  blockout: Blockout;
  paths: BlockoutPaths;
  blockoutHash: string;
  characters: string[];
  frames: number;
  width: number;
  height: number;
}

function relativeToProject(root: string, file: string): string {
  return relative(root, file).split(sep).join('/');
}

/** Validate the storyboard, read the shot's blockout and compute the render's frame size and length. */
export async function checkBlockout(options: BlockoutOptions): Promise<CheckedBlockout> {
  const { projectDir, shot: shotId } = options;
  const { project, resolved } = await validateProject(projectDir, { write: false });
  const shot = resolved.shots.find((candidate) => candidate.id === shotId);
  if (!shot) throw new ValidationError(`No shot "${shotId}" in the storyboard.`);
  if (shot.blockout !== true) {
    throw new ValidationError(`${shotId}: the shot plans no blockout (blockout: true in the storyboard)`);
  }
  const paths = blockoutPaths(project.paths.root, shotId);
  let raw: Buffer;
  try {
    raw = await readFile(paths.file);
  } catch {
    throw new ValidationError(`${shotId}: assets/blockouts/${shotId}.json is missing`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw.toString('utf8'));
  } catch (error) {
    throw new ValidationError(`${shotId}: invalid blockout JSON in assets/blockouts/${shotId}.json: ${(error as Error).message}`);
  }
  const parsed = BlockoutSchema.safeParse(data);
  if (!parsed.success) {
    throw new ValidationError(`${shotId}: ${formatZodError(parsed.error).join('; ')}`);
  }
  const frames = blockoutFramesForShot(shot.endSeconds - shot.startSeconds);
  const { width, height } = blockoutSize(project.config.formats.master);
  const characters = [...new Set(shot.refs.characters)];
  const problems = blockoutProblems({
    shotId,
    charactersOnScreen: characters,
    blockout: parsed.data,
    lengthSeconds: frames / 24,
  });
  if (problems.length > 0) throw new ValidationError(problems.join('\n'));
  return {
    project,
    shot,
    blockout: parsed.data,
    paths,
    blockoutHash: sha256(raw),
    characters,
    frames,
    width,
    height,
  };
}

/** Copy every rendered file beside its target first, then rename all of them, so a failed copy leaves the old files. */
async function installFiles(files: Array<{ source: string; target: string }>): Promise<void> {
  const { copyFile, rename, rm } = await import('node:fs/promises');
  const staged: Array<{ temporary: string; target: string }> = [];
  try {
    for (const [index, { source, target }] of files.entries()) {
      await ensureDir(dirname(target));
      const temporary = `${target}.tmp-${process.pid}-${Date.now()}-${index}`;
      await copyFile(source, temporary);
      staged.push({ temporary, target });
    }
    for (const { temporary, target } of staged) await rename(temporary, target);
  } catch (error) {
    for (const { temporary } of staged) await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}

/**
 * CMD-RenderBlockout: check a shot's blockout, render the preview and the depth video from it in one run and write
 * `<shot>.render.json`. A refusal or a failed render leaves an earlier render in place.
 */
export async function renderBlockout(options: BlockoutOptions): Promise<{
  preview: string;
  depth: string;
  record: string;
}> {
  const checked = await checkBlockout(options);
  const { project, shot, blockout, paths, blockoutHash, characters, frames, width, height } = checked;
  const root = repoRoot();
  const [{ bundle }, { renderMedia, selectComposition }, { renderLimits }] = await Promise.all([
    import('@remotion/bundler'),
    import('@remotion/renderer'),
    import('./render.js'),
  ]);
  const workDir = join(root, '.cache', 'blockout', `${project.config.slug}-${shot.id}`);
  await ensureDir(workDir);
  let serveUrl: string | undefined;
  const baseProps: BlockoutProps = {
    blockout,
    pass: 'preview',
    width,
    height,
    durationInFrames: frames,
  };
  const limits = renderLimits();
  try {
    serveUrl = await bundle({
      entryPoint: join(root, 'packages/remotion/src/index.ts'),
      publicDir: join(root, 'packages/remotion/public'),
      symlinkPublicDir: true,
      webpackOverride: webpackOverrideFor(root),
    });
    const composition = await selectComposition({ serveUrl, id: 'Blockout', inputProps: baseProps });
    const previewTemp = join(workDir, `${shot.id}.preview.mp4`);
    const depthTemp = join(workDir, `${shot.id}.depth.mp4`);
    const previewProps: BlockoutProps = { ...baseProps, pass: 'preview' };
    const depthProps: BlockoutProps = { ...baseProps, pass: 'depth' };
    // The composition carries the props it was selected with, and the renderer draws those: each pass needs its own.
    const render = (inputProps: BlockoutProps, outputLocation: string) =>
      renderMedia({
        composition: { ...composition, props: inputProps as unknown as Record<string, unknown> },
        serveUrl: serveUrl!,
        codec: 'h264',
        outputLocation,
        inputProps,
        muted: true,
        crf: 18,
        pixelFormat: 'yuv420p',
        overwrite: true,
        concurrency: 1,
        offthreadVideoCacheSizeInBytes: limits.offthreadVideoCacheSizeInBytes,
        mediaCacheSizeInBytes: limits.mediaCacheSizeInBytes,
        chromiumOptions: { gl: 'swangle' },
      });
    await render(previewProps, previewTemp);
    await render(depthProps, depthTemp);
    await installFiles([
      { source: previewTemp, target: paths.preview },
      { source: depthTemp, target: paths.depth },
    ]);
    await writeJsonAtomic(
      paths.record,
      BlockoutRenderRecordSchema.parse({
        version: 1,
        shot: shot.id,
        blockoutHash,
        characters,
        preview: relativeToProject(project.paths.root, paths.preview),
        depth: relativeToProject(project.paths.root, paths.depth),
        frames,
        width,
        height,
      }),
    );
    return { preview: paths.preview, depth: paths.depth, record: paths.record };
  } finally {
    const { rm } = await import('node:fs/promises');
    if (serveUrl) await rm(serveUrl, { recursive: true, force: true }).catch(() => undefined);
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Whether a file is a shot's blockout input (`assets/blockouts/<shot>.json`), not its render record or video. */
export function isBlockoutFile(file: string): boolean {
  const name = basename(file);
  return (
    /^shot-[0-9]{3}\.json$/.test(name) &&
    basename(dirname(file)) === 'blockouts' &&
    basename(dirname(dirname(file))) === 'assets'
  );
}
