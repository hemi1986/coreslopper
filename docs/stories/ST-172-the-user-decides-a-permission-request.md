---
id: ST-172
title: The user decides a permission request
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-DecidePermissionRequest
ui: true
priority: should
size: null
risk: null
events: [EVT-PermissionDecided, EVT-PermissionDecisionRefused]
depends_on: [ST-169]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want the board to ask me before the agent runs something my workspace's rules do not allow, so that a
hosted session can do exactly what a terminal session can and nothing more.

## Context
ADR 0069 and ADR 0070 (accepted); user, 2026-12-13, Q16; F4 and the spike's S4 and S6 in
`docs/research/claude-agent-hosting.md`; the note's limit and the
texts by recommendation, not reviewed by the user (delegated, 2026-12-13). `ui: true`; G13.

- **When.** Claude Code asks about a tool call that the workspace's permission rules (`.claude/settings.json` and
  the user's own) neither allow nor deny. The turn waits; the board offers no mode that skips the rules. Claude
  Code asks the board with its `can_use_tool` control request. Commands it counts as read-only (`ls`, `date`, …)
  never ask, and the allow rules of `.claude/settings.json` hold only in a trusted workspace (ST-168).
- **Entry.** A card under "Waiting for you" and at its place in the conversation: "The agent wants to run:" with the
  tool and its input in full, e.g. `Bash · ffmpeg -i renders/master.mp4 -ss 12 -frames:v 1 /tmp/f.png`. It counts
  as waiting in the Agent chip and is shown again after a reload of the page.
- **The decisions.**
  - "Allow once": the call runs; nothing is remembered.
  - "Always allow": shown only when Claude Code suggests a rule, and labelled with that rule; the rule is written
    where Claude Code writes it for a terminal session, and the call runs. The board applies only the rule Claude Code
    suggests (`addRules`, written to `.claude/settings.local.json`), never a suggested mode change or directory: a
    mode change would let later calls through unasked. A suggested rule is often the exact command.
  - "Deny": the call does not run and the agent is told; an optional note of up to 500 characters goes with it
    ("A note has at most 500 characters.").
- **Afterwards.** The card reads the decision and its time, and the turn goes on.
- **Refused:** a request that is no longer waiting – decided, its turn stopped, or its session ended: "This request
  is no longer waiting."
- **Claude Code's own question tool** is answered by the board without the user: denied with "Ask on the board with
  ask, or in plain text." A hosted agent asks with `ask` (ST-160) or in the conversation.

## Acceptance Criteria

Scenario: The user allows a call once
  Given a live hosted session for "demo-song" whose turn waits on a permission request for the Bash call "ffmpeg -i renders/master.mp4 -frames:v 1 /tmp/f.png"
  When the user clicks "Allow once"
  Then the call runs and the turn goes on
  And no permission rule was written

Scenario: Always allow writes the rule Claude Code suggests
  Given a waiting permission request for which Claude Code suggests the rule "Bash(ffmpeg:*)"
  When the user clicks "Always allow"
  Then the call runs and the rule "Bash(ffmpeg:*)" is in the settings file Claude Code writes it to
  And a later ffmpeg call of the session runs without a request

Scenario: A denial carries the user's note to the agent
  Given a live hosted session whose turn waits on a permission request
  When the user clicks "Deny" with the note "use the cached still"
  Then the call does not run and the agent is told that the user denied it with "use the cached still"
  And the turn goes on

Scenario: A request that is no longer waiting cannot be decided
  Given a permission request whose turn the user stopped
  When the user allows it once
  Then the decision is refused with "This request is no longer waiting."
  And no call runs

## Out of Scope
- Editing the workspace's permission rules on the board
- Changing a call's input before allowing it
- Permission modes (plan, accept edits) from the board

## Open Questions
- none
