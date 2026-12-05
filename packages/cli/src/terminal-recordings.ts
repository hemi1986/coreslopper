import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ValidationError,
  asErrorMessage,
  checkTerminalRange,
  parseTerminalRecording,
  parseYamlText,
  terminalOverrunWarning,
  terminalProps,
  type ResolvedStoryboard,
  type TerminalRecording,
} from '@coreslopper/core';
import { z } from 'zod';

// The terminal recordings of a storyboard's Terminal shots, read and checked on every validation.

/** A recording of the project; `file` is its project path, which the messages name. */
async function readRecording(projectRoot: string, file: string): Promise<TerminalRecording> {
  const path = join(projectRoot, file);
  if (!existsSync(path)) throw new ValidationError(`${file} does not exist.`);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new ValidationError(`${file} cannot be read: ${asErrorMessage(error)}`);
  }
  return parseTerminalRecording(parseYamlText(text, file, z.unknown()), file);
}

/**
 * The recording of every Terminal shot, by its path as entered, with each shot's range checked against it. A refusal
 * names the shot; a range that plays longer than its shot adds a warning.
 */
export async function readTerminalRecordings(
  projectRoot: string,
  resolved: Pick<ResolvedStoryboard, 'shots' | 'warnings'>,
): Promise<Record<string, TerminalRecording>> {
  const recordings = new Map<string, TerminalRecording>();
  for (const shot of resolved.shots) {
    const props = terminalProps(shot);
    if (!props) continue;
    const recording =
      recordings.get(props.recording) ??
      (await readRecording(projectRoot, props.recording).catch((error: unknown) => {
        if (!(error instanceof ValidationError)) throw error;
        throw new ValidationError(`Terminal shot "${shot.id}": ${error.message}`, error.details);
      }));
    recordings.set(props.recording, recording);
    checkTerminalRange(shot.id, props, recording);
    const overrun = terminalOverrunWarning(shot, props, recording);
    if (overrun) resolved.warnings.push(overrun);
  }
  return Object.fromEntries(recordings);
}
