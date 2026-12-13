---
id: ST-175
title: An answer nobody waited for reaches the session on the project
type: domain
context: BC-Dialogue
aggregate: AGG-BoardQuestion
command: CMD-AnnounceBoardAnswer
ui: false
priority: should
size: null
risk: null
events: [EVT-BoardAnswerDelivered]
depends_on: [ST-161, ST-163, ST-164, ST-169, ST-173]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: ready-for-human-review
---
## Story
As a user who answered a question late, I want the agent that still works on the project to learn my answer by
itself, so that I do not have to type "I answered" or the answer again.

## Context
`POL-AnnounceUnawaitedAnswer`, by recommendation, not reviewed by the user (delegated, 2026-12-13); it follows the
user's decisions that a question outlives its wait (Q15) and that nothing starts a session but their click (Q6).

- **When.** A board question is answered or dismissed and is not delivered yet – its ask call returned `open` or
  `left-open`, or was cut – and a session holds the project's live claim.
- **A hosted session** gets one message from the board, shown in the conversation as the board's, not the user's:
  `The user answered the board question "<key>" (<title>): <action> <context as JSON>` – or
  `The user dismissed the board question "<key>" (<title>).` It follows the rules of a message during a running
  turn (ST-169).
- **A terminal session** gets the same line from the session hook at its next tool use, like an open review round is
  announced.
- **Once.** The announcement marks the question delivered; a delivered question is never announced, and an ask call
  that is still waiting delivers it itself (ST-161).
- **No session.** Without a live claim nothing is announced and nothing is started; the next ask of the key returns
  the answer.

## Acceptance Criteria

Scenario: A hosted session is told an answer that came after it stopped waiting
  Given a live hosted session for "demo-song" with no running turn, and the open board question "s012-still" titled "Shot 12: which still?" whose ask call returned "left-open"
  When the user answers it with the action "use" and the context candidate "b"
  Then the session gets the message "The user answered the board question \"s012-still\" (Shot 12: which still?): use {\"candidate\":\"b\"}"
  And the board question is delivered

Scenario: A terminal session is told at its next tool use
  Given a terminal session that holds the live claim of "demo-song", and the board question "s012-still", answered with the action "use" and not delivered
  When the terminal session uses its next two tools
  Then the first tool use prints the line that the user answered the board question "s012-still" with "use"
  And the second prints nothing about it, and the board question is delivered

Scenario: An answer that an ask call is waiting for is not announced
  Given a live hosted session for "demo-song" whose agent is running ask for the open board question "s012-still"
  When the user answers it
  Then ask prints the status "answered" and the session gets no message from the board about it

Scenario: Without a session nothing is announced and nothing starts
  Given the project "demo-song" with no live session claim and the open board question "s012-still"
  When the user answers it
  Then no session was started and the board question is answered and not delivered

## Out of Scope
- Starting or resuming a session because a question was answered
- Announcing to a session of another project

## Open Questions
- none
