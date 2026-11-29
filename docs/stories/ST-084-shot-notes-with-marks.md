---
id: ST-084
title: Add a shot note with numbered marks and changes in the shot modal
type: domain
context: BC-Review
aggregate: AGG-ProjectReview
command: CMD-AddReviewNote
ui: true
priority: should
size: null
risk: null
events: [EVT-ReviewNoteAdded]
depends_on: [ST-083]
labels: [feature:shot-workbench]
feature: shot-workbench
status: in-progress
---

## Story
As a user, I want to circle problems on a shot's keyframe, comment on each, and change its prompt or model, so that
the agent knows exactly what to fix in that shot.

## Context
Feature `shot-workbench`, decided by the user on 2026-11-29 (changes go through the round, never straight into the
storyboard; CMD-AddReviewNote rule of the same date).

- **Where.** The shot modal (ST-083) gets a notes panel. Shot notes live in `review/notes/contact-sheet.json`
  (`ReviewNotesSchema` with `video` absent and notes carrying `shot`), under the review lock as today.
- **Marks.** A drawing tool on the keyframe or still: drag draws a circle; circles are numbered 1, 2, 3 in the order
  drawn and each gets its own comment field. A mark is stored as `{ n, x, y, r, text }`, `x`, `y`, `r` as fractions of
  the image's width (r) and width/height (x, y). Deleting a mark renumbers the rest.
- **Changes.** In the modal the prompts become editable and the model choice rows get the "Provider → Model"
  dropdowns of ST-079. Editing does not save anything to the storyboard; "Add to notes" stores the edit as the note's
  `change` (`prompts.keyframe`, `prompts.video`, `model_choice.<purpose>`). The modal shows it as a draft diff.
- **Input.** Text and every mark comment are trimmed, 1–4000 characters (as review notes); a note needs text, a mark
  or a change. At most 9 marks per note. The shot must be in the resolved storyboard. A model must be in the catalog
  of ST-079.
- Changing and deleting a draft shot note work as for render notes (CMD-ChangeReviewNote, CMD-DeleteReviewNote);
  a sent note never changes.
- The card in the grid shows the number of draft notes on the shot.

## Acceptance Criteria
Scenario: Marks are numbered in the order they are drawn
  Given the shot modal of "shot-004"
  When the user draws two circles, comments "hand has six fingers" and "logo is cut off", and adds the note
  Then review/notes/contact-sheet.json holds a draft note on "shot-004" with mark 1 "hand has six fingers" and mark 2 "logo is cut off"
  And storyboard.yaml is unchanged

Scenario: A prompt edit becomes a change of the note
  Given the shot modal of "shot-004" with prompts.video "slow push in"
  When the user edits the video prompt to "fast whip pan to the left" and adds it to the notes
  Then the draft note on "shot-004" has change prompts.video "fast whip pan to the left"
  And storyboard.yaml still says "slow push in"

Scenario: A model outside the catalog is rejected
  Given the shot modal of "shot-004"
  When a note arrives with change model_choice.clip provider "fal" and model "unknown/model"
  Then the note is rejected with "fal has no clip model \"unknown/model\""
  And no note is stored
  And the edited prompt, model and marks are still in the modal

Scenario: An empty note is rejected
  Given the shot modal of "shot-004"
  When the user adds a note without text, marks or a change
  Then the note is rejected with "Write a note, draw a mark, or change the prompt or model."
  And the drawn marks are still in the modal

## Out of Scope
- Sending the notes (ST-085)
- Marks on a clip frame instead of the keyframe

## Open Questions
- none
