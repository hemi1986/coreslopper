import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { BlockoutRenderRecordSchema, ValidationError, ensureDir, loadProject } from '@coreslopper/core';
import { claudeOutput, claudeRunner } from './claude-agent.js';
import { endKeyframeImage, guideFrameImage, guideFrameOf, guideFrameSecond, isEndKeyframeOf } from './guide-frames.js';
import { clipFrameAt, clipFrames, imagePsnr } from './image-ops.js';
import { validateProject } from './validate.js';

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
  reviewedAt: string;
  /** A clip review: the clip the frames came from. */
  clip?: string;
  /** A clip review: PSNR in dB of the first frame against the start keyframe (see START_DRIFT_DB). */
  startFramePsnr?: number;
  /**
   * A world shot review: the input hash and quality of the world render it judged, from `assets/worlds/render.json`.
   * A verdict on a draft or on an earlier world render does not count for the current final one.
   */
  worldRender?: { inputHash: string; quality: 'draft' | 'final' };
}

/** Below this PSNR the first frame of a clip no longer shows its start keyframe; the reviewer is told to compare them. */
export const START_DRIFT_DB = 20;

/** The only reasons to fail a world shot (ST-266): it has no keyframe, so these are about the rendered picture. */
export const WORLD_BLOCKING_DEFECTS =
  "an empty or broken frame, the camera inside or through an object, the shot's subject out of frame or hidden, a move or effect the description names that does not happen, a break with the style bible, a thing that glows or switches on without the shot asking for it, a decorative effect the shot's description gives no cause";

/** What makes a picture look like another film (ADR 0079): design, size, density, light and effects. */
export const LOOK_DEFECTS =
  "a person, creature or robot in a shot that does not match its approved reference or has none; figures at the same distance whose heights contradict the character bible; a look clearly more reduced than the approved neighbouring shots or the plate; a thing that glows, pulses or switches on without the shot asking for it; a decorative effect the shot's description gives no cause (a splash, sudden smoke or steam, a dust burst, sparks)";

/**
 * The only reasons to fail an image. A loop that fails on taste never converges, so every
 * other finding is a note and the image passes.
 */
export const BLOCKING_DEFECTS =
  'a wrong or drifted character identity; ' +
  LOOK_DEFECTS +
  '; a wrong number of arms, hands, legs, or other anatomy; a character in the wrong continuity state, a prop or cable attached wrong, or something physically impossible; a missing or wrong prop, character, or plate the shot names; misspelled screen text; a break with an approved neighbouring frame in layout, facing, or design; a recognizable real person or trademark; the keyframe or clip frame of a Short opener (a shot with shortOpener: true) framed as a wide or establishing shot or as a title card, with the subject clearly under half the frame height of the 9:16 crop; a camera shot whose move did not happen as its recipe\'s "what a viewer sees" describes; a blockout preview missing a character or putting a character out of frame, a move the shot does not ask for, or a camera that does not show the action; a clip with a control video that does not follow a mannequin\'s place, a move or a camera move; a guide frame that changes the character, the set, the light or the framing of the shot\'s keyframe; a clip that does not reach a guide frame at its second; an end keyframe that changes the character, the set or the light of the shot\'s keyframe; a first-and-last-frame clip that does not land on its end keyframe; a continued clip whose first frame visibly jumps from the last frame of its predecessor; a Ripple attempt whose change does not hold from the first frame to the last, or that changes more than the change asks; in a world shot, ' +
  WORLD_BLOCKING_DEFECTS;

