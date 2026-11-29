import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LottieSourceSchema,
  ValidationError,
  licenceNeedsCredit,
  licenceUnknown,
  lottieProps,
  lottieSidecarPath,
  readYamlFile,
  renderedMotionComponents,
  type LoadedProject,
} from '@coreslopper/core';

// The Lottie files of a storyboard's LottieLayer shots (ST-090): each needs its provenance sidecar
// `assets/lottie/<name>.source.yaml`, and the release credits carry the sidecar's credit.

/** A Lottie file a LottieLayer shot plays, with what its sidecar says. */
export interface UsedLottie {
  shot: string;
  /** The project path, `assets/lottie/<name>.json`. */
  path: string;
  /** The sidecar's project path. */
  sidecar: string;
  licence?: string;
  credit?: string;
}

/** The LottieLayer shots of a storyboard and the file each plays, in shot order. */
function lottieShots(project: Pick<LoadedProject, 'storyboard'>): { shot: string; path: string }[] {
  const shots: { shot: string; path: string }[] = [];
  for (const shot of project.storyboard?.shots ?? []) {
    if (!renderedMotionComponents(shot).includes('LottieLayer')) continue;
    const props = lottieProps(shot);
    if (props) shots.push({ shot: shot.id, path: props.src });
  }
  return shots;
}

/**
 * Check the files of every LottieLayer shot: the file exists and its provenance sidecar exists and loads. A failure
 * names the shot and the file; it returns what each sidecar says.
 */
export async function checkLottieFiles(project: Pick<LoadedProject, 'storyboard' | 'paths'>): Promise<UsedLottie[]> {
  const used: UsedLottie[] = [];
  for (const { shot, path } of lottieShots(project)) {
    const sidecar = lottieSidecarPath(path);
    if (!existsSync(resolve(project.paths.root, path))) {
      throw new ValidationError(`LottieLayer shot "${shot}" plays ${path}, which does not exist.`);
    }
    if (!existsSync(resolve(project.paths.root, sidecar))) {
      throw new ValidationError(
        `LottieLayer shot "${shot}" plays ${path}, which has no provenance sidecar ${sidecar} (source, landing_url, creator, licence, credit).`,
      );
    }
    let source;
    try {
      source = await readYamlFile(resolve(project.paths.root, sidecar), LottieSourceSchema);
    } catch (error) {
      if (!(error instanceof ValidationError)) throw error;
      const details = error.details.length ? `: ${error.details.join('; ')}` : '';
      throw new ValidationError(`LottieLayer shot "${shot}": the sidecar ${sidecar} of ${path} is invalid${details}.`, error.details);
    }
    used.push({ shot, path, sidecar, licence: source.licence, ...(source.credit ? { credit: source.credit } : {}) });
  }
  return used;
}

/** What the sidecars of the storyboard's Lottie files say; a missing or broken sidecar carries no licence. */
export async function usedLottieFiles(project: Pick<LoadedProject, 'storyboard' | 'paths'>): Promise<UsedLottie[]> {
  const used: UsedLottie[] = [];
  for (const { shot, path } of lottieShots(project)) {
    const sidecar = lottieSidecarPath(path);
    const source = await readYamlFile(resolve(project.paths.root, sidecar), LottieSourceSchema).catch(() => undefined);
    used.push({ shot, path, sidecar, ...(source ? { licence: source.licence } : {}), ...(source?.credit ? { credit: source.credit } : {}) });
  }
  return used;
}

/** The credit texts of the Lottie files the storyboard uses, once each. */
export async function usedLottieCredits(project: Pick<LoadedProject, 'storyboard' | 'paths'>): Promise<string[]> {
  const credits = (await usedLottieFiles(project)).map((file) => file.credit?.trim()).filter((credit): credit is string => Boolean(credit));
  return [...new Set(credits)];
}

/** The release TODOs of the Lottie files: a sidecar that does not load, an unknown licence, a credit the licence asks for. */
export function lottieTodos(files: UsedLottie[]): string[] {
  const todos: string[] = [];
  for (const file of files) {
    if (file.licence === undefined) todos.push(`animation ${file.path}: ${file.sidecar} is missing or does not load, so its licence is unknown`);
    else if (licenceUnknown(file.licence)) todos.push(`animation ${file.path}: the licence in ${file.sidecar} is unknown`);
    else if (!file.credit?.trim() && licenceNeedsCredit(file.licence)) {
      todos.push(`animation ${file.path}: the licence "${file.licence}" asks for a credit that is missing (${file.sidecar} credit)`);
    }
  }
  return [...new Set(todos)];
}

/** Whether a file is a Lottie provenance sidecar: `assets/lottie/<name>.source.yaml`. */
export function isLottieSidecar(file: string): boolean {
  const path = resolve(file).split('\\').join('/');
  return /\/assets\/lottie\/[^/]+\.source\.yaml$/.test(path);
}
