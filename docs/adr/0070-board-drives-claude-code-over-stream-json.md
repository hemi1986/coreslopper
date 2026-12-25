---
status: superseded by ADR-0081
date: 2026-12-13
---

# The board drives the installed Claude Code over its stream-json control protocol, without the Agent SDK

Accepted — 2026-12-13; accepted by the user on 2026-12-13. From the spike ST-167 (HS-280). Amends [ADR 0069](0069-board-hosts-agent-sessions-and-surfaces.md),
which left the way the board drives Claude Code to this spike. Evidence: *Spike ST-167* in
`docs/research/claude-agent-hosting.md` (S1–S11).

## Decision

- **The board spawns the installed binary itself.** A hosted agent session is
  `claude --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool stdio
  --include-partial-messages --replay-user-messages --include-hook-events`, plus `--resume <id>` to resume. It runs
  in the workspace root, from `CORESLOPPER_CLAUDE_BIN` or `claude` on the path, with the environment of the board
  minus the variables of a calling Claude Code session (`CLAUDECODE`, `CLAUDE_CODE_*`). The board speaks the
  binary's control protocol: user messages and `initialize`/`interrupt` requests in, events and `can_use_tool`
  requests out (S1). This is the transport the Agent SDK uses.
- **No Agent SDK.** It is a proprietary 0.x package with a 305 MB optional binary that every workspace would
  download. Its `initialize` sends a minimal system prompt unless told otherwise, and its `sessionStore` option
  copies the credential file (S1, S2, S10). The board needs none of its API beyond the protocol.
- **One adapter behind the host seam** (HS-286) turns the protocol into the board's session events. Its message
  shapes are pinned by a recorded-fixture test, and an opt-in live test runs it against the installed binary. If the
  protocol breaks, the SDK can replace the adapter behind the same seam.
- **A hosted session needs a trusted workspace.** In a folder whose trust dialog the user never accepted, Claude Code
  loads no `CLAUDE.md` and ignores the allow rules of `.claude/settings.json` (S4). The board never trusts a folder
  for the user. It shows Claude Code's warning and says how to trust the workspace: open it once in Claude Code.
- **"Always allow" applies only the rule Claude Code suggests** (`addRules`, written to
  `.claude/settings.local.json`), never a suggested mode change (S6).
- **The board container still hosts no session** (S11).

## Considered options

- **The Agent SDK pointed at the installed binary.** It is documented and typed, and it behaved the same in every
  probe. It was rejected for the dependency, the licence and the defaults above. It remains the fallback.
- **The SDK with its bundled binary.** This is not the user's installed Claude Code, which ADR 0069 requires.

## Consequences

- **Risk:** the control protocol is not on Anthropic's documentation pages and can change with a Claude Code
  release. The fixture test and the live test catch a change, and the adapter is the only place to fix it.
- The terms question of ADR 0069 (F7) is unchanged.
- ST-161, ST-165 and ST-168 to ST-174 carry the protocol details of the spike's *What this changes* list.
