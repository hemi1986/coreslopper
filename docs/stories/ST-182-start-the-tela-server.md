---
id: ST-182
title: Start the Tela server from the workspace
type: domain
context: BC-Generation
aggregate: AGG-TelaServer
command: CMD-StartTela
ui: false
priority: must
size: null
risk: null
events: [EVT-TelaStarted, EVT-TelaStartRefused]
depends_on: [ST-179]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want coreslopper to start the Tela server itself with settings that fit my GPU, so that a tela
generation works without me keeping a second server alive by hand.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (coreslopper starts and stops Tela itself). The adapter
talks to `tela serve` over HTTP (ADR 0071 proposed; F1 in `docs/research/tela-local-provider.md`).
`npm run cli -- tela start` starts it; a generation on the tela provider that finds no server at a loopback
`TELA_URL` starts it the same way (ST-185).

- **Settings** from `.env`: `TELA_URL` (default `http://127.0.0.1:8765`), `TELA_API_KEY` (optional; sent with every
  request and given to the server it starts), `TELA_VRAM_BUDGET` (default `auto`: three quarters of the GPU's total memory in whole GB, HS-301; or a size such as
  `12gb`),
  `TELA_BIN` (default `tela` on the `PATH`), `TELA_MODELS` (default `~/.tela/models`),
  `TELA_START_TIMEOUT_MINUTES` (default 20; a whole number from 1 to 120). An invalid value is a configuration error
  before anything starts.
- **One managed server.** The workspace records the server it started (process, URL, start settings) in
  `.cache/tela/server.json` and its log in `.cache/tela/server.log`. A server that already answers at `TELA_URL` is
  used as it is; nothing is started twice (AGG-TelaServer).
- **Loopback only.** A managed server listens on the loopback address of `TELA_URL`. A `TELA_URL` on another host is
  the user's server: it is never started here.
- **Version.** Only a Tela at or above the minimum version coreslopper names is used (HS-288): the first release
  after 0.5.20. The check reads `tela --version` before the start and the server's health answer afterwards.
- **Start settings.** The server starts with the checkpoint, text encoder and LoRA of the model that needs it (the
  default `tela/minimax-h3` reference-to-video model for a bare `tela start`), and with the GPU memory budget. In the
  spike a 16 GB card needed a budget for the reference-to-video model with its LoRA: without one the start ended
  with an out-of-memory error; with `12gb` it was ready
  after 13 minutes and then rendered a 3-second clip in 32 to 48 seconds.
- **Started** means the readiness check answers. Progress is printed while the server loads.

## Acceptance Criteria

Scenario: The server starts with the workspace's settings and is recorded
  Given a workspace with TELA_VRAM_BUDGET "auto" on a GPU with 16 GB, an installed Tela at the minimum version and no server at TELA_URL
  When the user runs tela start
  Then a Tela server answers the readiness check at http://127.0.0.1:8765
  And it was started with the GPU memory budget 12gb
  And .cache/tela/server.json names its process, its URL and its start settings

Scenario: A server that already runs is used and not started again
  Given a Tela server that answers at TELA_URL
  When the user runs tela start
  Then the command reports "Tela already runs at http://127.0.0.1:8765" with its version
  And no second server process exists

Scenario: A Tela that is too old is refused with the update hint
  Given an installed Tela 0.5.20 and a minimum version above it
  When the user runs tela start
  Then the command fails with "Tela 0.5.20 is too old; coreslopper needs" followed by the minimum version and "Update Tela with its installer, then run tela start again."
  And no server process is left running

Scenario: A server that is not ready in time is stopped and its log is shown
  Given TELA_START_TIMEOUT_MINUTES "1" and a Tela server that does not become ready within one minute
  When the user runs tela start
  Then the command fails with "Tela did not become ready within 1 min." followed by the last 20 lines of .cache/tela/server.log
  And the server process it started is stopped

## Out of Scope
- Stopping the server (ST-183) and the GPU handover with ComfyUI (ST-184)
- Installing Tela: a missing binary fails with "Tela is not installed: no \"tela\" on the PATH. Install it as docs/providers.md describes, or set TELA_BIN." (the same configuration check as an invalid setting)
- Starting Tela from the board

## Open Questions
- none
