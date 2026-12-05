import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  TerminalRecordingSchema,
  checkTerminalRange,
  readYamlFile,
  terminalProps,
  type ResolvedStoryboard,
  type TerminalRecording,
} from '@coreslopper/core';

// The terminal recordings of a storyboard's Terminal shots, read and checked on every validation.

/** The recording of every Terminal shot, by its path as entered, with each shot's range checked against it. */
export async function readTerminalRecordings(
  projectRoot: string,
  resolved: Pick<ResolvedStoryboard, 'shots'>,
): Promise<Record<string, TerminalRecording>> {
  const recordings = new Map<string, TerminalRecording>();
  for (const shot of resolved.shots) {
    const props = terminalProps(shot);
    if (!props) continue;
    const path = join(projectRoot, props.recording);
    if (!recordings.has(props.recording) && existsSync(path)) {
      recordings.set(props.recording, await readYamlFile(path, TerminalRecordingSchema));
    }
    const recording = recordings.get(props.recording);
    if (recording) checkTerminalRange(shot.id, props, recording);
  }
  return Object.fromEntries(recordings);
}
