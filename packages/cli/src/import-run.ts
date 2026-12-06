import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ValidationError, asErrorMessage, importRunRecording, loadProject, writeTextAtomic } from '@coreslopper/core';
import { stringify } from 'yaml';

// CMD-ImportTerminalRecording → EVT-TerminalRecordingImported. `import-run`: a `kataster.run` file's shell calls as the project's terminal recording (feature kataster-run-import).

const NAME = /^[A-Za-z0-9_-]+$/;

export interface ImportRunCommandOptions {
  /** The recording's name; the file's base name when left out. */
  name?: string;
  maxLines?: number;
  from?: number;
  to?: number;
  force?: boolean;
}

export interface ImportRunResult {
  /** The recording's path in the project. */
  file: string;
  entries: number;
  cut: number;
}

const baseName = (file: string) => (file.split(/[\\/]/).pop() ?? file).replace(/\.[^.]*$/, '');

/** Reads `file` and writes `terminal/<name>.yaml` of the project; a refusal names the file and writes nothing. */
export async function importRun(projectRoot: string, file: string, options: ImportRunCommandOptions = {}): Promise<ImportRunResult> {
  const name = options.name ?? baseName(file);
  if (!NAME.test(name)) {
    throw new ValidationError(`${options.name === undefined ? `The file name ${JSON.stringify(name)} is no recording name; pass` : `${JSON.stringify(name)} is no recording name;`} --name with letters, digits, - and _.`);
  }
  const { paths } = await loadProject(projectRoot);
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (error) {
    throw new ValidationError(`${file} cannot be read: ${asErrorMessage(error)}`);
  }
  const { recording, cut } = importRunRecording(text, file, { name, maxLines: options.maxLines, from: options.from, to: options.to });
  const path = `terminal/${name}.yaml`;
  if (existsSync(join(paths.root, path)) && !options.force) {
    throw new ValidationError(`${path} exists; --force replaces it.`);
  }
  await writeTextAtomic(join(paths.root, path), stringify(recording));
  return { file: path, entries: recording.entries.length, cut };
}
