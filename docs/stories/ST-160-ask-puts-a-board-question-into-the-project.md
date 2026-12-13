---
id: ST-160
title: ask puts a board question into the project
type: domain
context: BC-Dialogue
aggregate: AGG-BoardQuestion
command: CMD-AskBoardQuestion
ui: false
priority: must
size: null
risk: null
events: [EVT-BoardQuestionAsked, EVT-BoardQuestionRefused, EVT-BoardAnswerDelivered]
depends_on: [ST-159]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: ready-for-human-review
---
## Story
As an agent session, I want to put a question with the files to compare on the board, so that the user decides by
looking and listening instead of reading file names in a terminal.

## Context
ADR 0069 (proposed); FLOW-BoardQuestion; user, 2026-12-13, Q1, Q4, Q15, Q18, Q22. Decisions marked delegated in
`docs/domain/events.yaml` were made by recommendation and not reviewed by the user.

- **Command.** `npm run cli -- ask <project or series dir> --key <key> --title <title> --surface <file>
  [--wait <seconds>]`. This story stores the question; waiting and the answer are ST-161, so the scenarios here use
  `--wait 0`.
- **Input.** The key is lowercase letters, digits and hyphens, 1 to 64 characters, starting with a letter or digit,
  taken as typed: "--key takes lowercase letters, digits and hyphens, at most 64 characters." The title is trimmed
  and has 1 to 120 characters: "--title takes 1 to 120 characters." `--wait` is a whole number from 0 to 540:
  "--wait takes whole seconds from 0 to 540." A directory that is no project or series: "No project at <path>."
  A missing surface file: "Surface file not found: <path>." A file that is not JSON: "Surface is not JSON:
  <parser message>."
- **Surface.** Checked with `validateSurface` as a `question` (ST-159). A refusal writes nothing, prints one line per
  fault as `<JSON pointer>: <sentence>` on stderr, and ends with exit code 1.
- **Stored.** `review/questions/<key>.json` under the project's question lock: key, title, surface, `asked_at`,
  `asked_by` (`terminal`, or `board` when a hosted session asks), the session when ask can tell it, status `open`.
- **Asking again.** The same key with the same title and surface changes nothing. Another title or surface replaces
  them, and `asked_at` is now. The key of an answered or dismissed question changes nothing and returns that result
  (ST-161 covers the dismissed one).
- **Result.** One line of JSON on stdout with `status`, the question's address on the board, and `board`: `running`,
  or `not running – start it with npm run cli -- board`. ask stores the question without a running board.

## Acceptance Criteria

Scenario: An agent asks which of three stills to keep
  Given the project "demo-song" with the stills "assets/shots/s012/a.png", "b.png" and "c.png" and no board question
  When the agent session runs ask with the key "s012-still", the title "Shot 12: which still?", a surface with a candidate picker over the three stills and the action "use", and --wait 0
  Then "review/questions/s012-still.json" holds an open board question with that title and surface, asked by "terminal"
  And ask prints the status "open" and the question's address on the board, and ends with exit code 0

Scenario: A surface with two faults is refused and both are named
  Given the project "demo-song" with no board question
  When the agent session runs ask with the key "s012-still" and a surface whose third component is "Tabs" and whose image is "state.json"
  Then ask ends with exit code 1 and prints one line with the JSON pointer of the "Tabs" component and one with the pointer of the image
  And the project has no board question

Scenario: Asking an open question with another surface replaces it
  Given the open board question "s012-still" of "demo-song", asked 20 minutes ago with three candidates
  When the agent session runs ask with the key "s012-still", the same title, a surface with the two candidates "a.png" and "c.png", and --wait 0
  Then the board question "s012-still" is open with the two candidates and was asked now
  And the project has one board question

Scenario: Asking an answered question returns its answer and asks nothing
  Given the board question "s012-still" of "demo-song", answered with the action "use" and the context candidate "b"
  When the agent session runs ask with the key "s012-still" and a surface with other candidates
  Then ask prints the status "answered" with the action "use" and the context candidate "b"
  And the board question's surface and answer are unchanged

## Out of Scope
- Waiting for the answer, `left-open` and a dismissed question (ST-161)
- Showing the question on the board (ST-162) and the skills that ask (ST-165)
- A helper that builds a surface from a list of files: the agent writes the surface

## Open Questions
- none
