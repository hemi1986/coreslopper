import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  ValidationError,
  asErrorMessage,
  assetValues,
  localShotAssets,
  motionDataFiles,
  parseLocalData,
  parseYamlText,
  type MotionManifest,
  type Shot,
} from '@coreslopper/core';
import { z } from 'zod';

// The project files of the local motion kit (ADR 0065), checked on every validation.

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The value at an asset path must name a file below the project folder. The storyboard and the data files are input:
 * an absolute path or one that leaves the folder is refused, so a render never serves a file from elsewhere.
 */
function assertProjectFile(projectRoot: string, value: unknown, owner: string): void {
  if (typeof value !== 'string' || value === '') throw new ValidationError(`${owner}: must name a project file.`);
  const within = relative(projectRoot, resolve(projectRoot, value));
  if (isAbsolute(value) || isAbsolute(within) || within === '..' || within.startsWith(`..${sep}`)) {
    throw new ValidationError(`${owner}: ${value} is not a path inside the project folder.`);
  }
  if (!isFile(resolve(projectRoot, value))) throw new ValidationError(`${owner}: ${value} does not exist.`);
}

/** Every file a shot's local components name in their props exists in the project. */
export function checkLocalShotFiles(projectRoot: string, shots: readonly Shot[], registry: MotionManifest): void {
  for (const shot of shots) {
    for (const { component, field, value } of localShotAssets(shot, registry)) {
      assertProjectFile(projectRoot, value, `Shot "${shot.id}" ${component} ${field}`);
    }
  }
}

/**
 * The project data files the registry declares, each parsed by its schema, by key. A file the project does not have
 * is left out, and its components get no value for the key. The files the parsed value names at the declaration's
 * asset paths exist in the project.
 */
export async function readLocalData(projectRoot: string, registry: MotionManifest): Promise<Record<string, unknown>> {
  const data: [string, unknown][] = [];
  for (const [key, { file, schema, assets }] of motionDataFiles(registry)) {
    const path = join(projectRoot, file);
    if (!existsSync(path)) continue;
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      throw new ValidationError(`${file} cannot be read: ${asErrorMessage(error)}`);
    }
    const parsed = parseLocalData(schema, parseYamlText(text, file, z.unknown()), file);
    for (const { field, value } of assetValues(parsed, assets ?? [])) assertProjectFile(projectRoot, value, `${file} ${field}`);
    data.push([key, parsed]);
  }
  return Object.fromEntries(data);
}
