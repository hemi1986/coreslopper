import { existsSync } from 'node:fs';
import { appendFile, copyFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import {
  ValidationError,
  ensureDir,
  isLoopbackHost,
  loadModelsConfig,
  loadProject,
  loadSeries,
  loadTelaModels,
  modelCatalog,
  modelSetState,
  providerFacts,
  providerForRole,
  resolveModel,
  telaSettings,
  type ProviderKind,
} from '@coreslopper/core';
import { imageSize } from './clip-options.js';
import { BatchSchema, projectTarget, runBatch, seriesTarget, type BatchRunOptions, type BatchTarget } from './generate.js';
import { boxMask, cropImage, cropScaled, editSize, parseBox, pasteBack, snapBoxAspect, type Box } from './image-ops.js';
import { committedEpisodeBudgets } from './series.js';
import { latestVerdicts } from './verdicts.js';

export interface PatchOptions {
  /** The image to repair. */
  image: string;
  /** `x,y,w,h` of the region to edit: fractions of the image (0-1) or pixels. */
  box: string;
  /** Edit prompt for the crop; the crop is `image 1`, extra references follow as image 2, 3, … */
  prompt: string;
  /** Extra reference images for the edit (state, prop), relative to the working directory. */
  references?: string[];
  /** Shot or reference the image belongs to; names the attempt in `verdicts.jsonl`. */
  subject?: string;
  /** Attempt number of the patched image; default: one after the last reviewed attempt of the subject, else 2. */
  attempt?: number;
  /** Where the patched image goes; default `<image dir>/attempts/<name>-a<attempt>.png`. */
  out?: string;
  /** Also put the patched image in place of `image`; the old one is kept as the previous attempt. */
  replace?: boolean;
  /** Width of the soft edge in pixels of the original; default 24. */
  feather?: number;
  /** Long side the crop is scaled to for the edit; default 1024. */
  size?: number;
  seed?: number;
  role?: string;
  provider?: ProviderKind;
  /** Run against a series canon instead of a project. */
  seriesDir?: string;
  /** On tela: a face fix of the box instead of a masked edit, for a face that is soft or off-model (ST-198). */
  faceFix?: boolean;
  /** On tela: the strength of the masked edit or face fix, 0.05 to 0.95; default 0.85, a face fix 0.65. */
  strength?: number;
  /** Replaces the edit generation; used by tests. Returns the edited crop. */
  edit?: (crop: string, prompt: string) => Promise<string>;
  /** Further options of the edit's batch run (a Tela double in tests). */
  run?: BatchRunOptions;
}

/** Tela's guide values for a masked edit and a face fix (F23 of docs/research/tela-local-provider.md). */
export const TELA_PATCH_STRENGTH = { mask: 0.85, faceFix: 0.65 } as const;

/** The still model of tela that takes a mask (ST-198). */
const TELA_MASK_MODEL = 'minimax-h3-image';

export interface PatchResult {
  image: string;
  out: string;
  attempt: number;
  box: Box;
  crop: string;
  edit: string;
  replaced: boolean;
  /** On tela: the mask sent with the whole image (white inside the box). */
  mask?: string;
}

/**
 * The target a region patch runs a masked edit on, or undefined for the crop edit (ST-198): the project's image edit
 * resolves to tela/minimax-h3-image; or to another tela model (Ideogram 4.6 takes no mask), and H3 Image is installed on
 * this computer, which then runs the patch.
 */
async function maskedEditTarget(target: BatchTarget, options: PatchOptions): Promise<BatchTarget | undefined> {
  if ((options.role ?? 'image.edit') !== 'image.edit' || (options.provider && options.provider !== 'tela')) return undefined;
  let resolved;
  try {
    resolved = resolveModel(modelCatalog(await loadModelsConfig()), {
      operation: 'image_edit',
      config: target.config,
      ...(options.provider ? { provider: options.provider } : {}),
    });
  } catch {
    return undefined;
  }
  if (resolved.provider !== 'tela') return undefined;
  if (resolved.catalogId === TELA_MASK_MODEL) return target;
  const settings = telaSettings(options.run?.tela?.env ?? process.env);
  if (!isLoopbackHost(new URL(settings.url).hostname)) return undefined;
  const set = (await loadTelaModels()).sets[TELA_MASK_MODEL];
  if (!set || !(await modelSetState(TELA_MASK_MODEL, set, settings.models)).installed) return undefined;
  const config = { ...target.config, model_choice: { ...target.config.model_choice, image_edit: { provider: 'tela' as const, model: TELA_MASK_MODEL } } };
  return { ...target, config } as BatchTarget;
}

/**
 * Edit one region of an image and paste it back: crop the box, scale it up, run
 * it as an `image.edit` generation (cache, manifest, budget), scale the result
 * back, and blend it into the original with a soft edge. Everything outside the
 * box stays pixel-identical. The result is filed as the next attempt.
 */
export async function patchImage(projectDir: string, options: PatchOptions): Promise<PatchResult> {
  let target: BatchTarget;
  if (options.seriesDir) {
    const loaded = await loadSeries(options.seriesDir);
    target = seriesTarget(loaded, await committedEpisodeBudgets(options.seriesDir, loaded.series.slug));
  } else {
    target = projectTarget(await loadProject(projectDir));
  }
  const root = target.paths.root;
  const image = resolve(options.image);
  if (!existsSync(image)) throw new ValidationError(`Missing image: ${image}`);
  if (!options.prompt.trim()) throw new ValidationError('Pass --prompt: what the edit changes inside the box.');
  const references = (options.references ?? []).map((reference) => resolve(reference));
  for (const reference of references) if (!existsSync(reference)) throw new ValidationError(`Missing reference image: ${reference}`);

  const size = imageSize(image);
  const masked = options.edit ? undefined : await maskedEditTarget(target, options);
  if (!masked && (options.faceFix || options.strength !== undefined)) {
    throw new ValidationError(`--face-fix and --strength are for a region patch on tela: the project's image edit runs on tela/${TELA_MASK_MODEL}, or on tela/ideogram-4.6 with that model set installed.`);
  }
  if (options.strength !== undefined && !(options.strength >= 0.05 && options.strength <= 0.95)) {
    throw new ValidationError(`--strength is 0.05 to 0.95; it is ${options.strength}.`);
  }
  if (masked) return patchMasked(masked, image, size, attemptOf(target, options), references, options);

  // Snap to a standard aspect: cloud edit models return one of these, and a
  // result of another shape would be cropped on paste-back.
  const { box, ratio } = snapBoxAspect(parseBox(options.box, size), size);
  const { extension, stem, attempt, attemptsDir, out } = attemptFiles(image, attemptOf(target, options), options);

  const workDir = join(target.paths.assets, 'patches');
  const crop = await cropImage(image, box, join(workDir, `${stem}-a${attempt}-crop.png`), editSize(box, options.size ?? 1024));
  let edit: string;
  if (options.edit) {
    edit = await options.edit(crop, options.prompt);
  } else {
    const role = options.role ?? 'image.edit';
    const provider = options.provider ?? providerForRole(target.config, role);
    const hosting = providerFacts(provider).hosting;
    const local = hosting === 'local' || hosting === 'mock';
    const batch = BatchSchema.parse([
      {
        operation: 'editImage',
        role,
        id: `patch:${stem}-a${attempt}`,
        prompt: options.prompt,
        references: [crop, ...references].map((path) => relative(root, path)),
        ...(options.seed !== undefined ? { seed: options.seed } : {}),
        // Local workflows take the size from the crop; cloud models need the ratio.
        ...(local ? {} : { params: { aspect_ratio: ratio } }),
      },
    ]);
    const [done] = await runBatch(target, batch, { ...options.run, provider: options.provider });
    const file = done?.result?.files[0];
    if (!file) throw new ValidationError('The edit returned no image.');
    edit = file;
  }
  await pasteBack(image, edit, box, out, options.feather ?? 24);
  const replaced = await replaceImage(image, out, attemptsDir, stem, extension, attempt, options);
  const rel = (path: string) => relative(root, path);
  return logPatch(target, { image: rel(image), out: rel(out), attempt, box, crop: rel(crop), edit: rel(edit), replaced }, references.map(rel), options);
}

function attemptOf(target: BatchTarget, options: PatchOptions): number {
  const verdicts = join(target.paths.assets, 'review', 'verdicts.jsonl');
  const reviewed = options.subject ? latestVerdicts(verdicts).get(options.subject)?.attempt : undefined;
  return options.attempt ?? (reviewed ?? 1) + 1;
}

function attemptFiles(image: string, attempt: number, options: PatchOptions) {
  const extension = extname(image) || '.png';
  const stem = basename(image, extension);
  const attemptsDir = join(dirname(image), 'attempts');
  const out = options.out ? resolve(options.out) : join(attemptsDir, `${stem}-a${attempt}${extension}`);
  return { extension, stem, attempt, attemptsDir, out };
}

/** `--replace`: the patched image takes the original's place; the original is kept as the previous attempt. */
async function replaceImage(image: string, out: string, attemptsDir: string, stem: string, extension: string, attempt: number, options: PatchOptions): Promise<boolean> {
  if (!options.replace) return false;
  const previous = join(attemptsDir, `${stem}-a${attempt - 1}${extension}`);
  if (!existsSync(previous)) {
    await ensureDir(attemptsDir);
    await copyFile(image, previous);
  }
  await copyFile(out, image);
  return true;
}

async function logPatch(target: BatchTarget, result: PatchResult, references: string[], options: PatchOptions): Promise<PatchResult> {
  const log = join(target.paths.assets, 'review', 'patches.jsonl');
  await ensureDir(dirname(log));
  await appendFile(
    log,
    `${JSON.stringify({ ...result, subject: options.subject, prompt: options.prompt, references, ...(options.faceFix ? { face_fix: true } : {}), at: new Date().toISOString() })}\n`,
  );
  return result;
}

/**
 * A region patch on tela (ST-198): the whole image and a mask that is white inside the box go to MiniMax H3 Image,
 * which regenerates the box with the rest of the picture in view. The box of the result is pasted back into the
 * original with the soft edge, so every pixel outside it stays the original's.
 */
async function patchMasked(
  target: BatchTarget,
  image: string,
  size: { width: number; height: number },
  attemptNumber: number,
  references: string[],
  options: PatchOptions,
): Promise<PatchResult> {
  const root = target.paths.root;
  const box = parseBox(options.box, size);
  const { extension, stem, attempt, attemptsDir, out } = attemptFiles(image, attemptNumber, options);
  const workDir = join(target.paths.assets, 'patches');
  // Named by the box: the mask is part of the edit's cache key by its path.
  const mask = await boxMask(size, box, join(workDir, `${stem}-mask-${box.x}_${box.y}_${box.width}x${box.height}.png`));
  const strength = options.strength ?? (options.faceFix ? TELA_PATCH_STRENGTH.faceFix : TELA_PATCH_STRENGTH.mask);
  const batch = BatchSchema.parse([
    {
      operation: 'editImage',
      role: 'image.edit',
      id: `patch:${stem}-a${attempt}`,
      prompt: options.prompt,
      references: [image, ...references].map((path) => relative(root, path)),
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
      params: { mask, strength, ...(options.faceFix ? { face_fix: true } : {}) },
    },
  ]);
  const [done] = await runBatch(target, batch, { ...options.run, ...(options.provider ? { provider: options.provider } : {}) });
  const edit = done?.result?.files[0];
  if (!edit) throw new ValidationError('The edit returned no image.');
  const crop = await cropScaled(edit, size, box, join(workDir, `${stem}-a${attempt}-crop.png`));
  await pasteBack(image, crop, box, out, options.feather ?? 24);
  const replaced = await replaceImage(image, out, attemptsDir, stem, extension, attempt, options);
  const rel = (path: string) => relative(root, path);
  return logPatch(
    target,
    { image: rel(image), out: rel(out), attempt, box, crop: rel(crop), edit: rel(edit), replaced, mask: rel(mask) },
    references.map(rel),
    options,
  );
}
