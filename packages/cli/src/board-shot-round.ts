import { rm } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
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
// circles drawn in, review/rounds/<NNN>/<shot>-<note id>.png. The sent notes get their round and never change. A draft
// whose shot left the storyboard is skipped and stays a draft; the answer names its shot.

export const NOTHING_TO_SEND = 'No draft notes to send.';

/** A note id the board writes (`n` + hex) and a shot id: plain names, safe in a file name. */
const PLAIN_ID = /^[a-z0-9][a-z0-9_-]*$/i;
const SHOT_ID = /^shot-[0-9]{3}$/;

/** The annotated copy's path for a note, relative to the project; refused unless it is a plain file in the round's folder. */
function annotatedPath(projectDir: string, folder: string, shot: string, id: string): string {
  if (!SHOT_ID.test(shot) || !PLAIN_ID.test(id)) throw new ValidationError(`the note ${JSON.stringify(id)} on ${JSON.stringify(shot)} has an id that cannot name a file; its note cannot be sent.`);
  const path = `${folder}/${shot}-${id}.png`;
  const inside = relative(resolve(projectDir, folder), resolve(projectDir, path));
  if (!inside || inside.startsWith('..') || inside.includes(sep)) throw new ValidationError(`the annotated copy of ${shot} would leave ${folder}; its note cannot be sent.`);
  return path;
}

/** The folder of a round's annotated pictures, relative to the project. */
export const roundFilesDir = (round: number) => `review/rounds/${roundFileName(round).replace(/\.json$/, '')}`;

/** The sent round, and the shots whose drafts were skipped because they left the storyboard, with the message naming them. */
export type SentShotRound = ShotRound & { skipped?: string[]; message?: string };

/** "Skipped notes on shot-007: the shot is no longer in the storyboard." */
export function skippedMessage(shots: string[]): string {
  return `Skipped notes on ${shots.join(', ')}: ${shots.length === 1 ? 'the shot is' : 'the shots are'} no longer in the storyboard.`;
}

/** Send every draft shot note of the contact sheet whose shot is in the storyboard as one review round. */
export async function sendShotRound(projectDir: string, now = new Date()): Promise<SentShotRound> {
  const source = await sheetSource(projectDir);
  if (source.status === 'none') throw new ValidationError('the project has no storyboard yet');
  if (source.status === 'invalid') throw new ValidationError(`the storyboard cannot be checked: ${source.error}`);
  return withFileLock(lockPath(projectDir), async () => {
    const file = await loadShotNotes(projectDir);
    const inStoryboard = new Set(source.shots.map((shot) => shot.id));
    const all = draftNotes(file.notes);
    const drafts = all.filter((note) => inStoryboard.has(note.shot));
    if (!drafts.length) throw new ValidationError(NOTHING_TO_SEND);
    const skipped = [...new Set(all.filter((note) => !inStoryboard.has(note.shot)).map((note) => note.shot))];
    const number = nextRoundNumber(await loadRounds(projectDir));
    const folder = roundFilesDir(number);
    // A folder left by a send that failed before its round file was written belongs to no round.
    await rm(join(projectDir, folder), { recursive: true, force: true });
    const notes: ShotRound['notes'] = [];
    try {
      for (const note of drafts) {
        const shot = source.shots.find((candidate) => candidate.id === note.shot)!;
        const card = await shotCard(projectDir, shot, source.config, source.models);
        const image = card.keyframe ?? card.still;
        const marks = note.marks ?? [];
        if (marks.length && !image) throw new ValidationError(`${note.shot} has no keyframe or still for the marks of its note.`);
        let annotated: string | undefined;
        if (marks.length && image) {
          annotated = annotatedPath(projectDir, folder, note.shot, note.id);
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
    return skipped.length ? { ...round, skipped, message: skippedMessage(skipped) } : round;
  });
}
