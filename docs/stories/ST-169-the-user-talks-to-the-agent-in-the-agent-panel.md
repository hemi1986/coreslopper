---
id: ST-169
title: The user talks to the agent in the agent panel
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-SendAgentMessage
ui: true
priority: should
size: null
risk: null
events: [EVT-AgentMessageSent, EVT-AgentMessageRefused]
depends_on: [ST-168]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want to write to the agent in the board and read what it does as it does it, so that the grilling and
every correction happen beside the stills and renders they are about.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q9, Q17, Q19; the limits and texts by recommendation, not reviewed by the
user (delegated, 2026-12-13); F1, F2, F9 and the spike's S5 and S7 in `docs/research/claude-agent-hosting.md`;
ADR 0070. `ui: true`; G12, G13.

- **Entry and job.** The message input at the bottom of the agent panel of a project with a live hosted session.
  Enter sends, Shift+Enter is a new line.
- **A message** is trimmed and has 1 to 20,000 characters; an empty input does not send. A message that starts with
  `/` runs the workspace's command or skill of that name, as in a terminal; an unknown one reaches the agent as text.
- **During a running turn** a message is sent at once, shown as "queued", and reaches the agent after the tool
  calls in flight; the mark goes when it did: when Claude Code echoes the message back (`--replay-user-messages`).
- **A turn the user did not start.** A background task of the agent that finishes starts a turn by itself; the
  panel shows it like any other turn.
- **The conversation** (`RM-AgentConversation`), oldest at the top, the newest in view:
  - the user's messages;
  - the agent's text, appearing as it is written;
  - one line per tool call with the tool and what it runs or touches, e.g. "Bash · npm run cli -- status
    projects/demo-song", a subagent's work as one line with its name;
  - board questions and permission requests at their place (they are answered under "Waiting for you"); a permission
    request arrives at its place with ST-172, which builds it;
  - at the end of a turn its cost: "est. $0.42", or "covered by your subscription" under a subscription login
    (`apiKeySource` `none`). Claude Code counts `total_cost_usd` up for its whole process, so a turn's cost is the
    difference to the turn before;
  - an error of Claude Code as Claude Code words it.
- **Kept.** The board keeps the conversation in the workspace's cache, so a reload of the page and an ended session
  show it. More than 200 entries: the newest 200 and "Show earlier".
- **Empty.** A session without a message reads "Session started. Write to the agent, or type / for a command."
- **Refused**, with the text kept in the input: no live hosted session on the project ("No session is running. Start
  one first."), more than 20,000 characters ("A message has at most 20,000 characters.").
- The cost is shown only; nothing is recorded on the project's budget.

## Acceptance Criteria

Scenario: The user sends a message and reads the answer as it is written
  Given a live hosted session for "demo-song" with no running turn
  When the user sends "Make shot 12 warmer"
  Then the conversation shows "Make shot 12 warmer" as the user's message and the agent's text appears while the turn runs
  And when the turn ends the conversation shows its cost estimate

Scenario: A message sent during a running turn is queued
  Given a live hosted session for "demo-song" whose turn is running a tool call
  When the user sends "Keep the old framing"
  Then the conversation shows the message marked "queued"
  And after the tool call the message reaches the agent and is no longer marked

Scenario: A message without a session is refused and stays in the input
  Given the project "demo-song" with no live hosted session
  When the user sends "Make shot 12 warmer"
  Then the message is refused with "No session is running. Start one first."
  And the input still reads "Make shot 12 warmer"

Scenario: A message that is too long is refused
  Given a live hosted session for "demo-song"
  When the user sends a message of 20,001 characters
  Then the message is refused with "A message has at most 20,000 characters."
  And the conversation is unchanged

## Out of Scope
- Images and files in a message; editing or deleting a sent message
- Choosing the model or the effort from the board: the workspace's Claude Code settings hold
- The agent's reasoning text; only what Claude Code gives as its answer and its tool calls is shown

## Open Questions
- none
