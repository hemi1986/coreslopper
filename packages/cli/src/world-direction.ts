import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  ValidationError,
  checkWorldDirection as worldDirectionCheck,
  worldDirectionPath,
  type LoadedProject,
  type ResolvedShot,
  type WorldDirectionAction,
  type WorldDirectionEffect,
  type WorldDirectionSwitch,
} from '@coreslopper/core';
import { projectSoundCues } from './script-canon.js';
import { validateProject } from './validate.js';

export interface WorldDirectionOptions {
  projectDir: string;
  shot: string;
}

export interface CheckedWorldDirection {
  project: LoadedProject;
  shot: ResolvedShot;
  /** The parsed file. */
  direction: Record<string, unknown>;
  /** Every action's start and end, every effect's start and stop, every switch's frame, as frames of the shot. */
  actions: WorldDirectionAction[];
  effects: WorldDirectionEffect[];
  switches: WorldDirectionSwitch[];
}

/**
 * CMD-WriteWorldDirection's check (ADR 0075 decision 3): the validated storyboard says the shot is a world shot, the
 * file is a mapping with a target and none of the storyboard's keys, and every time of an action, an effect and a
 * switch is a frame inside the shot – an anchor resolved with the project's timing at the master's frame rate. Nothing
 * is written.
 */
export async function checkWorldDirection(options: WorldDirectionOptions): Promise<CheckedWorldDirection> {
  const { projectDir, shot: shotId } = options;
  const { project, resolved } = await validateProject(projectDir, { write: false });
  const shot = resolved.shots.find((candidate) => candidate.id === shotId);
  const file = worldDirectionPath(shotId);
  let data: unknown;
  // A shot that is no world shot is refused before its file is read: a file may not even exist for it.
  if (shot?.source === 'world') {
    let raw: string;
    try {
      raw = await readFile(join(project.paths.root, file), 'utf8');
    } catch {
      throw new ValidationError(`${file} is missing`);
    }
    try {
      data = parseYaml(raw);
    } catch (error) {
      throw new ValidationError(`${file}: invalid YAML: ${(error as Error).message}`);
    }
  }
  if (!project.effectiveTiming) throw new ValidationError(`timing.json is missing in ${project.paths.root}.`);
  const checked = worldDirectionCheck({
    shotId,
    shot,
    data,
    timing: project.effectiveTiming,
    fps: project.config.formats.master.fps,
    cues: await projectSoundCues(project),
  });
  if (checked.problems.length > 0) throw new ValidationError(checked.problems[0]!, checked.problems.slice(1));
  return {
    project,
    shot: shot!,
    direction: data as Record<string, unknown>,
    actions: checked.actions as WorldDirectionAction[],
    effects: checked.effects,
    switches: checked.switches as WorldDirectionSwitch[],
  };
}

/** Whether a file is a world direction's place (`assets/worlds/<name>.yaml`), not the record, the stage file or a clip. */
export function isWorldDirectionFile(file: string): boolean {
  return /\.yaml$/.test(basename(file)) && basename(dirname(file)) === 'worlds' && basename(dirname(dirname(file))) === 'assets';
}
