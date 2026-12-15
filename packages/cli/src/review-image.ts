import { existsSync, realpathSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { ValidationError, ensureDir, loadModelsConfig, loadProject } from '@coreslopper/core';
import { claudeOutput, claudeRunner } from './claude-agent.js';
import { checkFixOperation, fixOperationModels, parseFixOperation, type FixOperation, type FixOperationModels } from './fix-operation.js';
import { clipFrames, imagePsnr } from './image-ops.js';

/**
 * One art-director verdict on one image, as written to `assets/review/verdicts.jsonl`.
 * The review runs headless (`claude -p --agent art-director`) in its own context, so the
 * caller (a stage runner in a generate → review → fix loop) only ever sees this line.
 */
export interface ImageVerdict {
  image: string;
  /** Shot id for a keyframe or clip frame, or a label like `state:hf7/walkman-shared` for a reference. */
  subject: string;
  attempt: number;
  verdict: 'pass' | 'fail';
  score: number;
  issues: string[];
  fix_prompt: string;
  /** A failed clip: how it is repaired by a clip edit or a clip dub instead of generated again (ST-199). */
  fix_operation?: FixOperation;
  reviewedAt: string;
  /** A clip review: the clip the frames came from. */
  clip?: string;
  /** A clip review: PSNR in dB of the first frame against the start keyframe (see START_DRIFT_DB). */
  startFramePsnr?: number;
}

/** Below this PSNR the first frame of a clip no longer shows its start keyframe; the reviewer is told to compare them. */
export const START_DRIFT_DB = 20;

/**
 * The only reasons to fail an image. A loop that fails on taste never converges, so every
 * other finding is a note and the image passes.
 */
export const BLOCKING_DEFECTS =
  'a wrong or drifted character identity; a wrong number of arms, hands, legs, or other anatomy; a character in the wrong continuity state, a prop or cable attached wrong, or something physically impossible; a missing or wrong prop, character, or plate the shot names; misspelled screen text; a break with an approved neighbouring frame in layout, facing, or design; a recognizable real person or trademark; the keyframe or clip frame of a Short opener (a shot with shortOpener: true) framed as a wide or establishing shot or as a title card, with the subject clearly under half the frame height of the 9:16 crop';

export const VERDICT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    score: { type: 'number', minimum: 0, maximum: 10 },
    issues: { type: 'array', items: { type: 'string' } },
    fix_prompt: { type: 'string' },
    fix_operation: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['edit', 'dub'] },
        edit: { type: 'string', enum: ['prompt', 'mask', 'face_fix'] },
        box: {
          type: 'object',
          properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } },
          required: ['x', 'y', 'width', 'height'],
          additionalProperties: false,
        },
      },
      required: ['type'],
      additionalProperties: false,
    },
  },
  required: ['verdict', 'score', 'issues', 'fix_prompt'],
  additionalProperties: false,
} as const;

export interface ReviewImageOptions {
  /** Image(s) to judge. */
  images?: string[];
  /** A clip to judge instead: its first, middle, and last frame are extracted and reviewed. */
  clip?: string;
  /** The keyframe a clip starts from; default `assets/keyframes/<shot>.png` (or its chain start frame). */
  startFrame?: string;
  /** Replaces the frame extraction of a clip review; used by tests. */
  frames?: (clip: string, directory: string) => Promise<string[]>;
  shot?: string;
  /** Reference under review instead of a shot, e.g. `state:hf7/walkman-shared`, `plate:house-ruin/yard-wide`, `prop:scarf`. */
  ref?: string;
  attempt?: number;
  /** Extra checks for this image, e.g. the issues a previous attempt failed on. */
  focus?: string;
  /** Replaces the `claude` call; used by tests. */
  runner?: (prompt: string) => Promise<string>;
}

