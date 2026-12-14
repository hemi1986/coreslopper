---
id: ST-197
title: The queue run retries a failed tela item after a free and stops when Tela is not usable
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-RunQueue
ui: false
priority: must
size: null
risk: null
events: [EVT-AttemptGenerated, EVT-AttemptGenerationFailed, EVT-QueueRunStopped]
depends_on: [ST-184, ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want the queue run to recover from a failed Tela generation by itself and to stop cleanly when Tela
cannot be used, so that one out-of-memory failure does not end a night's run and no attempt is lost to a server
that is down.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (CMD-RunQueue rule on `tela`; POL-FreeTelaOnFailure).

- **One retry after a free.** A tela item whose generation fails – the server reports an error for the job, or the
  job ends without a result – is tried once more after Tela freed its GPU memory (ST-184). The second failure is the
  item's failed attempt, with the server's error message.
- **Never a ComfyUI restart.** `COMFYUI_RESTART_COMMAND` and POL-RestartComfyUIOnFailure are for the comfyui
  provider only; a failed tela item restarts nothing.
- **Not usable → pending and stop.** When the Tela server does not answer and cannot be started (a remote
  `TELA_URL`, a missing binary, a start that timed out), or its version is below the minimum, the item goes back to
  pending and the run stops, like a budget or configuration error. It spends none of the item's attempts. The stop
  message names what to do: "Tela does not answer at <TELA_URL>. Run: npm run cli -- tela start" or the update hint
  of ST-182.
- **A missing model set** stops the run the same way with the install command of ST-185.
- A validation error of the item (a refused batch) marks the item as error, as for every provider.
- When a queue run gives up on a running tela generation (the run is stopped or times out), the job is deleted on
  the server and the next request waits for an idle server, as in ST-185 (HS-299).

## Acceptance Criteria

Scenario: A failed tela item succeeds on the retry after a free
  Given a queue run generating a tela item whose first generation fails with an out-of-memory error of the server
  When the queue run handles the failure
  Then Tela is asked to free its GPU memory and the item is generated once more
  And the second generation's result is the item's attempt

Scenario: The second failure is the item's failed attempt and restarts nothing
  Given COMFYUI_RESTART_COMMAND is set and a tela item whose generation fails twice
  When the queue run handles the failures
  Then the item's attempt is recorded as failed with the server's error message
  And the restart command is not run

Scenario: An unreachable Tela puts the item back and stops the run
  Given a queue run with a tela item and a remote TELA_URL that does not answer
  When the queue run reaches the item
  Then the item is pending again with its attempt count unchanged
  And the queue run stops with "Tela does not answer at" followed by the URL and "Run: npm run cli -- tela start"

Scenario: A Tela that is too old stops the run with the update hint
  Given a queue run with a tela item and a Tela server below the minimum version
  When the queue run reaches the item
  Then the item is pending again with its attempt count unchanged
  And the queue run stops with the message that names the server's version, the minimum version and "Update Tela with its installer"

## Out of Scope
- Restarting the Tela server after a failure: a free is enough for an out-of-memory failure; a server that died is
  started again by the next generation (ST-185)
- Falling back to ComfyUI or a cloud provider for a failed tela item

## Open Questions
- none
