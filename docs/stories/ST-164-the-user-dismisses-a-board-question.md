---
id: ST-164
title: The user dismisses a board question
type: domain
context: BC-Dialogue
aggregate: AGG-BoardQuestion
command: CMD-DismissBoardQuestion
ui: true
priority: must
size: null
risk: null
events: [EVT-BoardQuestionDismissed, EVT-BoardAnswerRefused]
depends_on: [ST-162]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: in-progress
---
## Story
As a user, I want to dismiss a question I do not want to answer, so that it stops waiting for me and the agent knows
not to ask it again.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q15; the unreadable case and the texts by recommendation, not reviewed by the
user (delegated, 2026-12-13). `ui: true`; G15.

- **Entry.** "Dismiss" on a question card in the agent panel (ST-162). One click, no confirmation: a dismissed
  question costs the agent one new question, nothing is lost.
- **Dismissed.** The question's file gets the status `dismissed` and `dismissed_at` under the project's question
  lock. The card disappears from "Waiting for you", the Agent chip counts one less, and ask returns `dismissed`
  (ST-161).
- **Unreadable.** A question file the board cannot read cannot hold a status: Dismiss moves it to
  `review/questions/unreadable/<file name>`, so it no longer waits and the next ask of its key asks anew.
- **Refused**, with nothing written: an answered question ("This question was already answered."), a dismissed one
  ("This question was dismissed."), no such question ("No question \"<key>\" in this project.", 404), a question the
  agent asked again since the card was drawn – the card sends the `asked_at` it shows, a card that cannot be shown
  sends none – ("The question changed since it was shown. Refresh and answer again.", 409; review #2, decided by
  recommendation, not reviewed by the user – delegated, 2026-12-13).

## Acceptance Criteria

Scenario: The user dismisses an open question
  Given the open board question "s012-still" of "demo-song" and the chip "Agent: 1 waiting"
  When the user clicks "Dismiss" on its card
  Then the board question "s012-still" is dismissed
  And the agent panel reads "Nothing is waiting for you. An agent asks here when you need to look or listen." and the top bar shows no Agent chip

Scenario: An answered question cannot be dismissed
  Given the board question "s012-still" of "demo-song", answered with the action "use"
  When the user dismisses it
  Then the dismissal is refused with "This question was already answered."
  And the board question is answered with the action "use"

Scenario: A question file the board cannot read is moved aside
  Given the project "demo-song" whose file "review/questions/s013-still.json" is not valid JSON
  When the user clicks "Dismiss" on its card
  Then the file is at "review/questions/unreadable/s013-still.json"
  And the project has no open board question

## Out of Scope
- Bringing a dismissed question back: the agent asks under a new key
- Dismissing several questions at once

## Open Questions
- none