export function buildReviewPrompt(input: {
  projectDir: string;
  images: string[];
  shot?: string;
  ref?: string;
  neighbours: string[];
  focus?: string;
  attempt?: number;
  /** A clip review: the clip, its start keyframe, and how far the first frame is from it. */
  clip?: { path: string; startFrame?: string; psnr?: number };
  /** A clip review: which repairs the project can run (a model resolves for `video_edit` / `video_dub`). */
  fixOperations?: FixOperationModels;
}): string {
  const lines = [
    input.clip
      ? `Review the clip ${input.clip.path} of ${input.projectDir} by exactly these frames (first, middle, last): ${input.images.join(', ')}.`
      : `Review exactly these image(s) of ${input.projectDir}: ${input.images.join(', ')}.`,
  ];
  if (input.clip?.startFrame) {
    lines.push(
      input.clip.psnr !== undefined && input.clip.psnr < START_DRIFT_DB
        ? `The clip starts from the keyframe ${input.clip.startFrame}, but its first frame differs from it (PSNR ${input.clip.psnr.toFixed(1)} dB): compare the two, and fail the clip when the framing, the set, or a character's design changed.`
        : `The clip starts from the approved keyframe ${input.clip.startFrame}; judge what the motion did to it, not the keyframe itself.`,
    );
  }
  if (input.shot) {
    lines.push(
      `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (keyframe prompt, refs.plate, refs.props, refs.states) and check the image against it and against those reference images.`,
    );
  }
  if (input.ref) {
    lines.push(
      `The image is the continuity reference ${input.ref}: check it against its entry in the canon (characters.yaml states, sets.yaml plates or props) and the character sheets.`,
    );
  }
  if (input.neighbours.length > 0) {
    lines.push(`Neighbouring frames already approved, for continuity: ${input.neighbours.join(', ')}.`);
  }
  lines.push(
    `Fail only for a blocking defect: ${BLOCKING_DEFECTS}. Everything else (light, texture, small artefacts, taste, anything a clip, crop, or the edit hides) is a note: the verdict stays pass and the note goes into issues prefixed "note:".`,
  );
  if ((input.attempt ?? 1) > 1) {
    lines.push(
      `This is attempt ${input.attempt}, regenerated to fix the previous blocking defects${input.focus ? `: ${input.focus}` : ''}. Check that those are fixed and that no new blocking defect appeared; raise no new notes.`,
    );
  } else if (input.focus) {
    lines.push(`Check in particular: ${input.focus}`);
  }
  if (input.clip && input.fixOperations) lines.push(...fixOperationLines(input.fixOperations));
  lines.push(
    'Judge only these image(s). Answer with the structured verdict: verdict, score 0-10, issues (each "<issue> -> <fix>"), and fix_prompt (a complete corrected edit prompt for the next attempt that fixes only the blocking defects, or "none").',
  );
  return lines.join('\n');
}

/** What the art director is told about the repairs of a failed clip: which exist here, and how to name one. */
export function fixOperationLines(models: FixOperationModels): string[] {
  const available = [models.edit ? 'a clip edit (`fix_operation` type "edit")' : '', models.dub ? 'a clip dub (`fix_operation` type "dub")' : ''].filter(Boolean);
  if (available.length === 0) return ['This project has no model for a clip edit or a clip dub: name no `fix_operation`.'];
  return [
    `If the clip fails, you may name how it is repaired in \`fix_operation\`: ${available.join(' or ')}. Without it the clip is generated again. Name none when the clip fails as a whole (wrong action, wrong character, broken motion). The fix_prompt then says what the edited part shows or what is heard, not what was wrong.`,
  ];
}

