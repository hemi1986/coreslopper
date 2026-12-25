---
id: ST-279
title: Remove the chat from the board
type: chore
ui: true
priority: must
size: null
risk: null
depends_on: []
touches: ["packages/cli/src/release-board.ts", "packages/cli/src/session-claims.ts", "packages/cli/src/board/**", "packages/core/src/agent-session.ts", "workspace/.claude/hooks/session-claim.mjs"]
labels: [feature:a2ui-board]
feature: a2ui-board
status: in-progress
---

## Context
The user, 2026-12-25: the agent integration did not turn out well, they use their own terminal for the agents, and the
chat is to be removed. ADR 0081 (proposed).

## Task
Remove the hosted agent sessions and their chat from the board. Keep what agents put on the board from a terminal.

## Acceptance Criteria
- [x] The board starts no Claude Code: the routes to start, message, stop, end and resume a session and to decide a
      permission request are gone, with `agent-host.ts`, the conversation store, `board.agent` and
      `CORESLOPPER_BOARD_CONTAINER`
- [x] The agent panel shows **Waiting for you** and, while a terminal session works on the project, that it does; the
      next action shows the command to copy and the same line
- [x] Board questions, agent reports, the Agent tab and the session hook work as before; the hook still tells a terminal
      session an answer nobody waited for
- [x] A `config/defaults.yaml` that still has `board.agent` loads
- [x] The scenarios of ST-168 to ST-175 that are no longer true are recorded as superseded by ST-279

## Out of Scope
- Deleting conversations an earlier board kept in a workspace's `.cache/agent-sessions/`

## Open Questions
- none
