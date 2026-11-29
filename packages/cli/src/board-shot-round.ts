import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ShotNotesSchema,
  ShotRoundSchema,
  ValidationError,
  asErrorMessage,
  draftNotes,
  nextRoundNumber,
  roundFileName,
  writeTextAtomic,
  type ShotRound,
} from '@coreslopper/core';
import { loadRounds, lockPath, roundsDir } from './board-review.js';
import { sheetSource, shotCard } from './board-contact-sheet.js';
import { loadShotNotes, shotNotesPath } from './board-shot-notes-file.js';
import { cardError } from './contact-sheet-stills.js';
import { withFileLock } from './file-lock.js';
import { annotateImage } from './shot-marks-image.js';

// Sending the contact sheet's shot notes (ST-085, CMD-SendReviewRound without a render): every draft shot note goes
// into one review round, review/rounds/<NNN>.json with the project's next round number (shared with render rounds),
// `source: contact-sheet`. Each note keeps its shot, the shot's section, its text, marks and change, and the keyframe
// or still it was drawn on with its modified time; a note with marks gets a copy of that picture with the numbered
// circles drawn in, review/rounds/<NNN>/<shot>-<note id>.png. The sent notes get their round and never change.

export const NOTHING_TO_SEND = 'No draft notes to send.';

/** The folder of a round's annotated pictures, relative to the project. */
export const roundFilesDir = (round: number) => `review/rounds/${roundFileName(round).replace(/\.json$/, '')}`;

/** Send every draft shot note of the contact sheet as one review round. */
export async function sendShotRound(projectDir: string, now = new Date()): Promise<ShotRound> {
  const source = await sheetSource(projectDir);
  if (source.status === 'none') throw new ValidationError('the project has no storyboard yet');
  if (source.status === 'invalid') throw new ValidationError(`the storyboard cannot be checked: ${source.error}`);
  return withFileLock(lockPath(projectDir), async () => {
    const file = await loadShotNotes(projectDir);
    const drafts = draftNotes(file.notes);
    if (!drafts.length) throw new ValidationError(NOTHING_TO_SEND);
    const number = nextRoundNumber(await loadRounds(projectDir));
    const folder = roundFilesDir(number);
    // A folder left by a send that failed before its round file was written belongs to no round.
    await rm(join(projectDir, folder), { recursive: true, force: true });
    const notes: ShotRound['notes'] = [];
    try {
      for (const note of drafts) {
        const shot = source.shots.find((candidate) => candidate.id === note.shot);
        if (!shot) throw new ValidationError(`${note.shot} is no longer in the storyboard; its note cannot be sent.`);
        const card = await shotCard(projectDir, shot, source.config, source.models);
        const image = card.keyframe ?? card.still;
        const marks = note.marks ?? [];
        if (marks.length && !image) throw new ValidationError(`${note.shot} has no keyframe or still for the marks of its note.`);
        let annotated: string | undefined;
        if (marks.length && image) {
          annotated = `${folder}/${note.shot}-${note.id}.png`;
          try {
            await annotateImage(join(projectDir, image.path), marks, join(projectDir, annotated));
          } catch (error) {
            throw new ValidationError(`the marks on ${note.shot} cannot be drawn: ${cardError(asErrorMessage(error), projectDir)}`);
          }
        }
        notes.push({
          id: note.id,
          shot: note.shot,
          section: shot.section,
          ...(note.text ? { text: note.text } : {}),
          ...(marks.length ? { marks } : {}),
          ...(note.change ? { change: note.change } : {}),
          ...(image ? { image } : {}),
          ...(annotated ? { annotated } : {}),
        });
      }
    } catch (error) {
      await rm(join(projectDir, folder), { recursive: true, force: true });
      throw error;
    }
    const round = ShotRoundSchema.parse({ version: 1, round: number, source: 'contact-sheet', submitted_at: now.toISOString(), notes });
    await writeTextAtomic(join(roundsDir(projectDir), roundFileName(number)), `${JSON.stringify(round, null, 2)}\n`);
    for (const note of drafts) note.round = number;
    await writeTextAtomic(shotNotesPath(projectDir), `${JSON.stringify(ShotNotesSchema.parse(file), null, 2)}\n`);
    return round;
  });
}
