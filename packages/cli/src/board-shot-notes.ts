import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  MAX_SHOT_MARKS,
  MODEL_PURPOSES,
  ShotNotesSchema,
  ValidationError,
  draftNotes,
  modelCatalog,
  modelPickProblem,
  readJsonFile,
  writeTextAtomic,
  type ModelPurpose,
  type ShotMark,
  type ShotNote,
  type ShotNoteChange,
  type ShotNotes,
} from '@coreslopper/core';
import { SHOT_NOTES_STEM, lockPath, notesDir } from './board-review.js';
import { sheetSource } from './board-contact-sheet.js';
import { withFileLock } from './file-lock.js';

// Shot notes (ST-084, CMD-AddReviewNote on a shot): the user's notes on a shot of the resolved storyboard, written
// from the contact sheet's shot modal into review/notes/contact-sheet.json under the review lock – text, numbered
// marks on the keyframe or still, and a change of the prompts or the model choice. The storyboard is never touched;
// the agent applies a change when the notes are sent as a round (ST-085). A sent note never changes.

const MAX_TEXT = 4000;
const EMPTY = 'Write a note, draw a mark, or change the prompt or model.';

export const shotNotesPath = (projectDir: string) => join(notesDir(projectDir), `${SHOT_NOTES_STEM}.json`);

export async function loadShotNotes(projectDir: string): Promise<ShotNotes> {
  const path = shotNotesPath(projectDir);
  return existsSync(path) ? readJsonFile(path, ShotNotesSchema) : { notes: [] };
}

/** The draft notes per shot, for the contact sheet's cards; none while the file is missing or broken. */
export async function shotDraftCounts(projectDir: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  try {
    for (const note of draftNotes((await loadShotNotes(projectDir)).notes)) counts[note.shot] = (counts[note.shot] ?? 0) + 1;
  } catch {
    // a broken notes file shows in the shot modal
  }
  return counts;
}

/** A shot's notes, drafts and sent ones, in the order they were added. */
export const notesOfShot = (file: ShotNotes, shot: string): ShotNote[] => file.notes.filter((note) => note.shot === shot);

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Text trimmed, 1–4000 characters; blank is none. */
function checkText(value: unknown, what: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new ValidationError(`${what} must be text`);
  const text = value.trim();
  if (text.length > MAX_TEXT) throw new ValidationError(`${what} takes at most ${MAX_TEXT} characters`);
  return text || undefined;
}

function fraction(value: unknown, name: string, n: number, positive = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1 || (positive && value === 0)) {
    throw new ValidationError(`Mark ${n}: ${name} must be a fraction of the image${positive ? ' above 0' : ''}`);
  }
  return value;
}

/** Marks in the order drawn, numbered 1, 2, 3 by that order; each needs its comment. */
function checkMarks(value: unknown): ShotMark[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ValidationError('marks must be a list');
  if (value.length > MAX_SHOT_MARKS) throw new ValidationError(`A note takes at most ${MAX_SHOT_MARKS} marks.`);
  return value.map((mark: unknown, index) => {
    const n = index + 1;
    if (!isObject(mark)) throw new ValidationError(`Mark ${n} must be a circle with a comment`);
    const text = checkText(mark.text, `Mark ${n}'s comment`);
    if (!text) throw new ValidationError(`Mark ${n} needs a comment.`);
    return { n, x: fraction(mark.x, 'x', n), y: fraction(mark.y, 'y', n), r: fraction(mark.r, 'r', n, true), text };
  });
}

/** The change a note asks for: prompts as written, models the catalog offers. Undefined when nothing changes. */
function checkChange(value: unknown, catalog: ReturnType<typeof modelCatalog>): ShotNoteChange | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isObject(value)) throw new ValidationError('change must be an object');
  const unknownKey = Object.keys(value).find((key) => key !== 'prompts' && key !== 'model_choice');
  if (unknownKey) throw new ValidationError(`a note cannot change ${unknownKey}`);
  const change: ShotNoteChange = {};
  if (value.prompts !== undefined && value.prompts !== null) {
    if (!isObject(value.prompts)) throw new ValidationError('change.prompts must be an object');
    const prompts: NonNullable<ShotNoteChange['prompts']> = {};
    for (const [kind, prompt] of Object.entries(value.prompts)) {
      if (kind !== 'keyframe' && kind !== 'video') throw new ValidationError(`a shot has no ${kind} prompt`);
      if (typeof prompt !== 'string' || !prompt.trim()) throw new ValidationError(`prompts.${kind} needs text`);
      prompts[kind] = prompt;
    }
    if (Object.keys(prompts).length) change.prompts = prompts;
  }
  if (value.model_choice !== undefined && value.model_choice !== null) {
    if (!isObject(value.model_choice)) throw new ValidationError('change.model_choice must be an object');
    const choice: Record<string, { provider: string; model: string }> = {};
    for (const [purpose, pick] of Object.entries(value.model_choice)) {
      if (!(MODEL_PURPOSES as readonly string[]).includes(purpose)) throw new ValidationError(`model_choice.${purpose}: no such purpose; one of ${MODEL_PURPOSES.join(', ')}`);
      if (!isObject(pick) || typeof pick.provider !== 'string' || typeof pick.model !== 'string') {
        throw new ValidationError(`model_choice.${purpose} needs a provider and a model`);
      }
      const problem = modelPickProblem(purpose as ModelPurpose, { provider: pick.provider, model: pick.model }, catalog);
      if (problem) throw new ValidationError(problem);
      choice[purpose] = { provider: pick.provider, model: pick.model };
    }
    if (Object.keys(choice).length) change.model_choice = choice as ShotNoteChange['model_choice'];
  }
  return Object.keys(change).length ? change : undefined;
}

