---
status: accepted
date: 2026-12-13
---

# The board hosts agent sessions and shows what agents ask: A2UI surfaces, a live channel, one session per project

Accepted — 2026-12-13; accepted by the user on 2026-12-13. Amends [ADR 0030](0030-board-as-hub.md) and [ADR 0049](0049-board-shell.md). Feature
`a2ui-board`, stories ST-159 to ST-177; evidence in `docs/research/a2ui.md` and
`docs/research/claude-agent-hosting.md`.

## Context

ADR 0030 made the board the workspace's hub but kept it a display: it shows the next command, and the user types it
into Claude Code. Two things stayed in the terminal that do not belong there. Decisions the user has to make by
looking or listening – which of three takes, which voice, which look – arrive as text, while the files sit on the
board. And the conversation itself, the grilling above all, needs a terminal beside the page that shows the work.

The user decided on 2026-12-13 that the board becomes the place where they run the whole workflow
(`docs/product/vision.md`, Goals), with the terminal as a full second way.

## Decision

- **Agents ask on the board with A2UI surfaces.** A board question is a declarative [A2UI](https://a2ui.org) 1.0
  surface: the agent composes it from a catalog, the board renders it, and the user's click goes back as the answer.
  The catalog is a subset of the A2UI Basic Catalog plus coreslopper's own components (a candidate picker, a shot
  reference). A surface holds no HTML, no script and no URL; its media are files the board already serves for the
  project (ADR 0030's whitelist).
- **The board renders surfaces itself.** The renderer is a static module like the rest of the board, and the
  validator uses the JSON Schemas of the A2UI 1.0 specification, vendored under Apache-2.0. No renderer package of
  the A2UI project is used: all of them need a framework or a bundler, and their versions are 0.x (F5).
- **Questions and reports are files; the CLI is the agent's side.** `ask` writes `review/questions/<key>.json`,
  waits, and prints the answer; `agent-report` writes `review/reports/<key>.json`. Both work from any Claude Code or
  OpenCode session, with or without a running board. There is no MCP server.
- **The board starts Claude Code, on the user's click only.** A hosted agent session is the installed, unmodified
  Claude Code, started in the workspace root with the workspace's skills, commands, hooks and permission rules. The
  agent panel shows its conversation, takes the user's messages, and asks the user about every tool call the rules
  do not allow. No watchdog round, policy or finished stage starts a session. This replaces "the board never does"
  of ADR 0030.
- **The board holds no credential.** A hosted session runs under whatever the user set up in Claude Code: their own
  login, or an API key in the environment, which Claude Code prefers (F6).
- **One live agent session per project or series.** A session claim per project names the session that works on
  it. The board refuses to start a second one; the workspace hook records a terminal session's activity and warns a
  session that touches a project another one holds.
- **The board updates live.** The server pushes changes to its open pages over one server-sent event channel; the
  page does not poll. A view is never redrawn while the user types or a medium plays. The Refresh button stays. This
  replaces "the user refreshes the board" of ADR 0049 and its rejection of push updates.
- **Both ways stay.** Every next action offers Start in board and the command to copy; `board.agent: false`, a
  missing Claude Code, or the board container leave only the command.
- **How the board drives Claude Code is decided by a spike** (ST-167, HS-280): the Claude Agent SDK pointed at the
  installed binary, or the binary's own stream-json mode. The review runs already start `claude -p`
  (`packages/cli/src/claude-agent.ts`).

## Considered options

- **Keep the board a display.** The user asked for the opposite; visual decisions and the grilling stay split
  between two windows.
- **MCP Apps in an MCP host** (F4 in `docs/research/a2ui.md`). Needs a second host beside the board, which already
  serves the project's files.
- **A vendored `@a2ui/lit` bundle, or React.** A build step or a pre-built bundle in a board that runs from source
  (ADR 0030), on packages that change weekly.
- **An own surface format.** No specification to prompt against, and surfaces would work nowhere else.
- **Claude Agent SDK with its bundled binary and an API key only.** The documented path for products (F7), but it
  bills every token beside the user's subscription. It stays available: set `ANTHROPIC_API_KEY`.
- **A lock that blocks a second terminal session.** The hook cannot tell a second session from a helper of the
  first in every case, so it warns.

## Consequences

- **Risk: the terms.** Anthropic tells builders of agents on the Agent SDK to use API keys, and lets an end user
  sign in to the unmodified Claude Code binary with their own subscription, also where a platform hosts it (F7).
  Neither sentence names a local tool for one user. coreslopper therefore never touches a credential, starts only
  the unmodified binary, and `docs/board.md` says that an API key is the way without doubt. If Anthropic rules this
  out, `board.agent` defaults to off and the terminal way is unchanged.
- **Risk: the spec moves.** The board's subset is ours to keep in step with A2UI; a surface names version `1.0` and
  any other is refused.
- The session claim is advice for terminal sessions: two terminal sessions on one project are warned, not stopped.
- The board container hosts no session until the spike says what it would need.
- ADR 0030 and ADR 0049 stay in force for everything else: the board owns no state, serves files from a whitelist,
  guards every write, and stays free of a build step.
- Agent tokens are not booked on a project's budget; the panel shows Claude Code's estimate.