/** Extract the verdict from `claude -p --output-format json` output (structured or text fallback). */
export function parseVerdict(raw: string): Pick<ImageVerdict, 'verdict' | 'score' | 'issues' | 'fix_prompt' | 'fix_operation'> {
  const { record, text } = claudeOutput(raw, 'Art-director review');
  if (record) {
    const structured = record.structured_output ?? ('verdict' in record ? record : undefined);
    if (structured && typeof structured === 'object' && 'verdict' in structured) {
      return normalise(structured as Record<string, unknown>);
    }
  }
  const embedded = text.match(/\{[\s\S]*"verdict"[\s\S]*\}/);
  if (embedded) {
    try {
      return normalise(JSON.parse(embedded[0]) as Record<string, unknown>);
    } catch {
      // fall through to the text format
    }
  }
  const verdict = text.match(/VERDICT:\s*(pass|fail)/i)?.[1]?.toLowerCase();
  if (!verdict) throw new ValidationError(`No verdict in art-director output: ${text.slice(0, 200)}`);
  const score = Number(text.match(/SCORE:\s*([\d.]+)/i)?.[1] ?? 0);
  const issues = [...text.matchAll(/^\s*-\s+(.+)$/gm)].map((match) => (match[1] ?? '').trim());
  const fix = text.match(/FIX_PROMPT:\s*([\s\S]*)$/i)?.[1]?.trim() ?? 'none';
  return { verdict: verdict as 'pass' | 'fail', score, issues, fix_prompt: fix };
}

/** Run the art director on a prompt and parse its verdict; an answer in prose without a verdict gets one rerun. */
export async function judge(run: (prompt: string) => Promise<string>, prompt: string): Promise<ReturnType<typeof parseVerdict>> {
  try {
    return parseVerdict(await run(prompt));
  } catch (error) {
    if (!(error instanceof ValidationError) || !error.message.startsWith('No verdict')) throw error;
    return parseVerdict(await run(prompt));
  }
}

/** A fail whose issues are all notes is a pass: only blocking defects stop an image. */
export function notesOnlyPass<T extends { verdict: 'pass' | 'fail'; issues: string[]; fix_prompt: string }>(verdict: T): T {
  if (verdict.verdict === 'fail' && verdict.issues.length > 0 && verdict.issues.every((issue) => /^\W*note\b/i.test(issue))) {
    const { fix_operation: _repair, ...rest } = verdict as T & { fix_operation?: unknown };
    return { ...rest, verdict: 'pass', fix_prompt: 'none' } as unknown as T;
  }
  return verdict;
}

function fixOf(value: unknown): { fix_operation?: FixOperation } {
  const fix = parseFixOperation(value);
  return fix ? { fix_operation: fix } : {};
}

function normalise(value: Record<string, unknown>): Pick<ImageVerdict, 'verdict' | 'score' | 'issues' | 'fix_prompt' | 'fix_operation'> {
  const verdict = String(value.verdict).toLowerCase();
  if (verdict !== 'pass' && verdict !== 'fail') throw new ValidationError(`Unknown verdict "${verdict}".`);
  return {
    verdict,
    score: Number(value.score ?? 0),
    issues: Array.isArray(value.issues) ? value.issues.map(String) : [],
    fix_prompt: String(value.fix_prompt ?? 'none'),
    ...fixOf(value.fix_operation),
  };
}

/** Neighbouring keyframes of a shot that exist on disk (previous and next shot). */
function neighbourKeyframes(shotIds: string[], shot: string, keyframesDir: string): string[] {
  const index = shotIds.indexOf(shot);
  if (index < 0) return [];
  return [shotIds[index - 1], shotIds[index + 1]]
    .filter((id): id is string => Boolean(id))
    .map((id) => join(keyframesDir, `${id}.png`))
    .filter((path) => existsSync(path));
}

