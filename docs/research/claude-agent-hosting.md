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
- Project hooks and allow rules run without a trust dialog in `-p`/SDK mode.
- Not read: default MCP tool timeout, the `--input-format stream-json` schema, Commercial Terms text.

## Spike ST-167 – partial, no session run (2026-12-13)

A marathon worker could not run the spike: it needs live Claude Code sessions under the user's own login, which the
story leaves to the user (`/implement ST-167`). What needs no session was checked against the npm registry; nothing
below comes from a running session, and HS-280 stays open.

### S1 – The Agent SDK's dependency footprint (no session)
- **Statement:** `@anthropic-ai/claude-agent-sdk` 0.3.346 (published 2026-12-11; 363 versions, still 0.x) unpacks to
  5.3 MB, needs Node >= 18.14, and has the peer dependencies `zod` ^4 (the root package already has `zod` ^4.6.7),
  `@anthropic-ai/sdk` >= 0.93 (1.20.0: Apache-2.0, 21 MB unpacked) and `@modelcontextprotocol/sdk` ^1.29 (1.32.2:
  MIT, 4.5 MB). It carries its Claude Code binary as one `optionalDependencies` package per platform; the
  `linux-x64` one unpacks to 305 MB. Its licence field reads `SEE LICENSE IN README.md`, and the README names no
  licence; the platform package says `SEE LICENSE IN LICENSE.md` (not opened, the download is 305 MB). Installed
  Claude Code on the checking machine: 2.1.346.
- **Fit with the runtime:** the npx tarball is not affected (it ships `dist/` and `runtime/`; the workspace's own
  `npm install` installs the runtime's dependencies from the root `package.json`). Every workspace would download the
  ~305 MB bundled binary even when the host points `pathToClaudeCodeExecutable` at the installed one, because
  `npm install --omit=optional` would also drop Remotion's compositor binaries (`@remotion/renderer` 4.0.541 lists
  seven `@remotion/compositor-*` packages as optional). The stream-json candidate (F8) adds no dependency.
- **Open for the user's run:** the licence text of the SDK and of its binary package, and whether it allows
  redistribution as a workspace dependency.
- **Source:** `npm view @anthropic-ai/claude-agent-sdk`, `npm view @anthropic-ai/claude-agent-sdk-linux-x64@0.3.346`,
  `npm view @anthropic-ai/sdk`, `npm view @modelcontextprotocol/sdk`, `node_modules/@remotion/renderer/package.json`
- **Retrieved:** 2026-12-13
- **Confidence:** high for the numbers; the licence is unread

## Open questions for the grilling

- Authentication: the user's own login, a `claude setup-token` token, or an API key?
- SDK with the bundled binary, or the user's installed `claude`?
- Should board sessions show up in the terminal picker?
- Must a human wait outlast the server process?
