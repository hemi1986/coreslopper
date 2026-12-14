---
id: ST-184
title: ComfyUI and Tela hand the GPU over before a local generation
type: domain
context: BC-Generation
aggregate: AGG-TelaServer
command: CMD-FreeGpuMemory
ui: false
priority: must
size: null
risk: null
events: [EVT-GpuMemoryFreed]
depends_on: [ST-182]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user with one GPU, I want ComfyUI and Tela to make room for each other before a generation, so that a project
can use both without out-of-memory failures and without me unloading models by hand.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (the provider about to run asks the other to free the
GPU). Both **Local Providers** keep their models in GPU memory between generations; on one card they do not fit
together (spike: the Tela server alone used 12.8 of 16 GB, and a start that found 1.6 GB free ended with an
out-of-memory error before it loaded).

- **GPU Handover** (AGG-TelaServer invariant): before a generation runs on one local provider, the other has freed
  its GPU memory. ComfyUI is asked to unload its models and free its memory; Tela is asked to free (F1 in
  `docs/research/tela-local-provider.md`; spike: the free took 4 seconds and left 15.0 of 16.3 GB free, and the first
  clip after it took three and a half minutes against half a minute warm).
- **Only before a generation.** The handover runs when an item is about to generate on a local provider, never for
  an item that is reused from the generation cache, so a batch that stays on one provider frees nothing.
- **Only when needed.** The other provider is asked only when its server answers. A server that does not answer is
  skipped: nothing is started for a handover.
- **Never under a running generation.** A provider that is generating is not asked. The handover checks every 5
  seconds and waits until it is idle, at most 30 minutes; then it fails the item with the reason.
- **Nothing is stopped.** Freeing stops no server and deletes no result; the freed provider loads its model again
  with its next generation.
- Generations on a cloud provider, `vast` or `mock` hand nothing over.
- `npm run cli -- tela free` frees Tela's GPU memory on request and reports the free memory before and after.
- Each handover is a production event (`gpu-memory-freed`, with the provider that freed and the reason).

## Acceptance Criteria

Scenario: ComfyUI frees its GPU memory before a generation on tela
  Given a ComfyUI server that answers and is idle, and an item that resolves to the tela provider
  When the GPU handover runs for the item
  Then ComfyUI was asked to unload its models and free its memory before Tela got the request
  And a gpu-memory-freed event names comfyui and the reason "handover"

Scenario: Tela frees its GPU memory before a generation on comfyui
  Given a Tela server that answers and is idle, and an item that resolves to the comfyui provider
  When the GPU handover runs for the item
  Then Tela was asked to free before ComfyUI got the prompt
  And the Tela server keeps running

Scenario: A server that does not answer is skipped
  Given no Tela server at TELA_URL and an item that resolves to the comfyui provider
  When the GPU handover runs for the item
  Then no Tela server is started
  And the item is generated on ComfyUI

Scenario: The handover waits while the other provider generates
  Given a ComfyUI server with a running prompt and an item that resolves to the tela provider
  When the GPU handover runs for the item
  Then ComfyUI is not asked to free while the prompt runs
  And the item is generated on Tela after the prompt finished and ComfyUI freed its memory

## Out of Scope
- A second GPU or a split of one GPU between the two servers
- Freeing after a failed Tela generation (ST-197)
- ComfyUI's own restart policy (ST-039)

## Open Questions
- none