export const VERDICT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail'] },
    score: { type: 'number', minimum: 0, maximum: 10 },
    issues: { type: 'array', items: { type: 'string' } },
    fix_prompt: { type: 'string' },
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
  /** Replaces the frame extraction at a guide frame's second; used by tests. */
  frameAt?: (clip: string, seconds: number, output: string) => Promise<string>;
  shot?: string;
  /** Reference under review instead of a shot, e.g. `state:hf7/walkman-shared`, `plate:house-ruin/yard-wide`, `prop:scarf`. */
  ref?: string;
  /** Judge a shot's rendered blockout preview (`assets/blockouts/<shot>.preview.mp4`); subject `blockout:<shot>`. */
  blockout?: string;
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
  /** The shot's camera shot slug (ADR 0072, 0076). */
  cameraShot?: string;
  /** The camera shot's clip is reference-to-video without a keyframe or plate (`cameraRoute: reference`, ADR 0072). */
  cameraReference?: boolean;
  /** A blockout preview under review (ST-229): the shot's description is the reference. */
  blockout?: { preview: string };
  /** A clip with a control video: its blockout preview and the preview's frames at the same positions. */
  controlPreview?: { preview: string; frames: string[] };
  /** A guide frame under review (ST-239): its number (from 1) and the shot's keyframe it is judged against. */
  guideFrame?: { number: number; keyframe: string };
  /** A shot's end keyframe under review: the shot's keyframe it is an edit of. */
  endKeyframe?: { keyframe: string };
  /** A first-and-last-frame clip: its last frame beside the end keyframe it must land on. */
  endCheck?: { frame: string; image: string };
  /** A clip with guide frames: the clip's frame at each guide frame's second, beside that guide frame. */
  guideChecks?: { atSeconds: number; frame: string; image: string }[];
  /** A clip of a chained shot: the shot it chains from; its start frame is that clip's last frame. */
  continues?: string;
  ref?: string;
  neighbours: string[];
  focus?: string;
  attempt?: number;
  /** A clip review: the clip, its start keyframe, and how far the first frame is from it. */
  clip?: { path: string; startFrame?: string; psnr?: number };
  /** A Ripple attempt (ST-246): the change, the edited frame and its second in the clip. */
  ripple?: { change: string; edited: string; second: number };
}): string {
  const lines = [
    input.blockout
      ? `Review the blockout preview ${input.blockout.preview} of ${input.projectDir} by exactly these frames (first, middle, last): ${input.images.join(', ')}.`
      : input.clip
        ? `Review the clip ${input.clip.path} of ${input.projectDir} by exactly these frames (first, middle, last): ${input.images.join(', ')}.`
        : `Review exactly these image(s) of ${input.projectDir}: ${input.images.join(', ')}.`,
  ];
  if (input.clip?.startFrame && input.continues !== undefined) {
    lines.push(
      `The clip continues the clip of shot ${input.continues}: ${input.clip.startFrame} is that clip's last frame. Compare the first frame with it. A visible jump is a blocking defect: a pose, a position, the framing, the set or the light that does not follow on.`,
    );
  } else if (input.clip?.startFrame && !input.cameraReference && input.controlPreview === undefined && input.blockout === undefined) {
    lines.push(
      input.clip.psnr !== undefined && input.clip.psnr < START_DRIFT_DB
        ? `The clip starts from the keyframe ${input.clip.startFrame}, but its first frame differs from it (PSNR ${input.clip.psnr.toFixed(1)} dB): compare the two, and fail the clip when the framing, the set, or a character's design changed.`
        : `The clip starts from the approved keyframe ${input.clip.startFrame}; judge what the motion did to it, not the keyframe itself.`,
    );
  }
  if (input.shot) {
    if (input.blockout !== undefined) {
      lines.push(
        `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (description, camera, refs.characters) and judge the blockout preview against it: grey 3D mannequins, simple props and camera keys in ${input.projectDir}/assets/blockouts/${input.shot}.json, planned before its clip is queued.`,
        'A character missing or not in frame, a move the shot does not ask for, and a camera that does not show the action are blocking defects.',
        'Grey mannequins and bare solids are the form of a preview: its look, materials, density and light are not judged, and a mannequin needs no reference.',
      );
    } else if (input.controlPreview !== undefined) {
      lines.push(
        `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (description, camera, refs.props, refs.states) and its blockout plan in ${input.projectDir}/assets/blockouts/${input.shot}.json (mannequins, moves, props, camera keys, control type and strength); judge this clip with a control video against its blockout preview ${input.controlPreview.preview} at the same frames (first, middle, last): ${input.controlPreview.frames.join(', ')}.`,
        "A mannequin's place, a move or a camera move the clip does not follow is a blocking defect.",
        'The fix prompt names a new prompt, a changed blockout, or a higher control strength (up to 1.5); the ai-clips agent applies it with `queue add --replace`.',
      );
    } else if (input.cameraShot !== undefined && !input.cameraReference) {
      lines.push(
        `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (cameraShot, keyframe prompt, refs.props, refs.states) and judge the clip against its camera shot recipe at .claude/skills/h3-camera-shots/shots/${input.cameraShot}.md – its Effect, what a viewer sees – and against the keyframe it starts from.`,
      );
    } else if (input.cameraShot !== undefined) {
      lines.push(
        `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (cameraShot, refs.props, refs.states) and judge the clip against its camera shot recipe at .claude/skills/h3-camera-shots/shots/${input.cameraShot}.md – its Effect, what a viewer sees.`,
        "This is a reference-to-video camera-shot clip without a keyframe or plate: its background and framing may differ from the shot's keyframe and drift between frames by design. Judge it against the recipe's Effect, not against a keyframe or plate, and do not fail it for background drift or framing differences from the keyframe or neighbouring frames.",
      );
    } else if (input.guideFrame !== undefined) {
      lines.push(
        `It is guide frame ${input.guideFrame.number} of storyboard shot ${input.shot}, a keyframe the shot's clip passes through: judge it like a keyframe against guideFrames[${input.guideFrame.number - 1}].prompt of that shot in ${input.projectDir}/storyboard.yaml (and its refs.props, refs.states), and against the shot's keyframe ${input.guideFrame.keyframe}.`,
        "A guide frame that changes the character, the set, the light or the framing of the shot's keyframe is a blocking defect.",
      );
    } else if (input.endKeyframe !== undefined) {
      lines.push(
        `It is the end keyframe of storyboard shot ${input.shot}, the frame the shot's clip lands on: judge it like a keyframe against prompts.endKeyframe of that shot in ${input.projectDir}/storyboard.yaml (and its refs.props, refs.states), and against the shot's keyframe ${input.endKeyframe.keyframe}.`,
        "An end keyframe that changes the character, the set or the light of the shot's keyframe is a blocking defect.",
      );
    } else {
      lines.push(
        `They belong to storyboard shot ${input.shot}: read that shot in ${input.projectDir}/storyboard.yaml (keyframe prompt, cameraShot, refs.plate, refs.props, refs.states) and check the image against it and against those reference images.`,
      );
    }
  }
  if (input.ripple) {
    lines.push(
      `The clip is a Ripple attempt: its frame at ${input.ripple.second} s was edited ("${input.ripple.change}", the edited frame ${input.ripple.edited}) and the edit carried through the whole clip, which renders every frame again. Judge it like a new clip, and check that the change holds from the first frame to the last and that nothing changed beyond it; a face or small detail that drifts from the edited frame is a blocking defect only where the defects below name it. Against a predecessor the change itself is no jump.`,
    );
  }
  if (input.guideChecks?.length) {
    const checks = input.guideChecks.map((check) => `at ${check.atSeconds} s ${check.frame} against ${check.image}`);
    lines.push(
      `The clip passes through guide frames: judge these captured frames of it too, ${checks.join('; ')}.`,
      'A guide frame the clip does not reach at its second is a blocking defect.',
    );
  }
  if (input.endCheck) {
    lines.push(
      `The clip runs from its keyframe to the end keyframe ${input.endCheck.image}: compare its last frame ${input.endCheck.frame} with it.`,
      'A clip that does not land on its end keyframe is a blocking defect.',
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
  lines.push(
    input.blockout !== undefined || input.controlPreview !== undefined
      ? 'Judge only these image(s). Answer with the structured verdict: verdict, score 0-10, issues (each "<issue> -> <fix>"), and fix_prompt (what to change in the prompt, the blockout, or its control strength (up to 1.5) to fix only the blocking defects, or "none").'
      : 'Judge only these image(s). Answer with the structured verdict: verdict, score 0-10, issues (each "<issue> -> <fix>"), and fix_prompt (a complete corrected edit prompt for the next attempt that fixes only the blocking defects, or "none").',
  );
  return lines.join('\n');
}

/** Extract the verdict from `claude -p --output-format json` output (structured or text fallback). */
export function parseVerdict(raw: string): Pick<ImageVerdict, 'verdict' | 'score' | 'issues' | 'fix_prompt'> {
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
    return { ...verdict, verdict: 'pass', fix_prompt: 'none' };
  }
  return verdict;
}

function normalise(value: Record<string, unknown>): Pick<ImageVerdict, 'verdict' | 'score' | 'issues' | 'fix_prompt'> {
  const verdict = String(value.verdict).toLowerCase();
  if (verdict !== 'pass' && verdict !== 'fail') throw new ValidationError(`Unknown verdict "${verdict}".`);
  return {
    verdict,
    score: Number(value.score ?? 0),
    issues: Array.isArray(value.issues) ? value.issues.map(String) : [],
    fix_prompt: String(value.fix_prompt ?? 'none'),
  };
}

/** What the review reads of a Ripple's record in `assets/review/ripples.jsonl` (ST-245). */
interface RippleRecord {
  clip: string;
  out: string;
  second: number;
  change: string;
  edited: string;
  replaced?: boolean;
  /** When the Ripple filed its attempt (ISO); the files are written before the record. */
  time: string;
}

/** A file written this long after its record no longer holds the Ripple: another generation replaced it. */
const RIPPLE_RECORD_SLACK_MS = 2_000;

/**
 * The last Ripple record of a clip under review, by the clip's project-relative path: its attempt file, or the clip a
 * replacing Ripple took the place of – while the file is still the Ripple's, not written after its record. A torn
 * line from a killed run is left out.
 */
function rippleRecordOf(path: string, clip: string, file: string): RippleRecord | undefined {
  if (!existsSync(path)) return undefined;
  const written = statSync(file).mtimeMs;
  let found: RippleRecord | undefined;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let record: RippleRecord;
    try {
      record = JSON.parse(line) as RippleRecord;
    } catch {
      continue;
    }
    if (record.out !== clip && !(record.replaced === true && record.clip === clip)) continue;
    found = written <= Date.parse(record.time) + RIPPLE_RECORD_SLACK_MS ? record : undefined;
  }
  return found;
}

