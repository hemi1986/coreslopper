---
id: ST-161
title: ask waits for the answer and hands it to the agent
type: domain
context: BC-Dialogue
aggregate: AGG-BoardQuestion
command: CMD-AskBoardQuestion
ui: false
priority: must
size: null
risk: null
events: [EVT-BoardQuestionAsked, EVT-BoardQuestionRefused, EVT-BoardAnswerDelivered]
depends_on: [ST-160]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md, docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As an agent session, I want ask to wait for the user's answer and give it to me, so that I go on with what they
chose without them typing it over.

## Context
ADR 0069 (accepted); RM-BoardAnswer; user, 2026-12-13, Q15, Q20; HS-282 (delegated: the user asked for a 30-minute
wait, and one tool call of Claude Code ends after at most 10 minutes).

- **One call** waits at most `--wait` seconds (540 by default) and looks for the answer at least once a second. It
  then prints one line of JSON and ends with exit code 0 in every case below.
- **The four results.**
  - `answered`: with `action`, `context` and `data` of the answer.
  - `dismissed`: the user does not want to answer; the agent does not ask this key again.
  - `open`: no answer yet and less than 30 minutes since `asked_at`; `waited_seconds` is the time since `asked_at`.
    The agent runs the same command again.
  - `left-open`: no answer and 30 minutes or more since `asked_at`; returned at once, without waiting. The agent
    tells the user that the question waits on the board and ends its step.
- **Delivered.** When ask prints `answered` or `dismissed`, the question records `delivered_at` and that ask
  delivered it, once; a later ask of the key prints the same result and records nothing new.
- A wait that ends because the agent's tool call was cut leaves the question open and unchanged.
- **Claude Code's limits** (ST-167, S9). One Bash call runs at most 600 seconds, and only 120 unless the call sets
  its `timeout` or the environment sets `BASH_DEFAULT_TIMEOUT_MS`; a call past its timeout goes on in the
  background. The 540 seconds fit only with `timeout: 600000` on the call, which the `board-questions` skill tells
  the agent (ST-165), or in a hosted session, which sets `BASH_DEFAULT_TIMEOUT_MS=600000` (ST-168).

## Acceptance Criteria

Scenario: The answer arrives while ask waits
  Given the open board question "s012-still" of "demo-song" and an agent session running ask for it with --wait 60
  When the user answers it on the board with the action "use" and the context candidate "b" after 10 seconds
  Then ask prints the status "answered" with the action "use" and the context candidate "b" within 2 seconds of the answer
  And the board question is delivered

Scenario: A question without an answer stays open for the next call
  Given the board question "s012-still" of "demo-song", asked now
  When the agent session runs ask for it with --wait 5 and the user does not answer
  Then ask prints the status "open" after 5 seconds, with the question's address on the board
  And the board question is open and not delivered

Scenario: After 30 minutes the question is left open
  Given the open board question "s012-still" of "demo-song", asked 31 minutes ago
  When the agent session runs ask for it with the same title and surface and --wait 540
  Then ask prints the status "left-open" at once
  And the board question is still open and was asked 31 minutes ago

Scenario: A dismissed question tells the agent not to ask again
  Given the board question "s012-still" of "demo-song", dismissed by the user
  When the agent session runs ask for it
  Then ask prints the status "dismissed" at once
  And the board question is delivered

## Out of Scope
- Announcing an answer that arrives after `left-open` to the session (ST-175)
- A patience other than 30 minutes: it is one constant, not an option
- Waiting without a time limit in a hosted session: a hosted session calls ask the same way

## Open Questions
- none
