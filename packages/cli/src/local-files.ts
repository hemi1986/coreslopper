import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ValidationError, asErrorMessage, motionDataFiles, parseLocalData, parseYamlText, type MotionManifest } from '@coreslopper/core';
import { z } from 'zod';

// The project files of the local motion kit (ADR 0065), checked on every validation.

/**
 * The project data files the registry declares, each parsed by its schema, by key. A file the project does not have
 * is left out, and its components get no value for the key.
 */
export async function readLocalData(projectRoot: string, registry: MotionManifest): Promise<Record<string, unknown>> {
  const data: [string, unknown][] = [];
  for (const [key, { file, schema }] of motionDataFiles(registry)) {
    const path = join(projectRoot, file);
    if (!existsSync(path)) continue;
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      throw new ValidationError(`${file} cannot be read: ${asErrorMessage(error)}`);
    }
    data.push([key, parseLocalData(schema, parseYamlText(text, file, z.unknown()), file)]);
  }
  return Object.fromEntries(data);
}
