import { statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ValidationError, type BoardFileOwner } from '@coreslopper/core';
import { SURFACE_LIMITS, type SurfaceFault } from '@coreslopper/core/surface';
import { projectDirs, seriesDirs } from './workspace-dirs.js';

// What `ask` and `agent-report` share of their input: the project or series they name, and the surface file.

/** Where the board listens by default (`board --port`). */
export const BOARD_URL = 'http://127.0.0.1:4848/';

/**
 * The project or series of the argument of ask and agent-report, as the board lists them: a folder `projects/<slug>/` of the workspace with
 * a project.yaml or series.yaml, named by its path or its slug. Anything else is no project the board shows.
 */
export async function projectOrSeries(arg: string, root: string): Promise<{ dir: string; owner: BoardFileOwner }> {
  const wanted = [resolve(arg), resolve(root, 'projects', arg)];
  const [projects, series] = await Promise.all([projectDirs(root), seriesDirs(root)]);
  const dir = wanted.find((path) => projects.includes(path) || series.includes(path));
  if (dir === undefined) throw new ValidationError(`No project at ${arg}.`);
  return { dir, owner: projects.includes(dir) ? 'project' : 'series' };
}

/**
 * Read the surface file: its text and parsed value, or the fault of a file over the size limit (which is not read).
 */
export async function readSurface(path: string): Promise<{ text: string; value: unknown } | { faults: SurfaceFault[] }> {
  const size = fileSize(resolve(path));
  if (size === undefined) throw new ValidationError(`Surface file not found: ${path}.`);
  if (size > SURFACE_LIMITS.bytes) {
    return { faults: [{ pointer: '', message: `The document has ${size} bytes; a surface holds at most ${SURFACE_LIMITS.bytes / 1024} KB.` }] };
  }
  const text = await readFile(resolve(path), 'utf8');
  try {
    return { text, value: JSON.parse(text) as unknown };
  } catch (error) {
    throw new ValidationError(`Surface is not JSON: ${(error as Error).message}.`);
  }
}

export function isFile(path: string): boolean {
  return fileSize(path) !== undefined;
}

/** The size of a file in bytes; `undefined` when there is no file. */
function fileSize(path: string): number | undefined {
  try {
    const info = statSync(path);
    return info.isFile() ? info.size : undefined;
  } catch {
    return undefined;
  }
}
