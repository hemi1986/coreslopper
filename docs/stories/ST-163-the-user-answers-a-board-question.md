---
id: ST-163
title: The user answers a board question
type: domain
context: BC-Dialogue
aggregate: AGG-BoardQuestion
command: CMD-AnswerBoardQuestion
ui: true
priority: must
size: null
risk: null
events: [EVT-BoardQuestionAnswered, EVT-BoardAnswerRefused]
depends_on: [ST-162]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: in-progress
---
## Story
As a user, I want to answer an agent's question with a click on the board, so that my choice goes to the agent
exactly as I made it.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q1, Q15, Q21; the refusal texts by recommendation, not reviewed by the user
(delegated, 2026-12-13). `ui: true`; G13, G15.

- **Entry and job.** A question card under "Waiting for you" in the project's agent panel (ST-162). The surface's
  Buttons are the answers; a click on one sends the answer.
- **Before acting.** The user sees the surface with what they chose and typed so far. A Button whose surface has an
  input with a failing `required` check is disabled and names the input.
- **The answer** is written into the question's file under the project's question lock: the action's name, its
  context with every binding resolved against the surface's data at the click, that data, and `answered_at`. It is
  never changed afterwards. The request passes the board's write guard like every write.
- **Afterwards.** The card reads "Answered <time>: <label of the Button>" and has no Button and no Dismiss; the
  question no longer counts in the Agent chip. An ask call waiting for it returns (ST-161).
- **Refused**, with nothing written and what the user typed kept in the card:
  - the question is answered: "This question was already answered."
  - the question is dismissed: "This question was dismissed."
  - a required input has no value: "<label of the input> is required."
  - the action is not one of the surface's: "This question has no action \"<name>\"."
  - no such question: "No question \"<key>\" in this project." (404)
  - the agent asked the question again since the card was drawn: "The question changed since it was shown. Refresh
    and answer again." (409; the page sends the `asked_at` it drew – decided in review, code review #1)
- The board's own texts exist in English and German.

## Acceptance Criteria

Scenario: The user chooses a still and adds a note
  Given the open board question "s012-still" of "demo-song" with a required candidate picker "Still" over "a", "b" and "c", a text field "Note" and the action "use" labelled "Use this still"
  When the user chooses "b", types the note "warmer light" and clicks "Use this still"
  Then the board question "s012-still" is answered with the action "use" and the context candidate "b" and note "warmer light"
  And its card reads "Answered" with the time and "Use this still", and offers no action

Scenario: A second answer is refused
  Given the board question "s012-still" of "demo-song", answered with the action "use" and the candidate "b"
  When the user answers it with the action "use" and the candidate "c"
  Then the answer is refused with "This question was already answered."
  And the board question still has the candidate "b"

Scenario: An answer without a required choice is refused
  Given the open board question "s012-still" of "demo-song" with the required candidate picker "Still"
  When the user answers it with the action "use" and no candidate
  Then the answer is refused with "Still is required."
  And the board question is open

Scenario: An action the surface does not offer is refused
  Given the open board question "s012-still" of "demo-song" whose only action is "use"
  When the user answers it with the action "delete"
  Then the answer is refused with "This question has no action \"delete\"."
  And the board question is open

## Out of Scope
- Changing an answer: the user tells the agent, and the agent asks under a new key
- Dismissing (ST-164); telling a session about an answer nobody waited for (ST-175)
- Local `functionCall` actions other than the `required` check

## Open Questions
- none
