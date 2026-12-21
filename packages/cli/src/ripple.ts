import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { appendFile, copyFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { ValidationError, ensureDir, h3FrameAt, loadProject, providerFacts, providerForRole, type ProviderKind } from '@coreslopper/core';
import { isOwnClip } from './clip-assets.js';
import { imageSize } from './clip-options.js';
import { BatchSchema, SHOT_ID, projectTarget, runBatch, type BatchRunOptions } from './generate.js';
import { snapBoxAspect } from './image-ops.js';
import { resolveBinary } from './media.js';
import { clipAssetLines, writeClipAssets, type ClipAssetWrite } from './storyboard-edit.js';
import { latestVerdicts } from './verdicts.js';

export interface RippleOptions {
  /** The filed clip to change. */
  clip: string;
  /** Second of the frame to edit. */
  at: number;
  /** The change: the edit prompt for the frame, which is `image 1`; extra references follow as image 2, 3, … */
  prompt: string;
  /** Extra reference images for the edit (state, prop), relative to the working directory. */
  references?: string[];
  /** Shot the clip belongs to; names the attempt in `verdicts.jsonl`. */
  subject?: string;
  /** Attempt number of the result; default one after the last reviewed attempt of the subject, else 2. */
  attempt?: number;
  /** Where the result goes; default `<clip dir>/attempts/<name>-a<attempt>.mp4`. */
  out?: string;
  /** Also put the result in place of `clip`; the old one is kept as the previous attempt. */
  replace?: boolean;
  seed?: number;
  /** Provider of the frame's edit. */
  provider?: ProviderKind;
  /** Builds the provider adapters; used by tests. */
  providerFactory?: BatchRunOptions['providerFactory'];
  /** Extra cache-key material; tests pass a unique value to keep the workspace cache out. */
  cacheKey?: BatchRunOptions['cacheKey'];
}

export interface RippleResult {
  clip: string;
  second: number;
  out: string;
  attempt: number;
  /** The clip's frame at the second, as extracted. */
  frame: string;
  /** The edited frame the Ripple carries through the clip. */
  edited: string;
  replaced: boolean;
  /**
   * With `--replace` on a shot's own clip: what storyboard.yaml names as the shot's asset now (`writeClipAssets`).
   * `failed` leaves the replaced clip in place and says why the path was not written.
   */
  asset?: Pick<ClipAssetWrite, 'status' | 'field' | 'previous' | 'reason'>;
}

/**
 * Ripple a clip (CMD-RippleClip, ST-245): take its frame at the second, edit it whole as an `image.edit` generation,
 * and let the Max workflow's Ripple carry the edit through the clip (ST-244). The result is filed as the next attempt
 * and recorded in `assets/review/ripples.jsonl`, which the review reads. Every check of the Ripple item runs before
 * the edit.
 */
export async function rippleClip(projectDir: string, options: RippleOptions): Promise<RippleResult> {
  if (!options.prompt.trim()) throw new ValidationError('Pass --prompt: what the edit changes in the frame.');
  const target = projectTarget(await loadProject(projectDir));
  const root = target.paths.root;
  const rel = (path: string) => relative(root, path);
  const clip = resolve(options.clip);
  if (!existsSync(clip)) throw new ValidationError(`Missing clip: ${clip}`);
  const references = (options.references ?? []).map((reference) => resolve(reference));
  for (const reference of references) if (!existsSync(reference)) throw new ValidationError(`Missing reference image: ${reference}`);

  const extension = extname(clip) || '.mp4';
  const stem = basename(clip, extension);
  const verdicts = join(target.paths.assets, 'review', 'verdicts.jsonl');
  // A clip's verdicts are kept apart from its keyframe's (`latestVerdicts`).
  const reviewed = options.subject ? latestVerdicts(verdicts).get(`${options.subject} (clip)`)?.attempt : undefined;
  const attempt = options.attempt ?? (reviewed ?? 1) + 1;
  if (!Number.isInteger(attempt) || attempt < 2) throw new ValidationError(`--attempt must be a whole number of 2 or more, got ${attempt}.`);
  const attemptsDir = join(dirname(clip), 'attempts');
  const out = options.out ? resolve(options.out) : join(attemptsDir, `${stem}-a${attempt}${extension}`);
  // An attempt is kept with its verdict: a Ripple never takes the file of another attempt.
  if (existsSync(out)) {
    throw new ValidationError(
      `ripple: ${relative(root, out)} already exists; pass --shot so the Ripple is the shot's next attempt, or --attempt or --out.`,
    );
  }
  const shot = options.subject && SHOT_ID.test(options.subject) ? options.subject : undefined;
  const rippleItem = (edited: string) => ({
    operation: 'rippleVideo',
    role: 'video.ripple',
    id: `ripple:${stem}-a${attempt}`,
    video: rel(clip),
    references: [rel(edited)],
    rippleAtSeconds: options.at,
    out: rel(out),
    prompt: options.prompt,
    ...(shot ? { shot } : {}),
    ...(options.seed !== undefined ? { seed: options.seed } : {}),
  });
  const batchOptions = {
    log: false as const,
    ...(options.providerFactory ? { providerFactory: options.providerFactory } : {}),
    ...(options.cacheKey ? { cacheKey: options.cacheKey } : {}),
  };
  // The edited frame does not exist yet: the dry run checks the Ripple item (model, length, second) with the clip in
  // its place, so a Ripple that cannot run costs no edit.
  await runBatch(target, BatchSchema.parse([rippleItem(clip)]), { ...batchOptions, dryRun: true });

  const workDir = join(target.paths.assets, 'ripples');
  await ensureDir(workDir);
  const frame = join(workDir, `${stem}-a${attempt}-frame.png`);
  execFileSync(
    resolveBinary('ffmpeg'),
    ['-y', '-v', 'error', '-i', clip, '-vf', `select=eq(n\\,${h3FrameAt(options.at)})`, '-frames:v', '1', frame],
    { stdio: 'pipe' },
  );
  if (!existsSync(frame)) throw new ValidationError(`Could not take the frame at ${options.at} s of ${clip}.`);

  const role = 'image.edit';
  const provider = options.provider ?? providerForRole(target.config, role);
  const hosting = providerFacts(provider).hosting;
  const size = imageSize(frame);
  const edit = BatchSchema.parse([
    {
      operation: 'editImage',
      role,
      id: `ripple-frame:${stem}-a${attempt}`,
      prompt: options.prompt,
      references: [frame, ...references].map(rel),
      ...(options.seed !== undefined ? { seed: options.seed } : {}),
      // Local workflows take the size from the frame; cloud models need the ratio.
      ...(hosting === 'local' || hosting === 'mock'
        ? {}
        : { params: { aspect_ratio: snapBoxAspect({ x: 0, y: 0, ...size }, size).ratio } }),
    },
  ]);
  const [edited] = await runBatch(target, edit, { ...batchOptions, provider: options.provider });
  const editResult = edited?.result?.files[0];
  if (!editResult) throw new ValidationError('The edit returned no image.');
  // The edited frame stays with the project, beside the frame it was made from: the review reads it (ST-246).
  const editedFile = join(workDir, `${stem}-a${attempt}-edited${extname(editResult) || '.png'}`);
  await copyFile(editResult, editedFile);

  const [rippled] = await runBatch(target, BatchSchema.parse([rippleItem(editedFile)]), batchOptions);
  if (!rippled?.out) throw new ValidationError('The Ripple returned no clip.');

  let replaced = false;
  if (options.replace) {
    const previous = join(attemptsDir, `${stem}-a${attempt - 1}${extension}`);
    if (!existsSync(previous)) {
      await ensureDir(attemptsDir);
      await copyFile(clip, previous);
    }
    await copyFile(out, clip);
    replaced = true;
  }
  // The replaced clip is the filed one: the storyboard names it, also where it named the shot's other clip before
  // (the Ripple of an `_upscaled` clip). A clip that is not the shot's own is named by hand.
  let asset: RippleResult['asset'];
  if (replaced && shot && isOwnClip(shot, rel(clip))) {
    const [written] = await writeClipAssets(root, [{ shot, asset: rel(clip) }], { replace: true });
    if (written) {
      const { status, field, previous, reason } = written;
      asset = { status, ...(field ? { field } : {}), ...(previous ? { previous } : {}), ...(reason ? { reason } : {}) };
      if (status === 'failed' || status === 'kept') for (const line of clipAssetLines([written], { kept: true })) console.warn(`⚠ ${line}`);
    }
  }

  const result: RippleResult = {
    clip: rel(clip),
    second: options.at,
    out: rel(out),
    attempt,
    frame: rel(frame),
    edited: rel(editedFile),
    replaced,
    ...(asset ? { asset } : {}),
  };
  const log = join(target.paths.assets, 'review', 'ripples.jsonl');
  await ensureDir(dirname(log));
  await appendFile(
    log,
    `${JSON.stringify({ ...result, change: options.prompt, references: references.map(rel), subject: options.subject, time: new Date().toISOString() })}\n`,
  );
  return result;
}
