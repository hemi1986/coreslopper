import { existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { isMap, isSeq, parseDocument, type YAMLMap } from 'yaml';
import {
  ReviewRoundSchema,
  ValidationError,
  asErrorMessage,
  readJsonFile,
  repliesFileName,
  roundFileName,
  type ShotMark,
  type ShotRound,
} from '@coreslopper/core';
import { roundsDir } from './board-review.js';
import { imageSize } from './clip-options.js';
import { validateProject } from './validate.js';

// The mechanical half of a fix pass on a contact-sheet round (ST-086, CMD-AnswerReviewRound): each note's `change`
// goes into its shot in storyboard.yaml verbatim, and the round's marks become the regions to repair. The agent still
// regenerates, repairs and answers the round; this only writes what the user asked for word for word and says what
// follows from it.

type ShotNote = ShotRound['notes'][number];

/** One field of a shot that a note's change wrote. */
export interface AppliedChange {
  note: string;
  shot: string;
  /** `prompts.keyframe`, `prompts.video`, `model_choice.keyframe`, `model_choice.clip`, `model_choice.lipsync`. */
  field: string;
}

/** A mark to repair as a region of the shot's keyframe (`patch`). */
export interface RegionRepair {
  note: string;
  shot: string;
  mark: number;
  /** The mark's comment: what is wrong inside the circle. */
  text: string;
  /** The keyframe the marks were drawn on, relative to the project. */
  image: string;
  /** The copy with the numbered circles, relative to the project. */
  annotated: string;
  /** The circle's bounding box as fractions of the image, `x,y,w,h`, for `patch --box`. */
  box: string;
  /** The keyframe changed after the round was sent: the marks refer to an older picture. */
  stale: boolean;
}

/** Marks drawn on a rendered still of a motion, footage or mixed shot: fixed in the composition, not by a patch. */
export interface StillMarks {
  note: string;
  shot: string;
  image: string;
  annotated: string;
  marks: number[];
}

export interface ShotRoundPlan {
  round: number;
  changes: AppliedChange[];
  repairs: RegionRepair[];
  stills: StillMarks[];
  /** Per shot: what has to be generated again because a change or a repair touched it. */
  regenerate: Array<{ shot: string; keyframe: boolean; clip: boolean }>;
  /** Notes on a shot the storyboard no longer has; nothing was written for them. */
  missing: Array<{ note: string; shot: string }>;
  /** Renders in renders/ when a shot changed: they show the old shot until they are rendered again. */
  renders: string[];
}

const PURPOSES = ['keyframe', 'clip', 'lipsync'] as const;

/** The bounding box of a circle mark, as fractions of the image: `r` is a fraction of the width. */
export function markBox(mark: Pick<ShotMark, 'x' | 'y' | 'r'>, width: number, height: number): string {
  const ry = (mark.r * width) / height;
  const x0 = Math.max(0, mark.x - mark.r);
  const y0 = Math.max(0, mark.y - ry);
  const x1 = Math.min(1, mark.x + mark.r);
  const y1 = Math.min(1, mark.y + ry);
  const round = (value: number) => Number(value.toFixed(4));
  return [x0, y0, x1 - x0, y1 - y0].map(round).join(',');
}

/** The shot's map in the storyboard document, or undefined. */
function shotNode(shots: unknown, id: string): YAMLMap | undefined {
  if (!isSeq(shots)) return undefined;
  return shots.items.find((item): item is YAMLMap => isMap(item) && item.get('id') === id);
}

/** The fields a change writes, in order; each value verbatim. */
function changeFields(note: ShotNote): Array<{ path: string[]; value: unknown }> {
  const fields: Array<{ path: string[]; value: unknown }> = [];
  const prompts = note.change?.prompts;
  if (prompts?.keyframe !== undefined) fields.push({ path: ['prompts', 'keyframe'], value: prompts.keyframe });
  if (prompts?.video !== undefined) fields.push({ path: ['prompts', 'video'], value: prompts.video });
  for (const purpose of PURPOSES) {
    const pick = note.change?.model_choice?.[purpose];
    if (pick) fields.push({ path: ['model_choice', purpose], value: { provider: pick.provider, model: pick.model } });
  }
  return fields;
}

/**
 * Write the changes of contact-sheet round `round` into storyboard.yaml, verbatim, and plan the rest of the fix pass.
 * Refuses a render's round and a round that is answered. The storyboard is checked as the hook checks it; a change
 * that does not pass is not written.
 */
export async function applyShotRound(projectDir: string, round: number, cwd = process.cwd()): Promise<ShotRoundPlan> {
  const roundPath = join(roundsDir(projectDir), roundFileName(round));
  if (!existsSync(roundPath)) throw new ValidationError(`round ${round} does not exist (${relative(cwd, roundPath)}).`);
  if (existsSync(join(roundsDir(projectDir), repliesFileName(round)))) throw new ValidationError(`round ${round} is already answered.`);
  const parsed = await readJsonFile(roundPath, ReviewRoundSchema);
  if (parsed.source !== 'contact-sheet') throw new ValidationError(`round ${round} is a render's round; answer it as the "Review rounds" section of assembly-render describes.`);
  const sent: ShotRound = parsed;

  const storyboardPath = join(projectDir, 'storyboard.yaml');
  if (!existsSync(storyboardPath)) throw new ValidationError(`${relative(cwd, storyboardPath)} is missing.`);
  const original = await readFile(storyboardPath, 'utf8');
  const document = parseDocument(original);
  if (document.errors.length) throw new ValidationError(`storyboard.yaml cannot be read: ${document.errors[0]!.message}`);
  const shots = document.get('shots');

  const plan: ShotRoundPlan = { round, changes: [], repairs: [], stills: [], regenerate: [], missing: [], renders: [] };
  const touched = new Map<string, { keyframe: boolean; clip: boolean }>();
  const touch = (shot: string, keyframe: boolean) => {
    const entry = touched.get(shot) ?? { keyframe: false, clip: false };
    touched.set(shot, { keyframe: entry.keyframe || keyframe, clip: true });
  };

  for (const note of sent.notes) {
    const node = shotNode(shots, note.shot);
    if (!node) {
      plan.missing.push({ note: note.id, shot: note.shot });
      continue;
    }
    for (const { path, value } of changeFields(note)) {
      node.setIn(path, document.createNode(value));
      plan.changes.push({ note: note.id, shot: note.shot, field: path.join('.') });
      touch(note.shot, path[1] === 'keyframe');
    }
    const marks = note.marks ?? [];
    if (!marks.length || !note.image || !note.annotated) continue;
    if (note.image.path.startsWith('review/stills/')) {
      plan.stills.push({ note: note.id, shot: note.shot, image: note.image.path, annotated: note.annotated, marks: marks.map((mark) => mark.n) });
      continue;
    }
    const imagePath = join(projectDir, note.image.path);
    const size = existsSync(imagePath) ? imageSize(imagePath) : imageSize(join(projectDir, note.annotated));
    const modified = existsSync(imagePath) ? (await stat(imagePath)).mtime.toISOString() : undefined;
    for (const mark of marks) {
      plan.repairs.push({
        note: note.id,
        shot: note.shot,
        mark: mark.n,
        text: mark.text,
        image: note.image.path,
        annotated: note.annotated,
        box: markBox(mark, size.width, size.height),
        stale: modified !== note.image.modified,
      });
    }
    touch(note.shot, false);
  }

  plan.regenerate = [...touched].map(([shot, what]) => ({ shot, ...what }));
  if (plan.changes.length) {
    await writeFile(storyboardPath, document.toString());
    try {
      await validateProject(projectDir);
    } catch (error) {
      await writeFile(storyboardPath, original);
      throw new ValidationError(`round ${round}'s changes leave storyboard.yaml invalid, so nothing was written: ${asErrorMessage(error)}`);
    }
  }
  if (plan.regenerate.length) {
    const rendersDir = join(projectDir, 'renders');
    if (existsSync(rendersDir)) {
      plan.renders = (await readdir(rendersDir)).filter((name) => name.endsWith('.mp4')).sort();
    }
  }
  return plan;
}
