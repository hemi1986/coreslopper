---
topic: claude-agent-hosting
question: "How can a local Node.js server (the board) host interactive Claude Code sessions for one user on their own machine – SDK, tools, permissions, sessions, authentication and terms?"
created: 2026-12-13
retrieved: 2026-12-13
expires: 2027-06-13
stack: []
---

# Research: claude-agent-hosting

## Question

How a local Node.js web server could host interactive Claude Code sessions for one user on their own machine: the
Claude Agent SDK (TypeScript), custom tools, permissions and AskUserQuestion, sessions, authentication and terms,
interrupt/streaming/cost, and OpenCode. One researcher run on 2026-12-13 against the "latest" docs; the SDK version
the project would lock is unknown (version gap throughout). Short expiry: the SDK and the terms move fast.

## Findings

### F1 – `query()` accepts an AsyncIterable of user messages for multi-turn sessions
- **Statement:** In TS, `prompt` can be an async generator yielding `SDKUserMessage` objects; it waits between yields
  for the next browser message (a queue with `pushMessage()` / `closeInput()`). A message pushed during tool calls
  reaches Claude after those calls. Each turn emits its own `result`; images can be attached as base64 blocks. After
  an error result, a new `query()` with `resume` continues.
- **Source:** Send messages to a running agent – https://code.claude.com/docs/en/agent-sdk/streaming-vs-single-mode
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F2 – Project filesystem config loads by default
- **Statement:** Omitted `settingSources` equals `["user","project","local"]`: settings, `CLAUDE.md`, rules, skills,
  agents, commands and hooks load from `<cwd>/.claude/` (CLAUDE.md and skills also from parents).
  `additionalDirectories` maps to `--add-dir`. Skills and commands run by sending a prompt starting with `/<name>`;
  the init message lists them. `--bare` skips all of it and does not use subscription login. `systemPrompt` defaults
  to a minimal prompt; the `claude_code` preset selects Claude Code's (whether CLAUDE.md depends on it: gap).
- **Source:** https://code.claude.com/docs/en/agent-sdk/claude-code-features ;
  https://code.claude.com/docs/en/agent-sdk/skills ; https://code.claude.com/docs/en/agent-sdk/typescript ;
  https://code.claude.com/docs/en/headless
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F3 – A custom in-process tool can block until the browser user answers
- **Statement:** `tool()` inside `createSdkMcpServer()` runs in the Node process with an async handler; the docs name
  custom tools as the way to "collect structured input: build forms, wizards" beyond AskUserQuestion. SDK MCP servers
  have a per-call timeout (`MCP_TOOL_TIMEOUT` or `timeout` on `createSdkMcpServer()`; default not found). Tool names
  are `mcp__<server>__<tool>` and need `allowedTools` or approval.
- **Source:** https://code.claude.com/docs/en/agent-sdk/custom-tools ; https://code.claude.com/docs/en/agent-sdk/mcp ;
  https://code.claude.com/docs/en/agent-sdk/user-input
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium (blocking implied, not demonstrated)
- **Domain-model impact:** none

### F4 – `canUseTool` pauses until it returns; AskUserQuestion routes through it
- **Statement:** `canUseTool(toolName, input, {signal, suggestions})` returns allow (with `updatedInput`) or deny and
  "can stay pending indefinitely"; a `PreToolUse` hook returning `defer` lets the process exit and resume later.
  AskUserQuestion arrives with `input.questions[]` (1–4 questions, 2–4 options, `multiSelect`) and is answered via
  `updatedInput.answers`; it is not available inside subagents. Permission modes: `default`, `dontAsk`,
  `acceptEdits`, `bypassPermissions`, `plan`, `auto`, switchable mid-session. Project allow/deny rules apply; auto-
  approved calls never reach the callback.
- **Source:** https://code.claude.com/docs/en/agent-sdk/user-input ; https://code.claude.com/docs/en/agent-sdk/permissions
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium (high for the AskUserQuestion shape)
- **Domain-model impact:** none

### F5 – Sessions: storage, resume, fork, CLI interoperability
- **Statement:** Transcripts are JSONL under `~/.claude/projects/<cwd>/<session-id>.jsonl` (30-day retention, internal
  format). `resume`, `continue`, `forkSession`, preset `sessionId`. Terminal `claude --resume <id>` accepts an SDK
  session by id, but SDK and `-p` sessions are hidden from the interactive picker. Resuming one session in two
  processes at once can lose messages.
