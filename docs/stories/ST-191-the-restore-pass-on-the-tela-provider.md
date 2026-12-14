---
id: ST-191
title: A tela clip gets the restore pass only on request, upscaled by RelayVSR
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want to ask for an upscaled version of a tela clip when a shot needs the full master size, so that I
can render fast at half size and still deliver a sharp clip, without an upscaler running on every clip.

## Context
Feature `tela-provider`. The user decided on 2026-11-29 that the **Restore Pass** should not run by default (odd
side effects of SeedVR2) and confirmed on 2026-12-14 that it stays opt-in on Tela.

- **On request only.** A clip on the tela provider gets the restore pass only when its item says
  `params.restore: upscale`. Without it nothing runs after the clip, whatever `params.quality` says. (The ComfyUI
  rule – a final local clip is restored unless `params.seedvr2` is off – does not change here.)
- **What runs.** `upscaleVideo` on the project's `video_upscale` model: `tela/relayvsr` by default on tela
  (Comfy-Org/RelayVSR, Apache-2.0; HS-298), `tela/seedvr2` or the ComfyUI SeedVR2 model when the model choice names
  one. It is a generation of its own with its own cache key and manifest line (EVT-ClipRestored).
- **Upscale.** The clip is rendered at half the master's width and height (both multiples of 32) and scaled by 2 to
  the master. Tela's upscalers scale by 2 or 4; a same-size `restore` is not offered on tela.
- **Result.** `<clip>_upscaled.mp4` next to the clip, with the clip's audio; the clip itself stays unchanged.
- `params.seedvr2` is the ComfyUI switch of the restore pass; on a tela item it is refused with the hint to use
  `params.restore`.
- **Over HTTP where the server takes it.** In the spike a server that was started with a LoRA refused an upscale of
  an existing clip ("relayvsr: --lora is not supported"). There the adapter runs `tela render` with the upscaler on
  the same machine after the server freed its GPU memory (spike: 69 s for a 3-second clip to 1984x1088); a remote
  server that refuses fails the restore pass with that reason, and the clip itself stays filed (HS-289).
- **Only a local model.** A `video_upscale` that resolves to a cloud provider is refused, as today.
- Checks before the first call, uploads inside the request, GPU handover and cost 0 are as in ST-185; the model set
  `relayvsr` must be installed.

## Acceptance Criteria

Scenario: A tela clip that asks for it is rendered at half size and upscaled to the master
  Given a project with model_choice.video tela/minimax-h3, a 1920x1088 master and an image-to-video item with params.restore "upscale"
  When the generation batch runs
  Then the clip is generated at 960x544 and upscaled by 2 on tela/relayvsr
  And <clip>_upscaled.mp4 is 1920x1088 and carries the clip's audio
  And the manifest has one line for the clip and one for the restore pass

Scenario: Without the request no restore pass runs
  Given a project with model_choice.video tela/minimax-h3 and an image-to-video item with params.quality "final" and no params.restore
  When the generation batch runs
  Then only the clip is generated
  And no <clip>_upscaled.mp4 exists

Scenario: A same-size restore is refused on tela
  Given an image-to-video item on the tela provider with params.restore "restore"
  When the generation batch runs
  Then the batch is refused with "tela upscales by 2 only: use params.restore \"upscale\""
  And nothing is sent to Tela

Scenario: A missing upscaler model set is named
  Given an item on the tela provider with params.restore "upscale" and a Tela model folder without the RelayVSR files
  When the generation batch runs
  Then the batch fails with "The model set \"relayvsr\" is not installed" followed by the missing files and "Run: npm run cli -- tela install relayvsr"
  And the clip is not generated

## Out of Scope
- Making the restore pass opt-in on the comfyui provider
- Upscaling by 4, and upscaling stills
- Tela's latent upscaler: no source for its model file is documented (F13)

## Open Questions
- none