export async function reviewImage(projectDir: string, options: ReviewImageOptions): Promise<ImageVerdict> {
  if (!options.shot && !options.ref) throw new ValidationError('Pass --shot <id> or --ref <kind:id>.');
  if (options.clip && options.images?.length) throw new ValidationError('Pass --image or --clip, not both.');
  if (!options.clip && !options.images?.length) throw new ValidationError('Pass --image <png> or --clip <mp4>.');
  if (options.clip && !options.shot) throw new ValidationError('A clip review needs --shot <id>.');
  // A series canon (projects/<slug>/series.yaml) has no storyboard; its verdicts go to review/.
  const isSeries = existsSync(join(projectDir, 'series.yaml'));
  if (isSeries && options.shot) throw new ValidationError('A series canon has no shots; pass --ref.');
  const project = isSeries ? undefined : await loadProject(projectDir);
  const root = process.cwd();
  const clip = options.clip ? resolve(options.clip) : undefined;
  if (clip && !existsSync(clip)) throw new ValidationError(`Missing clip: ${clip}`);
  const images = clip
    ? await (options.frames ?? clipFrames)(clip, join(project?.paths.assets ?? projectDir, 'review', 'frames'))
    : (options.images ?? []).map((image) => resolve(image));
  for (const image of images) if (!existsSync(image)) throw new ValidationError(`Missing image: ${image}`);

  const shotIds = (project?.storyboard?.shots ?? []).map((shot) => shot.id);
  if (options.shot && project?.storyboard && !shotIds.includes(options.shot)) {
    throw new ValidationError(`Shot ${options.shot} is not in storyboard.yaml.`);
  }
  const keyframesDir = join(project?.paths.assets ?? projectDir, 'keyframes');
  const neighbours = options.shot ? neighbourKeyframes(shotIds, options.shot, keyframesDir) : [];
  const rel = (path: string) => relative(root, path) || path;
  // A clip is also measured against the keyframe it starts from: a model that lets go of the start frame shows here.
  let startFrame: string | undefined;
  let startFramePsnr: number | undefined;
  if (clip && options.shot) {
    const candidates = options.startFrame
      ? [resolve(options.startFrame)]
      : [join(keyframesDir, 'chain', `${options.shot}-start.png`), join(keyframesDir, `${options.shot}.png`)];
    startFrame = candidates.find((path) => existsSync(path));
    if (options.startFrame && !startFrame) throw new ValidationError(`Missing start frame: ${candidates[0]}`);
    if (startFrame && !options.frames) {
      const psnr = imagePsnr(images[0]!, startFrame);
      startFramePsnr = Number.isFinite(psnr) ? Number(psnr.toFixed(1)) : 99;
    }
  }
  const prompt = buildReviewPrompt({
    projectDir: rel(resolve(projectDir)),
    images: images.map(rel),
    shot: options.shot,
    ref: options.ref,
    neighbours: neighbours.filter((path) => !images.includes(path)).map(rel),
    focus: options.focus,
    attempt: options.attempt,
    ...(clip ? { clip: { path: rel(clip), ...(startFrame ? { startFrame: rel(startFrame) } : {}), ...(startFramePsnr !== undefined ? { psnr: startFramePsnr } : {}) } } : {}),
    ...(clip && project ? { fixOperations: fixOperationModels(await loadModelsConfig(), project.config) } : {}),
  });

  // Media linked to CORESLOPPER_MEDIA_DIR lives outside the workspace; let the reviewer read it.
  const extraDirs = [...new Set([...images, ...(startFrame ? [startFrame] : [])].map((image) => dirname(realpathSync(image))))].filter(
    (dir) => relative(root, dir).startsWith('..'),
  );
  const run = options.runner ?? claudeRunner(root, extraDirs, { agent: 'art-director', label: 'Art-director review', schema: VERDICT_JSON_SCHEMA });
  const parsed = notesOnlyPass(await judge(run, prompt));
  checkFixOperation(parsed, clip ? 'clip' : 'image');
  const verdict: ImageVerdict = {
    image: rel(images[0] ?? ''),
    subject: options.shot ?? options.ref ?? '',
    attempt: options.attempt ?? 1,
    ...parsed,
    reviewedAt: new Date().toISOString(),
    ...(clip ? { clip: rel(clip) } : {}),
    ...(startFramePsnr !== undefined ? { startFramePsnr } : {}),
  };
  const log = project ? join(project.paths.assets, 'review', 'verdicts.jsonl') : join(projectDir, 'review', 'verdicts.jsonl');
  await ensureDir(dirname(log));
  await appendFile(log, `${JSON.stringify(verdict)}\n`);
  return verdict;
}
