---
id: ST-174
title: The user resumes an ended agent session
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-ResumeAgentSession
ui: true
priority: should
size: null
risk: null
events: [EVT-AgentSessionResumed, EVT-AgentSessionRefused]
depends_on: [ST-171]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want to go on with an ended session, in the board or in a terminal, so that a restart of the board or a
night's break does not cost the agent what we had already worked out.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q5 (the terminal stays a full second way), Q6 (only on the user's click); the
rest by recommendation, not reviewed by the user (delegated, 2026-12-13); ADR 0070; F5 and the spike's S8 in
`docs/research/claude-agent-hosting.md`. `ui: true`; G13.

- **Entry.** An ended session in the agent panel offers "Resume" and, to copy, `claude --resume <session id>` for a
  terminal. "Earlier sessions" lists the project's last 10 hosted sessions with their end time and reason; each
  opens its conversation and offers the same two.
- **Resumed.** The board starts Claude Code on that session's conversation. The session is live again under its
  id, holds the project's claim, and the panel shows the kept conversation with "Resumed <time>". The board
  adds `--resume <session id>` to the spawn line of ADR 0070. In a workspace not yet trusted, the terminal's
  `claude --resume` shows Claude Code's trust dialog first.
- **Refused**, with nothing started: a live claim on the project and three live hosted sessions, with the texts of
  ST-168; a session Claude Code no longer has (it keeps sessions for a limited time; Claude Code answers "No
  conversation found with session ID: <id>"): "Claude Code no longer has
  this session. Start a new one."
- No session is resumed without the user's click: not after a board restart, and not when a question is answered.

## Acceptance Criteria

Scenario: The user resumes an ended session in the board
  Given the project "demo-song" with a hosted session that ended at 14:31 and no live claim
  When the user clicks "Resume" on it
  Then the session is live again under the same session id and holds the claim of "demo-song"
  And the panel shows the earlier conversation followed by "Resumed" with the time

Scenario: A session is not resumed while another one works on the project
  Given the project "demo-song" with an ended hosted session, and a terminal session that was last active 2 minutes ago
  When the user clicks "Resume"
  Then the resume is refused with "A session is active in the terminal (last active 2 min ago). Finish it there, or wait until it has been quiet for 10 minutes."
  And no session was started

Scenario: A session Claude Code no longer has cannot be resumed
  Given the project "demo-song" with an ended hosted session whose conversation Claude Code has deleted
  When the user clicks "Resume"
  Then the resume is refused with "Claude Code no longer has this session. Start a new one."
  And the panel still shows the conversation the board kept

## Out of Scope
- Showing a terminal session's conversation on the board, or taking a terminal session over into the board
- Forking a session

## Open Questions
- none
