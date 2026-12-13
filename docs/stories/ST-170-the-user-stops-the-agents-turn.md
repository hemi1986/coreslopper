---
id: ST-170
title: The user stops the agent's turn
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-StopAgentTurn
ui: true
priority: should
size: null
risk: null
events: [EVT-AgentTurnStopped]
depends_on: [ST-169]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want to stop the agent in the middle of a turn, so that I can correct it before it spends more time and
money on the wrong thing.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q19; the rules by recommendation, not reviewed by the user (delegated,
2026-12-13); F9 and the spike's S7 in `docs/research/claude-agent-hosting.md`; ADR 0070. `ui: true`; G13.

- **Entry.** "Stop" beside the message input, shown only while a turn runs. One click, no confirmation.
- **Stopped.** The turn ends, the conversation reads "Stopped by you", and the session stays live: the user writes
  the next message. A paid generation that a tool already started is not undone. The board sends Claude Code's
  `interrupt` control request: a running command is killed, and the turn ends with `error_during_execution`.
- **What stopping does not touch.** An open board question stays open. A waiting permission request is gone with its
  turn and no longer counts as waiting. Messages still queued reach the agent after the stop.
- **Nothing running.** Stop is not shown; a stop sent anyway answers "Nothing is running." and changes nothing.

## Acceptance Criteria

Scenario: The user stops a running turn and the session stays
  Given a live hosted session for "demo-song" whose turn is running, and the open board question "s012-still"
  When the user clicks "Stop"
  Then the turn has ended, the conversation reads "Stopped by you" and the session is live with no running turn
  And the board question "s012-still" is still open

Scenario: A waiting permission request goes with its turn
  Given a live hosted session for "demo-song" whose turn waits on a permission request, and the chip "Agent: 1 session · 1 waiting"
  When the user clicks "Stop"
  Then the permission request is no longer waiting
  And the chip reads "Agent: 1 session"

Scenario: A stop with nothing running changes nothing
  Given a live hosted session for "demo-song" with no running turn
  When a stop is sent for the session
  Then the answer is "Nothing is running."
  And the session is live and its conversation is unchanged

## Out of Scope
- Undoing what the stopped turn already wrote or generated
- Stopping a terminal session from the board

## Open Questions
- none
