---
id: ST-171
title: An agent session ends and frees its project
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-EndAgentSession
ui: true
priority: should
size: null
risk: null
events: [EVT-AgentSessionEnded]
depends_on: [ST-169]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want to end a session and have a dead or forgotten one end by itself, so that the project is free for
the next session and nothing runs that I do not watch.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q6, Q7; the 60 minutes and the texts by recommendation, not reviewed by the
user (delegated, 2026-12-13); the spike's S2 and S7 in `docs/research/claude-agent-hosting.md`. `ui: true`; G13,
G14.

- **Entry.** "End session" in the agent panel. During a running turn the board asks "The agent is still working.
  End anyway?"; otherwise one click ends it.
- **Ended.** The Claude Code process is gone, the project's session claim is released, and the next action offers
  "Start in board" again. The panel keeps the conversation and reads "Session ended <time>" with the reason and the
  session's total cost estimate.
- **The reasons** and their texts:
  - the user ended it: "Ended by you."
  - no turn ran for 60 minutes: "Ended after 60 minutes without activity."
  - Claude Code exited by itself: "Claude Code exited (code <n>)." with its last error line, when it gave one
  - Claude Code could not log in: "Claude Code could not log in." with its error line. Claude Code reports a login or
    key error as a failed turn and keeps running, so the board ends the process (ST-168)
  - the board stopped: "Ended because the board stopped." A stopping board ends its hosted sessions; after a board
    that died, a claim whose board process is gone counts as ended with this reason.
- An ended session's open board questions stay open; its waiting permission request is gone, and the agent's
  background tasks end with the process.
- An ended session has no End session and no Stop; ending it again changes nothing.

## Acceptance Criteria

Scenario: The user ends an idle session
  Given a live hosted session for "demo-song" with no running turn
  When the user clicks "End session"
  Then the session is ended with the reason "Ended by you." and "demo-song" has no live session claim
  And the panel still shows the conversation, and the project's next action offers "Start in board"

Scenario: Ending during a running turn needs the user's confirmation
  Given a live hosted session for "demo-song" whose turn is running
  When the user clicks "End session" and confirms "The agent is still working. End anyway?"
  Then the turn is stopped and the session is ended with the reason "Ended by you."

Scenario: A session without activity for 60 minutes ends by itself
  Given a live hosted session for "demo-song" whose last turn ended 60 minutes ago
  When the board next checks its sessions
  Then the session is ended with the reason "Ended after 60 minutes without activity."
  And "demo-song" has no live session claim

Scenario: A session whose Claude Code exits is ended and named
  Given a live hosted session for "demo-song"
  When its Claude Code process exits with code 1
  Then the session is ended with the reason "Claude Code exited (code 1)."
  And "demo-song" has no live session claim and the panel still shows the conversation

## Out of Scope
- Resuming an ended session (ST-174)
- Deleting a session's conversation from the board
- Keeping a session alive across a restart of the board

## Open Questions
- none
