---
id: ST-085
title: Send the contact sheet's shot notes to the agent as one round
type: domain
context: BC-Review
aggregate: AGG-ProjectReview
command: CMD-SendReviewRound
ui: true
priority: should
size: null
risk: null
events: [EVT-ReviewRoundSent]
depends_on: [ST-084]
labels: [feature:shot-workbench]
feature: shot-workbench
status: in-progress
---

## Story
As a user, I want to send all my shot notes in one click, so that the agent fixes those shots in one fix pass, like a
review round.

## Context
Feature `shot-workbench`, decided by the user on 2026-11-29 (CMD-SendReviewRound and AGG-ProjectReview rules of the
same date).

- The contact sheet tab gets "Send to agent (n notes)", enabled with at least one draft shot note.
- The round is `review/rounds/<NNN>.json` with the next number of the project (shared with render rounds),
  `source: contact-sheet`, no `video`, and each note with its `shot`, `section`, `marks`, `change`, and the keyframe
  or still it was drawn on with its modified time.
- A note with marks gets `review/rounds/<NNN>/<shot>-<note id>.png`: a copy of the image with numbered circles drawn
  in, so the agent can look at it.
- The sent notes get `round` and never change; the open round shows in the contact sheet tab with its replies once
  answered, as in the review view. `status` lists it as a `Review:` line like every open round.
- `ReviewRoundSchema` accepts a round without `video` only with `source: contact-sheet`; `validate-file` checks it.

## Acceptance Criteria
Scenario: Every draft shot note goes into one round
  Given draft shot notes on "shot-004" and "shot-009" and render rounds 1 and 2
  When the user sends the contact sheet's notes
  Then review/rounds/003.json holds both notes with their shots and source "contact-sheet"
  And both notes in review/notes/contact-sheet.json carry round 3

Scenario: A note with marks gets an annotated copy of its keyframe
  Given a draft shot note on "shot-004" with two marks
  When the user sends the contact sheet's notes
  Then the round folder holds a copy of shot-004's keyframe with circles numbered 1 and 2

Scenario: Nothing to send
  Given no draft shot notes
  When the user sends the contact sheet's notes
  Then the send is rejected with "No draft notes to send."
  And no round is written
  And the send button is still disabled

## Out of Scope
- How the agent answers the round (ST-086)

## Open Questions
- none