- **Source:** https://code.claude.com/docs/en/agent-sdk/sessions ; https://code.claude.com/docs/en/sessions
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high (resume by id); medium (terminal → SDK direction)
- **Domain-model impact:** none

### F6 – The Agent SDK runs the Claude Code binary with the normal credential precedence
- **Statement:** The TS SDK bundles a Claude Code binary; `pathToClaudeCodeExecutable` points at an installed one.
  Precedence: cloud provider env, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_API_KEY`, `apiKeyHelper`,
  `CLAUDE_CODE_OAUTH_TOKEN` (`claude setup-token`), Anthropic profile, subscription OAuth from `/login`. No sentence
  read says outright that the SDK reads the `/login` credential. The SDK `env` option replaces the subprocess env.
- **Source:** https://code.claude.com/docs/en/authentication ; https://code.claude.com/docs/en/agent-sdk/typescript
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F7 – Anthropic's policy on subscription login in SDK-built apps
- **Statement:** SDK overview: "Unless previously approved, Anthropic does not allow third party developers to offer
  claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key
  authentication methods." Legal and compliance: OAuth is for subscription purchasers and "ordinary use of Claude Code
  and other native Anthropic applications"; developers building products "including those using the Agent SDK,
  should use API key authentication"; developers may not collect, store or intermediate claude.ai credentials; usage
  limits "assume ordinary, individual usage of Claude Code and the Agent SDK"; this does not prevent "an end user from
  signing in to the unmodified Claude Code binary with their own Claude subscription, including where a platform
  hosts Claude Code" (binary unmodified, built-in auth intact, each user with their own credentials). Consumer Terms
  §3.7 forbid automated access except via an API key or where explicitly permitted.
- **Source:** https://code.claude.com/docs/en/legal-and-compliance ; https://code.claude.com/docs/en/agent-sdk/overview ;
  https://www.anthropic.com/legal/consumer-terms (§2, §3)
- **Retrieved:** 2026-12-13
- **Tier:** 1
- **Confidence:** high for the quoted text; no source addresses a single-user local tool
- **Domain-model impact:** none

### F8 – Spawning the installed `claude` binary with stream-json
- **Statement:** `claude -p --output-format stream-json --verbose [--include-partial-messages]` emits NDJSON events
  (`system/init`, `stream_event`, `result`, …); `--input-format stream-json` exists, its input schema is not
  documented on the pages read. `-p` supports `--resume`, `--permission-mode`, `--allowedTools`,
  `--permission-prompt-tool`, `--max-budget-usd`, `--add-dir`, `--mcp-config`. Skills run with `/skill-name`. SIGINT
  ends a turn. No source treats a self-spawned `claude` under the user's own login differently from the SDK.
- **Source:** https://code.claude.com/docs/en/headless ; https://code.claude.com/docs/en/agent-sdk/overview
- **Retrieved:** 2026-12-13
- **Tier:** 2 / 1
- **Confidence:** medium
- **Domain-model impact:** none

### F9 – Interrupt, partial streaming, usage and cost
- **Statement:** `interrupt()` ends a turn with `error_during_execution` and keeps the session open; `abortController`
  cancels. `includePartialMessages` yields raw stream deltas (not for subagents). Every `result` carries
  `total_cost_usd` (a client-side estimate), `usage` and `modelUsage`; `maxBudgetUsd` stops a query on the estimate.
- **Source:** https://code.claude.com/docs/en/agent-sdk/streaming-output ;
  https://code.claude.com/docs/en/agent-sdk/cost-tracking ; https://code.claude.com/docs/en/agent-sdk/typescript
- **Retrieved:** 2026-12-13
- **Tier:** 2
- **Confidence:** high
- **Domain-model impact:** none

### F10 – OpenCode has a server/SDK mode, docs split between versions
- **Statement:** `opencode serve` is a headless HTTP server; the served docs describe an experimental HttpApi
  (sessions, prompt, interrupt, pending permissions, a live event log, OpenAPI spec); an embedded `@opencode/sdk`
  exists. Which API version `serve` exposes by default was not determined.
- **Source:** https://opencode.ai/docs/server/ ; https://opencode.ai/v1/docs/server/ ; https://opencode.ai/docs/sdk/
- **Retrieved:** 2026-12-13
- **Tier:** 2 (with a Tier 3 hint)
- **Confidence:** low
- **Domain-model impact:** none

## Conflicts, caveats and gaps

- Authentication: F7's SDK note (use API keys) and the legal page's "unmodified Claude Code binary with their own
  subscription" stand side by side; neither addresses a single-user local tool. The legal page offers "contact sales".
- Version gap: minimum versions apply to several features; the installed SDK version is unknown.
- Project hooks and allow rules run without a trust dialog in `-p`/SDK mode. (Spike S4: for Claude Code 2.1.346
  only the hooks do; the allow rules of `.claude/settings.json` and `CLAUDE.md` need a trusted workspace.)
- Not read: default MCP tool timeout, the `--input-format stream-json` schema, Commercial Terms text.

## Spike ST-167 – hosting the installed Claude Code (2026-12-13)

Run on 2026-12-13 under the user's own Claude Code login (no API key in the environment), on Linux (WSL2) with Node
24.13.1, Claude Code 2.1.346 (`/home/hemi/.local/bin/claude`) and `@anthropic-ai/claude-agent-sdk` 0.3.346, in a
sandbox workspace from `npm run dev:workspace` (runtime 0.22.0) with the `demo` project. The probes were throwaway
scripts outside the repository: one drove the binary through the SDK (`pathToClaudeCodeExecutable` pointed at a
wrapper that recorded stdin and stdout), one drove it directly over stream-json. Both ran the binary with the
variables of the calling Claude Code session (`CLAUDECODE`, `CLAUDE_CODE_*`) removed, as a board started from a
shell would. The sandbox was never opened interactively, so it was an **untrusted** folder (S4). Model: `sonnet`.

### S1 – Both candidates drive the installed binary for several turns; they are one protocol
- **Statement:** The SDK starts the binary as
  `claude --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool=stdio
  [--include-partial-messages] [--model …]` and talks to it over stdin/stdout. Host → binary: one JSON line per user
  message (`{"type":"user","message":{"role":"user","content":"…"},"parent_tool_use_id":null}`) and
  `control_request` lines (`initialize`, `interrupt`, …). Binary → host: the stream-json events plus
  `control_request` `can_use_tool` lines, answered with a `control_response`
  (`{"behavior":"allow","updatedInput":…}` or `{"behavior":"deny","message":…}`). A 70-line script that spoke this
  protocol without the SDK ran four turns in one process – a permission request, a follow-up that remembered the
  earlier turn, an interrupt, a turn after it – exactly like the SDK run (six turns). Candidate B is therefore the
  SDK's own transport; the protocol is not on the documentation pages F8 read, but every message is typed in the
  SDK's `sdk.d.ts`.
- **One difference:** the SDK's `initialize` request sends `systemPrompt: [""]` – a minimal system prompt – unless
  the host passes `systemPrompt: { type: 'preset', preset: 'claude_code' }`. The direct script sent no
  `systemPrompt`, which leaves the binary's own default (inferred from the request; the two prompts were not
  compared). Either way `CLAUDE.md` and `AGENTS.md` load in a trusted workspace: the SDK session of S4 quoted them
  with the minimal prompt.
- **Confidence:** high (observed; the protocol recorded on the wire)

### S2 – Login and API key; no credential in the host
- **Statement:** With no key set, every session reported `apiKeySource: "none"` in its `system/init` event and ran
  under the user's login; the host code reads no file and passes the environment through. With
  `ANTHROPIC_API_KEY` set (a deliberately invalid key), `apiKeySource` was `"ANTHROPIC_API_KEY"` and the turn
  failed with "Invalid API key · Fix external API key" although a login existed – the key takes precedence (F6).
  Such a failure arrives as a `result` with `subtype: "success"` and `is_error: true`; the process stays up. The
  binary's stderr carries warnings the host should show: "claude.ai connectors are disabled because
  ANTHROPIC_API_KEY … takes precedence", and on this machine "this sign-in can end at any time from now until
  2026-12-16 … use claude setup-token for unattended jobs".
- **Caveat – the SDK can read the credential:** its `sessionStore` option (resume from a custom store) copies
  `~/.claude/.credentials.json`, and on macOS the keychain entry, into a temporary config directory. A host on the
  SDK must not use `sessionStore`; candidate B has no such path.
- **Confidence:** high

### S3 – Workspace commands, skills and hooks
- **Statement:** `system/init` listed the workspace's commands (`video-status`, `video-next`, `new-video`,
  `new-episode`, `new-series`, `new-meme`, `series-status`, …), 60 skills and 10 agents. `/video-status demo` as the
  first message ran `npm run cli -- status projects/demo` and answered with the project's stages and budget. Writing
  `bogus: 1` to `projects/demo/style.yaml` fired the PostToolUse hook `validate-artifacts.mjs`; its blocking error
  ("✖ Invalid …/style.yaml – name: Invalid input …") reached the agent, which quoted it. Hook events are not in the
  stream by default; `--include-hook-events` adds `hook_started` / `hook_response` events with the outcome and the
  hook's stderr.
- **Confidence:** high

### S4 – An untrusted workspace loses its CLAUDE.md and its allow rules
- **Statement:** In a folder whose trust dialog was never accepted, Claude Code 2.1.346 in `-p`/stream-json mode
  prints "Ignoring 2 permissions.allow entries from .claude/settings.json: this workspace has not been trusted. Run
  Claude Code interactively here once and accept the trust dialog …" on stderr, and loads no `CLAUDE.md`/`AGENTS.md`:
  asked for the first heading of its instructions without tools, a session in the untrusted folder said "NONE", one
  in a trusted checkout quoted it. Commands, skills, agents, hooks and the rules in `.claude/settings.local.json`
  still applied there (a `settings.local.json` rule let a fresh session's call through without a request). The
  caveat above ("Project hooks and allow rules run without a trust dialog in `-p`/SDK mode") is half wrong for this
  version: the hooks run, the allow rules of `settings.json` do not. Interactive `claude --resume <id>` in the same
  folder opened the trust dialog first.
- **Trusted, for comparison:** an SDK session in a trusted folder (this repository's own checkout, whose
  `.claude/settings.json` allows `Bash(node .claude/skills/implement/scripts/*)`) ran
  `node .claude/skills/implement/scripts/next-story.ts` without a request – a `settings.json` rule lets a call
  through – and quoted the first headings of its `CLAUDE.md` and `AGENTS.md`. The sandbox itself was not trusted:
  that is the user's act (the dialog, or `hasTrustDialogAccepted` in `~/.claude.json`), and the spike did neither.
- **Confidence:** high

### S5 – Streaming, cost and usage
- **Statement:** With `--include-partial-messages`, text arrives as `stream_event` `text_delta` events while it is
  written: 116 deltas spread over 4.8 s for a 507-token answer, the first one second after the message. Every turn
  ends with a `result` carrying `total_cost_usd`, `usage` and `modelUsage`. `total_cost_usd` is **cumulative for the
  process** (0.118, 0.137, 0.145, 0.152, 0.160, 0.167 over six turns): a turn's cost is the difference to the last
  one, and a resumed process starts again from zero. Under the subscription login the estimate is still a dollar
  figure at list price (`modelUsage.<model>.costBasis: "list"`), not a charge; `apiKeySource: "none"` is how the
  host tells it apart. A subscription session also emits `rate_limit_event`s with the five-hour window's
  utilisation (0.02), status and reset time.
- **Confidence:** high

### S6 – Permission requests
- **Statement:** A Bash call no rule allows (`touch spike-a.txt`, `mkdir spike-dir`, `npm run spike-ask`) reached the
  host as `can_use_tool` with the tool, its input and `permission_suggestions`, and the turn waited until the host
  answered. Allow once: the call ran, nothing was written. Allow always: answering with the suggestion of type
  `addRules` (`Bash(touch spike-a.txt)`, destination `localSettings`) wrote it to `.claude/settings.local.json`, and
  the next identical call – also in a new process – ran without a request. Deny with a message: the call did not
  run and the agent received the message as the tool's error ("The user said no: not now, please.") and said so.
  - The suggestions also contain `addDirectories` and `setMode: acceptEdits` (destination `session`). Applying all
    of them switched the session to `acceptEdits`, after which `mkdir` ran unasked: "always allow" must apply only
    the `addRules` suggestion.
  - Suggested rules are often the exact command (`touch spike-a.txt`, `mkdir spike-dir *`) or a prefix
    (`npm run *`).
  - Read-only commands (`uname`, `whoami`, `date`, `sleep 1`) never reach the host: Claude Code allows them itself.
- **Confidence:** high

### S7 – Messages during a turn, interrupt, background tasks
- **Statement:** A message sent while a tool ran reached the agent after that tool's result and was answered in the
  same turn (one `result`, the reply ended with the requested word). With `--replay-user-messages` the binary echoes
  each user message (`isReplay: true`) at the moment it reaches the agent – for a queued one right after the tool
  result – which is the acknowledgement a "queued" mark needs. `control_request` `interrupt` during a 45-second
  foreground command answered `{"still_queued":[]}`, killed the command, and ended the turn with a `result` of
  `subtype: "error_during_execution"`, `terminal_reason: "aborted_tools"`; the next message in the same process was
  answered normally. Claude Code refuses a foreground `sleep N && …` and moves long commands into background tasks;
  a background task's completion starts a turn of its own (`task_notification`, then a `result` without a user
  message), and background tasks are stopped after 30 minutes.
- **Confidence:** high

### S8 – Resume
- **Statement:** The hosted session's id continued in a terminal: `claude -p --resume <id>` (same folder) recalled
  the file written in the hosted session. A new host process with `resume: <id>` (SDK; `--resume <id>` on the
  binary) continued the ended session under the same id with its history. An unknown id fails with "No conversation
  found with session ID: <id>" (`claude -p --resume`, seen in the terminal output, not kept in a log). The interactive `claude --resume <id>` showed the trust dialog in the untrusted
  sandbox; past the dialog it was not tried.
- **Confidence:** high for `-p` and the host; the interactive picker path is the user's to try

### S9 – A long shell wait (`ask`)
- **Statement:** `ask` itself does not exist yet (ST-160). A stand-in `npm run spike-ask` (a node timer: no output
  for 540 s, then one line) was run by the hosted agent with its Bash tool, three ways:
  - The agent set `timeout: 600000` itself (the prompt said the command waits several minutes): the call waited the
    full 540 s and returned the line, uncut.
  - No `timeout` and no setting: the call was cut at Claude Code's **default of 120 s** ("did not complete within
    its 120s timeout and was moved to the background"). The command was not killed: it went on as a background task,
    and the turn ended.
  - No `timeout`, with `BASH_DEFAULT_TIMEOUT_MS=600000` in the environment the host passes: the call waited the
    540 s, uncut.
  The ceiling is Claude Code's maximum Bash timeout of 600 s (`BASH_MAX_TIMEOUT_MS`), so a 540-second `ask` fits
  only when the call sets its timeout – the instruction that tells the agent to run `ask` must say so – or when the
  host raises the default. A terminal session gets only the first of the two. A foreground `sleep` cannot stand in
  for `ask`: Claude Code refuses it (S7).
- **Confidence:** high

### S10 – Dependency: the SDK does not fit the runtime well
- **Statement:** `@anthropic-ai/claude-agent-sdk` 0.3.346 (published 2026-12-11; 363 versions, still 0.x) unpacks to
  5.3 MB, needs Node >= 18.14, and has the peer dependencies `zod` ^4 (already in the root package),
  `@anthropic-ai/sdk` >= 0.93 (1.20.0, Apache-2.0, 21 MB) and `@modelcontextprotocol/sdk` ^1.29 (1.32.2, MIT,
  4.5 MB); installed without its optional binary the tree is 71 MB. It carries a Claude Code binary as one
  `optionalDependencies` package per platform (`linux-x64`: 305 MB unpacked), which every workspace would download
  even when the host points at the installed binary: `npm install --omit=optional` would also drop Remotion's seven
  `@remotion/compositor-*` packages. **Licence:** the package's `LICENSE.md` reads "© Anthropic PBC. All rights
  reserved. Use is subject to the Legal Agreements outlined here: https://code.claude.com/docs/en/legal-and-compliance"
  – proprietary, in an MIT workspace's dependency tree (ADR 0009). The npx tarball is not affected (it ships `dist/`
  and `runtime/`); the workspace's `npm install` is. Candidate B adds no dependency.
- **Source:** `npm view`, the installed package; `node_modules/@remotion/renderer/package.json`
- **Confidence:** high

### S11 – The board container
- **Statement:** The container (`compose.yaml`, `docker/Dockerfile`, `node:22-bookworm-slim`, the workspace at
  `/app`) has no Claude Code. Hosting a session there would need the binary in the image, and a login inside it:
  the user's `~/.claude` mounted (its credential file included), a `claude setup-token` token or an API key in the
  container's environment. Transcripts are keyed by the working directory (`~/.claude/projects/<cwd>/`), so a
  session started at `/app` would not resume from a terminal on the computer, whose path differs; and the
  container's workspace would need the trust of S4 inside the container's own config.
- **Recommendation:** keep the container to the command (ADR 0069 as it stands). Revisit only for an API-key-only
  container, if users ask for it.
- **Confidence:** medium (reasoned from S2, S4, S8; not built)

### Recommendation for HS-280

**Drive the installed binary directly over its stream-json control protocol (candidate B), behind one host seam,
without the Agent SDK.** Spawn `claude --output-format stream-json --verbose --input-format stream-json
--permission-prompt-tool stdio --include-partial-messages --replay-user-messages --include-hook-events` in the
workspace root (`--resume <id>` to resume), with the inherited `CLAUDECODE`/`CLAUDE_CODE_*` variables removed and
nothing else changed in the environment.

- It does everything the SDK did in S1–S8 with no dependency (S10), keeps Claude Code's default system prompt (S1),
  and has no path that reads a credential (S2). It is what the board already does for the review runs.
- The SDK's advantage is a documented, typed API. The cost is a proprietary 0.x package with a 305 MB optional
  binary in every workspace, a minimal default system prompt, and the `sessionStore` credential copy.
- **Risk:** the control protocol is undocumented and can change with Claude Code. Keep the adapter small, check
  `claude_code_version` from `system/init`, pin the message shapes in a recorded-fixture test, and add an opt-in
  live test against the installed binary, like the GPU tests. If the protocol breaks, the fallback is the SDK
  behind the same seam.
- **Terms (F7) are unchanged by this choice;** it does not make the policy question go away. It keeps to the
  letter of "the unmodified Claude Code binary" and needs nothing of the SDK.

### What this changes

**ADR 0069** (accepted; a change needs a new ADR – proposed as ADR 0070):
- *Decision*, "How the board drives Claude Code is decided by a spike": decided as above.
- *Decision*, "the installed, unmodified Claude Code … with the workspace's skills, commands, hooks and permission
  rules": holds only in a **trusted** workspace (S4). The board does not trust a folder for the user. It shows the
  binary's trust warning and tells the user to open the workspace once in Claude Code and accept the trust dialog.
- *Consequences*, "the panel shows Claude Code's estimate": the estimate is cumulative per process (S5).
- *Consequences*, "The board container hosts no session until the spike says what it would need": it stays that way
  (S11).

**Stories:**
- **ST-168** – Start: the spawn line and environment above. A start in an untrusted workspace shows Claude Code's
  warning and the trust hint in the conversation, beside the session (S4). "Claude Code's own errors": a login or key
  error arrives as a `result` with `is_error: true` while the process lives on (S2), so the board ends the session
  itself. Its stderr warnings go into the conversation.
- **ST-169** – "queued" ends on the replayed user message (`--replay-user-messages`, S7). The turn cost is the
  difference of `total_cost_usd` to the previous turn (S5). "covered by your subscription" when `apiKeySource` is
  `none`. A turn can start without a user message, when a background task finishes (S7).
- **ST-170** – Stop is `control_request` `interrupt`. The turn ends with `error_during_execution` /
  `aborted_tools`, a running command is killed, and the answer lists the messages still queued (S7).
- **ST-171** – A session whose turn fails with `is_error: true` on authentication is ended by the board; the
  process does not exit by itself (S2). Background tasks die with the process (S7).
- **ST-172** – "Always allow" applies only the `addRules` suggestion; the rule goes to
  `.claude/settings.local.json` (destination `localSettings`). The label is the suggested rule, often the exact
  command (S6). Read-only commands never ask.
- **ST-173** – no change from the spike. With `--include-hook-events` the board can see the hosted session's own
  hooks.
- **ST-174** – Resume is `--resume <id>` on the binary. "Claude Code no longer has this session" is the binary's "No
  conversation found with session ID" (S8). The terminal resume needs the workspace trusted (S4).
- **ST-161 / ST-165 / `ask`** – the 540-second wait fits under the 600-second ceiling only when the Bash call sets
  `timeout: 600000`, so the command's instruction to the agent must say so. A hosted session also passes
  `BASH_DEFAULT_TIMEOUT_MS=600000`. Without either, the call is moved to the background after 120 s (S9).

### Not verified
- The interactive `claude --resume <id>` past the trust dialog (S8); `claude -p --resume <id>` worked.
- Other platforms: the run was on Linux. macOS keeps the login in the keychain, which the binary reads itself.

## Open questions for the grilling

- Authentication: the user's own login, a `claude setup-token` token, or an API key?
- SDK with the bundled binary, or the user's installed `claude`?
- Should board sessions show up in the terminal picker?
- Must a human wait outlast the server process?
