---
id: ST-167
title: "Spike: hosting the installed Claude Code from the board's server"
type: spike
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/claude-agent-hosting.md]
status: ready-for-human-review
---

## Question
HS-280: How does the board's server drive the Claude Code the user installed, as a hosted agent session? The research
(`docs/research/claude-agent-hosting.md`) read the documentation; nothing was run. Two candidates: the Claude Agent
SDK for TypeScript pointed at the installed binary (`pathToClaudeCodeExecutable`), or the binary's own
`-p --input-format stream-json --output-format stream-json` mode, whose input format the documentation does not
describe (F8). The review runs already start `claude -p` (`packages/cli/src/claude-agent.ts`,
`CORESLOPPER_CLAUDE_BIN`). ADR 0069 (proposed) fixes what must hold: the unmodified installed binary, no credential
touched, the workspace's own skills, hooks and permission rules.

## Timebox
One day, in a sandbox workspace (`npm run dev:workspace`) with a demo project, under the user's own Claude Code
login. A throwaway script outside `packages/`; no board code. Run by the user with `/implement ST-167`, because it
needs their login.

## Acceptance Criteria
- [ ] Which candidate drives the installed binary for several turns in one session, and the exact versions tried (Claude Code, SDK)
- [ ] With no API key set, the session runs under the user's login without coreslopper reading a credential file; with `ANTHROPIC_API_KEY` set, Claude Code uses the key (F6)
- [ ] Started in the workspace root, the session knows the workspace's commands and skills (`/video-status <slug>` answers) and runs its hooks (the artifact hook fires on a written file)
- [ ] The agent's text arrives in pieces while it is written, and each finished turn reports a cost estimate; what the estimate shows under a subscription login (F9)
- [ ] A tool call the workspace's rules do not allow reaches the host as a request that can be allowed once, allowed always (and where that rule is written) or denied with a note; a rule in `.claude/settings.json` lets a call through without a request (F4)
- [ ] A message sent during a running turn reaches the agent, and a running turn can be interrupted while the session stays usable (F1, F9)
- [ ] The session id of a hosted session continues in a terminal with `claude --resume <id>`, and an ended session resumes from the host (F5)
- [ ] `npm run cli -- ask …` run by the hosted agent through its shell tool waits 540 seconds without being cut, or the limit that applies
- [ ] What the host's dependency is (package, licence, size) and whether it fits the runtime that `npx coreslopper init` ships
- [ ] What the board container would need to host a session (Claude Code in the image, the login), as a recommendation: build it, or keep the container to the command
- [ ] A recommendation for HS-280, recorded in `docs/research/claude-agent-hosting.md` with the findings, and the points of ADR 0069 and of ST-168 to ST-174 it changes, listed

## Out of Scope
- OpenCode as a host (HS-286)
- Any code in `packages/`
