---
id: ST-168
title: The user starts an agent session on the board
type: domain
context: BC-Dialogue
aggregate: AGG-AgentSession
command: CMD-StartAgentSession
ui: true
priority: should
size: null
risk: null
events: [EVT-AgentSessionStarted, EVT-AgentSessionRefused]
depends_on: [ST-162, ST-166, ST-167]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: in-progress
---
## Story
As a user, I want to start the agent for a project's next step with a click on the board, so that I run the workflow
where I see the work, and still can take the command to a terminal instead.

## Context
ADR 0069 (accepted), which replaces "the board never starts Claude Code" of ADR 0030; user, 2026-12-13, Q5, Q6, Q7,
Q11, Q12; the limits and texts by recommendation, not reviewed by the user (delegated, 2026-12-13). The way the
board drives Claude Code is decided by ADR 0070 (accepted), from the spike ST-167. `ui: true`; G11 (amended), G13,
G14.

- **Entry.** (1) A project's or series' next action (`RM-NextAction`) offers "Start in board" beside the command to
  copy; the click starts a session whose first message is that command, e.g. `/video-next demo-song`. (2) "Start
  session" in the agent panel starts one with a first message the user typed, or with none.
- **What starts.** The installed Claude Code, unmodified, in the workspace root, with the workspace's skills,
  commands, hooks and permission rules. The board reads, stores and forwards no credential: Claude Code uses the
  user's login, or an API key in the environment (HS-281).
- **The claim.** A started session holds the project's session claim (origin `board`, session, since) in the
  workspace's cache until it ends. While a claim is live the next action shows, instead of the start, "A session is
  running in the board (since <time>)" or "A session is active in the terminal (last active <n> min ago)".
- **Afterwards.** The agent panel opens with the first message and the session's state; the chip reads
  `Agent: 1 session`, or `Agent: idle` when hosted sessions are on and nothing runs or waits.
- **Not offered.** With `board.agent: false` in `config/defaults.yaml`, without an installed Claude Code
  (`CORESLOPPER_CLAUDE_BIN` or `claude` on the path), and in the board container, the board shows only the command.
- **Refused**, with nothing started:
  - a live claim of a hosted session: "A session is already running in the board (since <time>)."
  - a live claim of a terminal session: "A session is active in the terminal (last active <n> min ago). Finish it
    there, or wait until it has been quiet for 10 minutes."
  - 3 hosted sessions live: "Three sessions are already running. End one first."
  - hosted sessions off: "Hosted sessions are switched off (board.agent)."
  - Claude Code gone since the board started: "Claude Code was not found. Install it or set CORESLOPPER_CLAUDE_BIN;
    until then copy the command into a terminal."
- **How it starts** (ADR 0070). The board spawns `claude --output-format stream-json --verbose --input-format
  stream-json --permission-prompt-tool stdio --include-partial-messages --replay-user-messages
  --include-hook-events` in the workspace root, with the board's environment minus `CLAUDECODE` and `CLAUDE_CODE_*`
  and with `BASH_DEFAULT_TIMEOUT_MS=600000` (ST-161), and sends the first message as a user message on its stdin.
  No Agent SDK.
- **An untrusted workspace.** When Claude Code prints on stderr that the workspace has not been trusted, the
  conversation shows that line, followed by "Open this workspace once in Claude Code (run claude here) and accept
  the trust dialog. Until then its CLAUDE.md and the allow rules of .claude/settings.json do not apply." The session
  goes on; the board never trusts a folder itself (ST-167, S4). Other warnings Claude Code prints on stderr appear in
  the conversation as it words them.
- **Claude Code's own errors**, such as a missing login, are shown in the conversation as Claude Code words them,
  followed by "Open a terminal, run claude and log in, then start again."; the session ends (ST-171). Claude Code
  reports a login or key error as a turn result with `is_error: true` and keeps running, so the board ends the
  process itself (ST-167, S2).
- `docs/board.md` says which login a hosted session uses, that an API key takes precedence, and the open reading of
  Anthropic's terms (ADR 0069, *Consequences*).

## Acceptance Criteria

Scenario: The user starts the next step in the board
  Given the project "demo-song" whose next action is "/video-next demo-song", no session claim, and hosted sessions on
  When the user clicks "Start in board" on the next action
  Then an agent session is live for "demo-song" with the first message "/video-next demo-song" and holds the project's claim with the origin "board"
  And the next action reads "A session is running in the board" with the start time, and the chip reads "Agent: 1 session"

Scenario: A project a terminal session works on is not started twice
  Given the project "demo-song" whose claim is held by a terminal session that was last active 3 minutes ago
  When the user starts an agent session for "demo-song"
  Then the start is refused with "A session is active in the terminal (last active 3 min ago). Finish it there, or wait until it has been quiet for 10 minutes."
  And the claim is unchanged and no session was started

Scenario: A fourth hosted session is refused
  Given three live hosted sessions for "demo-song", "demo-meme" and "demo-episode"
  When the user starts an agent session for "demo-short"
  Then the start is refused with "Three sessions are already running. End one first."
  And "demo-short" has no session claim

Scenario: With hosted sessions off the board offers only the command
  Given a workspace whose configuration sets board.agent to false, and the project "demo-song" whose next action is "/video-next demo-song"
  When the user opens the project and a start for it is sent anyway
  Then the next action shows the command to copy and no "Start in board"
  And the start is refused with "Hosted sessions are switched off (board.agent)."

## Out of Scope
- The conversation and messages (ST-169), stopping and ending (ST-170, ST-171), permission requests (ST-172)
- A terminal session's claim (ST-173); resuming (ST-174)
- Hosted sessions without a project or series, in the board container, or with OpenCode (HS-286)
- Booking agent cost on the project's budget

## Open Questions
- none
