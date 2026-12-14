---
id: ST-183
title: Stop the Tela server the workspace started
type: domain
context: BC-Generation
aggregate: AGG-TelaServer
command: CMD-StopTela
ui: false
priority: must
size: null
risk: null
events: [EVT-TelaStopped]
depends_on: [ST-182]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want to stop the Tela server coreslopper started, so that its memory is free for other work, without
risking a Tela server I run myself.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14. `npm run cli -- tela stop` ends the managed server of
ST-182.

- **Only the managed one.** The workspace stops the server recorded in `.cache/tela/server.json` and no other
  (AGG-TelaServer). A server at `TELA_URL` that the workspace did not start is left running and named as the user's.
- **A stale record.** A record whose process is gone, or whose process is no Tela server any more, is removed
  without stopping anything.
- **A running generation** on the server fails as unreachable; the queue run puts its item back to pending and
  stops (ST-197). The command says how many generations were running or waiting.
- The stop is a production event (`tela-stopped`) like a ComfyUI restart.

## Acceptance Criteria

Scenario: The managed server is stopped and its record removed
  Given a Tela server the workspace started
  When the user runs tela stop
  Then no Tela server answers at TELA_URL
  And .cache/tela/server.json is gone
  And the command reports "Tela stopped."

Scenario: A server the user started is left running
  Given a Tela server at TELA_URL that the workspace did not start
  When the user runs tela stop
  Then the server still answers at TELA_URL
  And the command reports "The Tela server at http://127.0.0.1:8765 was not started by this workspace; it keeps running."

Scenario: A stale record stops nothing
  Given a record in .cache/tela/server.json whose process no longer exists
  When the user runs tela stop
  Then the record is removed
  And the command reports "No Tela server is running."

Scenario: Stopping names the generations it interrupts
  Given a managed Tela server with one generation running and two waiting
  When the user runs tela stop
  Then the server is stopped
  And the command reports "Stopped with 1 generation running and 2 waiting; their queue items go back to pending."

## Out of Scope
- Stopping Tela automatically when it is idle: it costs nothing while it runs, and the GPU handover frees its memory (ST-184)
- A Stop button in the board

## Open Questions
- none
