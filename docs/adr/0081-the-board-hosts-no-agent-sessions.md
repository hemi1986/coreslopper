---
status: proposed
date: 2026-12-25
---

# The board hosts no agent sessions; agents run in the user's terminal

Proposed – 2026-12-25. Once accepted it supersedes the hosted sessions of
[ADR 0069](0069-board-hosts-agent-sessions-and-surfaces.md) and all of
[ADR 0070](0070-board-drives-claude-code-over-stream-json.md). The rest of ADR 0069 stays: surfaces, board questions,
agent reports and the live channel.

## Context

The board could start the installed Claude Code, hold a conversation with it, decide its permission requests, and stop,
end and resume it. The user kept working in their own terminal and asked for the chat to be removed (2026-12-25). It was
the board's largest part for its use: a process host with an undocumented control protocol, a conversation store, and
most of the agent panel, and each Claude Code release could break it.

## Decision

1. **The board starts no agent and has no chat.** Session start, messages, stop, end, resume, permission requests, the
   conversation and the list of earlier sessions go, with their routes, `board.agent` and `CORESLOPPER_BOARD_CONTAINER`.
   A next action shows the command to copy.
2. **What agents put on the board stays.** Board questions (`ask`), agent reports (`agent-report`), the agent panel's
   **Waiting for you** and the Agent tab work from a terminal session as before.
3. **The board shows which project a terminal session works on.** The session hook keeps writing the session claim; the
   board only reads it. The hook still warns a second session and tells a session the answers nobody waited for.

## Considered options

- **Switch it off by default.** The code, its protocol risk and its tests would stay for a feature nobody uses.
- **Remove the questions and reports too.** They work from a terminal and are the only way to choose between stills or
  takes by looking and listening.

## Consequences

- The board no longer depends on Claude Code's stream-json control protocol, and the terms risk of ADR 0069 (F7) is
  gone. The headless review runs still start `claude` (`claude-agent.ts`).
- A step cannot be started from another device's browser; it needs a terminal.
- `board.agent` left in a workspace's `config/defaults.yaml` is ignored. Conversations an earlier board kept in
  `.cache/agent-sessions/` are not read and not deleted.
