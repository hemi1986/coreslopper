import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ShotNotesSchema, ValidationError, asErrorMessage, draftNotes, readJsonFile, type ShotNote, type ShotNotes } from '@coreslopper/core';
import { SHOT_NOTES_STEM, loadRounds, notesDir, type RoundView } from './board-review.js';
import { cardError } from './contact-sheet-stills.js';

// The contact sheet's shot notes file (ST-084), review/notes/contact-sheet.json: reading it, for the cards, the shot
// modal and the writes in board-shot-notes.ts. A broken file is named relative to the project, never by its absolute path.

export const shotNotesPath = (projectDir: string) => join(notesDir(projectDir), `${SHOT_NOTES_STEM}.json`);

export async function loadShotNotes(projectDir: string): Promise<ShotNotes> {
  const path = shotNotesPath(projectDir);
  if (!existsSync(path)) return { notes: [] };
  try {
    return await readJsonFile(path, ShotNotesSchema);
  } catch (error) {
    throw new ValidationError(cardError(asErrorMessage(error), projectDir));
  }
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

/** The contact sheet's review rounds (ST-085) with their replies, oldest first; `error` when a round file cannot be read. */
export async function shotRounds(projectDir: string): Promise<{ rounds: RoundView[]; error?: string }> {
  try {
    return { rounds: (await loadRounds(projectDir)).filter((round) => 'source' in round && round.source === 'contact-sheet') };
  } catch (error) {
    return { rounds: [], error: cardError(asErrorMessage(error), projectDir) };
  }
}