/** The folders of `files` outside `root`, by their real path: what a headless review must be allowed to read. */
export function outsideDirs(root: string, files: string[]): string[] {
  return [...new Set(files.map((file) => dirname(realpathSync(file))))].filter((dir) => relative(root, dir).startsWith('..'));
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

/** A shot's rendered blockout preview, from its render record when it names one, else the standard path (ST-229). */
function blockoutPreviewPath(projectRoot: string, shot: string): string {
  const dir = join(projectRoot, 'assets', 'blockouts');
  const recordPath = join(dir, `${shot}.render.json`);
  if (existsSync(recordPath)) {
    try {
      const record = BlockoutRenderRecordSchema.parse(JSON.parse(readFileSync(recordPath, 'utf8')));
      if (record.shot === shot) return resolve(projectRoot, record.preview);
    } catch {
      // fall through to the standard path, whose missing file the caller reports
    }
  }
  return join(dir, `${shot}.preview.mp4`);
}

export async function reviewImage(projectDir: string, options: ReviewImageOptions): Promise<ImageVerdict> {
  if (!options.shot && !options.ref && !options.blockout) throw new ValidationError('Pass --shot <id> or --ref <kind:id>.');
  if (options.blockout && (options.clip || options.images?.length)) {
    throw new ValidationError('Pass --blockout or --image/--clip, not both.');
  }
  if (options.blockout && options.ref) throw new ValidationError('A blockout review takes no --ref.');
  if (options.blockout && options.startFrame) throw new ValidationError('Pass --blockout without --start-frame.');
  if (options.blockout && options.shot !== undefined && options.shot !== options.blockout) {
    throw new ValidationError(`Pass --blockout ${options.blockout} or --shot ${options.shot}, not both a blockout and another shot.`);
  }
  if (options.clip && options.images?.length) throw new ValidationError('Pass --image or --clip, not both.');
  if (!options.blockout && !options.clip && !options.images?.length) throw new ValidationError('Pass --image <png> or --clip <mp4>.');
  if (options.clip && !options.shot) throw new ValidationError('A clip review needs --shot <id>.');
  // A series canon (projects/<slug>/series.yaml) has no storyboard; its verdicts go to review/.
  const isSeries = existsSync(join(projectDir, 'series.yaml'));
  if (isSeries && (options.shot || options.blockout)) throw new ValidationError('A series canon has no shots; pass --ref.');
  const project = isSeries ? undefined : await loadProject(projectDir);
  const root = process.cwd();
  const clip = options.clip ? resolve(options.clip) : undefined;
  if (clip && !existsSync(clip)) throw new ValidationError(`Missing clip: ${clip}`);
  const shotId = options.blockout ?? options.shot;
  const shotIds = (project?.storyboard?.shots ?? []).map((shot) => shot.id);
  if (shotId && project?.storyboard && !shotIds.includes(shotId)) {
    throw new ValidationError(`Shot ${shotId} is not in storyboard.yaml.`);
  }
  const storyboardShot = shotId ? project?.storyboard?.shots.find((shot) => shot.id === shotId) : undefined;
  const blockoutShot = storyboardShot?.blockout === true;
  if (options.blockout && !blockoutShot) {
    throw new ValidationError(`${options.blockout}: the shot plans no blockout (blockout: true in the storyboard)`);
  }
  const framesDir = join(project?.paths.assets ?? projectDir, 'review', 'frames');
  const preview =
    project && shotId && (options.blockout || (clip && blockoutShot))
      ? blockoutPreviewPath(project.paths.root, shotId)
      : undefined;
  if (options.blockout && preview && !existsSync(preview)) throw new ValidationError(`Missing blockout preview: ${preview}`);
  const images = options.blockout
    ? await (options.frames ?? clipFrames)(preview!, framesDir)
    : clip
      ? await (options.frames ?? clipFrames)(clip, framesDir)
      : (options.images ?? []).map((image) => resolve(image));
  for (const image of images) if (!existsSync(image)) throw new ValidationError(`Missing image: ${image}`);
  let previewFrames: string[] | undefined;
  if (clip && blockoutShot) {
    if (!preview || !existsSync(preview)) {
      throw new ValidationError(`Shot ${options.shot}: the blockout preview is missing (blockout <project> ${options.shot})`);
    }
    previewFrames = await (options.frames ?? clipFrames)(preview, framesDir);
    for (const frame of previewFrames) if (!existsSync(frame)) throw new ValidationError(`Missing image: ${frame}`);
  }

  const keyframesDir = join(project?.paths.assets ?? projectDir, 'keyframes');
  // A guide frame is told by its file name: the queue files and numbers them (ST-235).
  const guideNumber = !clip && !options.blockout && options.shot ? guideFrameOf(options.shot, images[0]!) : undefined;
  const guideFrame = guideNumber === undefined ? undefined : { number: guideNumber, keyframe: join(keyframesDir, `${options.shot}.png`) };
  if (guideFrame && !existsSync(guideFrame.keyframe)) throw new ValidationError(`Missing image: ${guideFrame.keyframe}`);
  const endKeyframe =
    !clip && !options.blockout && options.shot && isEndKeyframeOf(options.shot, images[0]!)
      ? { keyframe: join(keyframesDir, `${options.shot}.png`) }
      : undefined;
  if (endKeyframe && !existsSync(endKeyframe.keyframe)) throw new ValidationError(`Missing image: ${endKeyframe.keyframe}`);
  // A clip of a shot with an end keyframe lands on it: its last frame (the third the review reads) is set beside it.
  const endImage = clip && project && storyboardShot?.prompts?.endKeyframe !== undefined ? join(project.paths.root, endKeyframeImage(storyboardShot.id)) : undefined;
  if (endImage && !existsSync(endImage)) throw new ValidationError(`Missing image: ${endImage}`);
  const endCheck = endImage ? { frame: images.at(-1)!, image: endImage } : undefined;
  // A clip with guide frames is also seen at each guide frame's second (the queue hands the clip the same seconds).
  const guideChecks: { atSeconds: number; frame: string; image: string }[] = [];
  if (clip && project && storyboardShot?.guideFrames) {
    const { resolved } = await validateProject(project.paths.root, { write: false });
    const planned = resolved.shots.find((shot) => shot.id === options.shot)?.guideFrames ?? [];
    for (const [index, frame] of planned.entries()) {
      const image = join(project.paths.root, guideFrameImage(storyboardShot.id, index + 1));
      if (!existsSync(image)) throw new ValidationError(`Missing image: ${image}`);
      const atSeconds = guideFrameSecond(storyboardShot, frame);
      const output = join(framesDir, `${basename(clip, extname(clip))}-guide-${index + 1}.png`);
      guideChecks.push({ atSeconds, frame: await (options.frameAt ?? clipFrameAt)(clip, atSeconds, output), image });
    }
  }
  const neighbours = options.shot && !options.blockout && !(clip && blockoutShot) ? neighbourKeyframes(shotIds, options.shot, keyframesDir) : [];
  const rel = (path: string) => relative(root, path) || path;
  // Only the clip is reference-to-video: the shot's keyframe is still reviewed against its prompt and plate.
  const cameraShot = clip && options.shot ? storyboardShot?.cameraShot : undefined;
  const cameraReference = cameraShot !== undefined && storyboardShot?.cameraRoute === 'reference';
  // A clip is also measured against the keyframe it starts from: a model that lets go of the start frame shows here.
  // A camera-shot clip on the reference route and a clip with a control video are reference-to-video without a
  // keyframe or plate (ADR 0072, 0073), so they have no start frame to measure.
  // A Ripple attempt is judged against its edited frame instead: the change may touch the first frame too.
  // The record names its files relative to the project.
  const ripple = clip && project ? rippleRecordOf(join(project.paths.assets, 'review', 'ripples.jsonl'), relative(project.paths.root, clip), clip) : undefined;
  const edited = ripple ? join(project!.paths.root, ripple.edited) : undefined;
  if (edited && !existsSync(edited)) throw new ValidationError(`Missing edited frame of the Ripple: ${edited}`);
  let startFrame: string | undefined;
  let startFramePsnr: number | undefined;
  if (clip && options.shot && !cameraReference && !blockoutShot) {
    // A Ripple attempt keeps only a chained shot's start frame, its predecessor's last frame: what must follow on.
    const chainStart = join(keyframesDir, 'chain', `${options.shot}-start.png`);
    const candidates = options.startFrame
      ? [resolve(options.startFrame)]
      : ripple
        ? [chainStart]
        : [chainStart, join(keyframesDir, `${options.shot}.png`)];
    startFrame = candidates.find((path) => existsSync(path));
    if (options.startFrame && !startFrame) throw new ValidationError(`Missing start frame: ${candidates[0]}`);
    if (startFrame && !options.frames && !ripple) {
      const psnr = imagePsnr(images[0]!, startFrame);
      startFramePsnr = Number.isFinite(psnr) ? Number(psnr.toFixed(1)) : 99;
    }
  }
  const chainedFrom = storyboardShot?.chaining?.enabled ? storyboardShot.chaining.from : undefined;
  const continues =
    startFrame !== undefined && startFrame === join(keyframesDir, 'chain', `${options.shot}-start.png`) ? chainedFrom : undefined;
  if (ripple && continues === undefined) startFrame = undefined;
  const prompt = buildReviewPrompt({
    projectDir: rel(resolve(projectDir)),
    images: images.map(rel),
    shot: shotId,
    ...(options.blockout !== undefined ? { blockout: { preview: rel(preview!) } } : {}),
    ...(previewFrames !== undefined ? { controlPreview: { preview: rel(preview!), frames: previewFrames.map(rel) } } : {}),
    ...(cameraShot !== undefined ? { cameraShot, ...(cameraReference ? { cameraReference } : {}) } : {}),
    ...(guideFrame ? { guideFrame: { number: guideFrame.number, keyframe: rel(guideFrame.keyframe) } } : {}),
    ...(endKeyframe ? { endKeyframe: { keyframe: rel(endKeyframe.keyframe) } } : {}),
    ...(endCheck ? { endCheck: { frame: rel(endCheck.frame), image: rel(endCheck.image) } } : {}),
    ...(guideChecks.length > 0
      ? { guideChecks: guideChecks.map((check) => ({ atSeconds: check.atSeconds, frame: rel(check.frame), image: rel(check.image) })) }
      : {}),
    ...(continues !== undefined ? { continues } : {}),
    ref: options.ref,
    neighbours: neighbours.filter((path) => !images.includes(path)).map(rel),
    focus: options.focus,
    attempt: options.attempt,
    ...(clip ? { clip: { path: rel(clip), ...(startFrame ? { startFrame: rel(startFrame) } : {}), ...(startFramePsnr !== undefined ? { psnr: startFramePsnr } : {}) } } : {}),
    ...(ripple && edited ? { ripple: { change: ripple.change, edited: rel(edited), second: ripple.second } } : {}),
  });

  // Media linked to CORESLOPPER_MEDIA_DIR lives outside the workspace; let the reviewer read it.
  const extraFiles = [
    ...images,
    ...(startFrame ? [startFrame] : []),
    ...(edited ? [edited] : []),
    ...(previewFrames ?? []),
    ...(guideFrame ? [guideFrame.keyframe] : []),
    ...(endKeyframe ? [endKeyframe.keyframe] : []),
    ...(endImage ? [endImage] : []),
    ...guideChecks.flatMap((check) => [check.frame, check.image]),
  ];
  const run = options.runner ?? claudeRunner(root, outsideDirs(root, extraFiles), { agent: 'art-director', label: 'Art-director review', schema: VERDICT_JSON_SCHEMA });
  const parsed = await judge(run, prompt);
  const verdict: ImageVerdict = {
    image: rel(images[0] ?? ''),
    subject: options.blockout ? `blockout:${options.blockout}` : options.shot ?? options.ref ?? '',
    attempt: options.attempt ?? 1,
    ...notesOnlyPass(parsed),
    reviewedAt: new Date().toISOString(),
    ...(clip ? { clip: rel(clip) } : {}),
    ...(startFramePsnr !== undefined ? { startFramePsnr } : {}),
  };
  const log = project ? join(project.paths.assets, 'review', 'verdicts.jsonl') : join(projectDir, 'review', 'verdicts.jsonl');
  await ensureDir(dirname(log));
  await appendFile(log, `${JSON.stringify(verdict)}\n`);
  return verdict;
}
