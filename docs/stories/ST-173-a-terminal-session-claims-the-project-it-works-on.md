---
id: ST-173
title: A terminal session claims the project it works on
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-RecordTerminalActivity
ui: false
priority: should
size: null
risk: null
events: [EVT-TerminalSessionSeen, EVT-SecondSessionWarned]
depends_on: [ST-168]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user who works in the terminal and on the board, I want the board to know that a terminal session works on a
project, so that I never have two agents writing to the same project.

## Context
ADR 0069 (accepted); user, 2026-12-13, Q7 (one session per project, from the board or a terminal); HS-284 – how a
terminal session counts as live and that the hook warns instead of blocking – by recommendation, not reviewed by the
user (delegated, 2026-12-13). Workspace payload: the session hook runs after every tool use of a Claude Code
session, like `announce-rounds`.

- **Which project.** The hook reads the tool's input: a file path under `projects/<slug>/`, or a command that names
  `projects/<slug>` or runs in a folder under it (the step's working directory). A tool use that names no project records nothing; one that names several records each.
- **The claim.** The hook writes the project's session claim in the workspace's cache: origin `terminal`, the
  session, the last activity. The claim is live for 10 minutes after the last activity; nothing ends it but the
  time. The board shows it on the next action (ST-168) and refuses to start a session while it is live.
- **A second session.** When the project's live claim belongs to another session, the hook leaves the claim as it is
  and prints to the agent: "A board session is working on projects/<slug> (since <time>). Stop and tell the user:
  two sessions on one project overwrite each other." – or "A terminal session …" for a terminal claim. It prints
  this at most once in 5 minutes per session and project, and it never blocks the tool.
- **Not a session.** The headless review runs (art director, opening judge) claim nothing and are not warned. A
  hosted session's own tool uses keep its own claim.
- The hook finishes within its 5-second limit and never fails a tool: an error of the hook is swallowed.

## Acceptance Criteria

Scenario: A terminal session's edit claims the project
  Given the project "demo-song" with no session claim
  When a terminal session edits "projects/demo-song/brief.md"
  Then "demo-song" has a live session claim with the origin "terminal", that session and the last activity now

Scenario: A terminal claim lapses after 10 quiet minutes
  Given the project "demo-song" whose claim is held by a terminal session that was last active 11 minutes ago
  When the user opens the project on the board
  Then the claim is not live and the next action offers "Start in board"

Scenario: A second session on a claimed project is warned once
  Given a live hosted session for "demo-song" that started at 14:02
  When a terminal session runs "npm run cli -- status projects/demo-song" twice within one minute
  Then the first run prints "A board session is working on projects/demo-song (since 14:02). Stop and tell the user: two sessions on one project overwrite each other." and the second prints no warning
  And the claim still belongs to the hosted session

Scenario: An art-director run claims nothing
  Given the project "demo-song" with no session claim
  When a headless art-director run reads files of "projects/demo-song"
  Then "demo-song" has no session claim and no warning was printed

## Out of Scope
- Blocking a tool of a second session
- A hook for OpenCode sessions (HS-286)
- Sessions that touch no project path: they hold no claim

## Open Questions
- none