export interface ShotNoteEdit {
  action: 'add' | 'update' | 'delete';
  id?: unknown;
  text?: unknown;
  marks?: unknown;
  change?: unknown;
}

/** A shot of the resolved storyboard, and the catalog its models are checked against. */
async function knownShot(projectDir: string, shot: string): Promise<ReturnType<typeof modelCatalog>> {
  const source = await sheetSource(projectDir);
  if (source.status === 'none') throw new ValidationError('the project has no storyboard yet');
  if (source.status === 'invalid') throw new ValidationError(`the storyboard cannot be checked: ${source.error}`);
  if (!source.shots.some((candidate) => candidate.id === shot)) throw new ValidationError(`${shot} is not in the storyboard`);
  return modelCatalog(source.models);
}

/** What a note carries, checked: text, marks, change – at least one of them. */
function noteContent(edit: ShotNoteEdit, catalog: ReturnType<typeof modelCatalog>): Pick<ShotNote, 'text' | 'marks' | 'change'> {
  const text = checkText(edit.text, 'A note');
  const marks = checkMarks(edit.marks);
  const change = checkChange(edit.change, catalog);
  if (!text && !marks.length && !change) throw new ValidationError(EMPTY);
  return { ...(text ? { text } : {}), ...(marks.length ? { marks } : {}), ...(change ? { change } : {}) };
}

/**
 * Add, change, or delete a draft note on a shot (CMD-AddReviewNote, CMD-ChangeReviewNote, CMD-DeleteReviewNote).
 * Returns the shot's notes. A sent note belongs to its round and stays as it is.
 */
export async function editShotNote(projectDir: string, shot: string, edit: ShotNoteEdit, now = new Date()): Promise<ShotNote[]> {
  const catalog = edit.action === 'delete' ? undefined : await knownShot(projectDir, shot);
  const content = catalog ? noteContent(edit, catalog) : undefined;
  return withFileLock(lockPath(projectDir), async () => {
    const file = await loadShotNotes(projectDir);
    if (edit.action === 'add') {
      file.notes.push({ id: `n${randomBytes(4).toString('hex')}`, shot, ...content, created: now.toISOString() });
    } else {
      const index = file.notes.findIndex((note) => note.id === edit.id && note.shot === shot);
      if (index < 0) throw new ValidationError('unknown note');
      const note = file.notes[index]!;
      if (note.round !== undefined) throw new ValidationError(`this note was sent in round ${note.round} and cannot change`);
      if (edit.action === 'delete') file.notes.splice(index, 1);
      else {
        const { text: _text, marks: _marks, change: _change, ...rest } = note;
        file.notes[index] = { ...rest, ...content };
      }
    }
    await writeTextAtomic(shotNotesPath(projectDir), `${JSON.stringify(ShotNotesSchema.parse(file), null, 2)}\n`);
    return notesOfShot(file, shot);
  });
}

/**
 * POST /api/production/projects/<slug>/contact-sheet/<shot>/notes: `{ action, id?, text?, marks?, change? }`. A body
 * that is not a JSON object is refused with a 400 here, as every refusal of the note is.
 */
export async function shotNotesRoute(projectDir: string, shot: string, read: () => Promise<unknown>, now = new Date()): Promise<ShotNote[]> {
  let payload: unknown;
  try {
    payload = await read();
  } catch (error) {
    if (error instanceof SyntaxError) throw new ValidationError('the request body is not JSON');
    throw error;
  }
  if (!isObject(payload)) throw new ValidationError('the request body must be a JSON object');
  const action = payload.action;
  if (action !== 'add' && action !== 'update' && action !== 'delete') throw new ValidationError('action must be add, update, or delete');
  return editShotNote(projectDir, shot, { action, id: payload.id, text: payload.text, marks: payload.marks, change: payload.change }, now);
}
