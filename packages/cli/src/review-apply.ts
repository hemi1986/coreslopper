import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { isAlias, isMap, isScalar, isSeq, parse as parseYaml, parseDocument, type Document, type YAMLMap } from 'yaml';
import {
  MODEL_GROUP_OPERATIONS,
  ReviewRoundSchema,
  StoryboardSchema,
  ValidationError,
  asErrorMessage,
  formatZodError,
  readJsonFile,
  repliesFileName,
  roundFileName,
  writeTextAtomic,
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

/** The model choice keys that decide a keyframe: the image group and its operations (ADR 0062). */
const IMAGE_KEYS = new Set<string>(['image', ...MODEL_GROUP_OPERATIONS.image]);

/** One field of a shot that a note's change wrote. */
export interface AppliedChange {
  note: string;
  shot: string;
  /** `prompts.keyframe`, `prompts.video`, `model_choice.<group or operation>` (ADR 0062). */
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
  /** Notes whose image or annotated copy is not a path inside the project; nothing was written for them. */
  refused: Array<{ note: string; shot: string; reason: string }>;
  /** Renders in renders/ when a shot changed: they show the old shot until they are rendered again. */
  renders: string[];
}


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

/** A project-relative path that stays inside the project: not absolute, no `..`. */
function insideProject(projectDir: string, path: string): boolean {
  if (isAbsolute(path) || path.split(/[\\/]/).includes('..')) return false;
  const inside = relative(resolve(projectDir), resolve(projectDir, path));
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside);
}

/** Every step of `path` below the shot is a plain map or missing; a null, scalar, alias or merge key is refused. */
function assertWritable(node: YAMLMap, shot: string, path: string[]): void {
  let current: YAMLMap = node;
  for (const [index, key] of path.slice(0, -1).entries()) {
    const field = path.slice(0, index + 1).join('.');
    if (current.items.some((pair) => isScalar(pair.key) && pair.key.value === '<<')) {
      throw new ValidationError(`${shot} takes fields through a YAML merge key; write ${path.join('.')} by hand.`);
    }
    if (!current.has(key)) return;
    const next = current.get(key, true);
    if (!isMap(next)) throw new ValidationError(`${shot}: ${field} in storyboard.yaml is not a map (null, a value or an alias), so ${path.join('.')} cannot be written.`);
    current = next;
  }
  if (current.items.some((pair) => isScalar(pair.key) && pair.key.value === '<<')) {
    throw new ValidationError(`${shot} takes fields through a YAML merge key; write ${path.join('.')} by hand.`);
  }
}

/** The shot's map in the storyboard document, or undefined; a shot written as an alias is refused. */
function shotNode(document: Document, shots: unknown, id: string): YAMLMap | undefined {
  if (!isSeq(shots)) return undefined;
  for (const item of shots.items) {
    if (isMap(item) && item.get('id') === id) return item;
    if (isAlias(item)) {
      const target = item.resolve(document);
      if (isMap(target) && target.get('id') === id) throw new ValidationError(`${id} is written as a YAML alias in storyboard.yaml; write its change by hand.`);
    }
  }
  return undefined;
}

/** The fields a change writes, in order; each value verbatim. */
function changeFields(note: ShotNote): Array<{ path: string[]; value: unknown }> {
  const fields: Array<{ path: string[]; value: unknown }> = [];
  const prompts = note.change?.prompts;
  if (prompts?.keyframe !== undefined) fields.push({ path: ['prompts', 'keyframe'], value: prompts.keyframe });
  if (prompts?.video !== undefined) fields.push({ path: ['prompts', 'video'], value: prompts.video });
  for (const [key, pick] of Object.entries(note.change?.model_choice ?? {}) as [string, { provider: string; model: string; preset?: string } | undefined][]) {
    if (pick) fields.push({ path: ['model_choice', key], value: { provider: pick.provider, model: pick.model, ...(pick.preset ? { preset: pick.preset } : {}) } });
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

  const plan: ShotRoundPlan = { round, changes: [], repairs: [], stills: [], regenerate: [], missing: [], refused: [], renders: [] };
  const touched = new Map<string, { keyframe: boolean; clip: boolean }>();
  const touch = (shot: string, keyframe: boolean) => {
    const entry = touched.get(shot) ?? { keyframe: false, clip: false };
    touched.set(shot, { keyframe: entry.keyframe || keyframe, clip: true });
  };

  for (const note of sent.notes) {
    const outside = [note.image?.path, note.annotated].find((path) => path !== undefined && !insideProject(projectDir, path));
    if (outside !== undefined) {
      plan.refused.push({ note: note.id, shot: note.shot, reason: `${JSON.stringify(outside)} is not a path inside the project` });
      continue;
    }
    const node = shotNode(document, shots, note.shot);
    if (!node) {
      plan.missing.push({ note: note.id, shot: note.shot });
      continue;
    }
    for (const { path, value } of changeFields(note)) {
      assertWritable(node, note.shot, path);
      node.setIn(path, document.createNode(value));
      plan.changes.push({ note: note.id, shot: note.shot, field: path.join('.') });
      // A new keyframe prompt or image model makes the keyframe again; everything makes the clip again.
      touch(note.shot, path[1] === 'keyframe' || (path[0] === 'model_choice' && IMAGE_KEYS.has(path[1]!)));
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
    // The project must pass before the round's changes, so a failure after them is theirs.
    try {
      await validateProject(projectDir, { write: false });
    } catch (error) {
      throw new ValidationError(`the project does not validate before round ${round}'s changes, so nothing was written; fix that first: ${asErrorMessage(error)}`);
    }
    const changed = document.toString();
    const storyboard = StoryboardSchema.safeParse(parseYaml(changed));
    try {
      if (!storyboard.success) throw new ValidationError('storyboard.yaml does not match its schema', formatZodError(storyboard.error));
      await validateProject(projectDir, { write: false, storyboard: storyboard.data });
    } catch (error) {
      throw new ValidationError(`round ${round}'s changes leave storyboard.yaml invalid, so nothing was written: ${asErrorMessage(error)}`);
    }
    await writeTextAtomic(storyboardPath, changed);
  }
  if (plan.regenerate.length) {
    const rendersDir = join(projectDir, 'renders');
    if (existsSync(rendersDir)) {
      plan.renders = (await readdir(rendersDir)).filter((name) => name.endsWith('.mp4')).sort();
    }
  }
  return plan;
}
