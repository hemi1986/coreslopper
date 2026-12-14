---
id: ST-190
title: Stills and image edits run on the tela provider
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: must
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want keyframes and image edits of a project whose image model is a tela model to be generated on
Tela, so that Ideogram 4.6 and MiniMax H3 Image run on my GPU without ComfyUI workflows.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). `generateImage` and `editImage` on
`tela/ideogram-4.6` (default) and `tela/minimax-h3-image` (ST-179).

- **Request.** Stills are generated in one request that returns the image (F1, F23 in `tela-local-provider.md`; the
  spike read it from `data[0].b64_json`). The adapter must not give up while the server loads a model: the first
  still after a model change took six to seven and a half minutes in the spike, the render itself 12 to 42 seconds.
- **Edit.** The first reference is the image to edit and sets the output size; further references are named in the
  prompt by position ("the woman from the second image"). Ideogram keeps the pixels it does not change (Tela's
  `snapback`) while the output size equals the first reference; `params.snapback: off` asks for a global restyle or
  a fusion of several references and then needs an explicit size (F7 in `h3-ideogram-prompting.md`).
- **Ideogram's limits** (F3, F4, F7): no negative prompt and no guidance scale above 1; both sides multiples of 32,
  between 256 and 4096, aspect at most 6:1. A violation is refused before any call.
- **Size.** From the master format's aspect and the catalog entry's megapixels.
- **What stays on ComfyUI.** `character_sheet` and `background_removal` have no tela model and fall back to the
  local default; the **GPU Handover** (ST-184) runs between the two.
- **Tela version.** Tela 0.5.20 does not know the Ideogram 4.6 checkpoint (HS-288); the model needs the minimum
  version ST-182 names. Until that release is installed on a real machine the tests run against a fake Tela server,
  and MiniMax H3 Image is the still model the spike ran on a real one.
- **Licence.** The Ideogram 4.6 files are under the Ideogram 4.6 Non-Commercial licence, as for the ComfyUI Ideogram
  models (ST-151); `tela install` names it (ST-180).
- Everything else – uploads inside the request, checks before the first call, cost 0 – is as in ST-185.

## Acceptance Criteria

Scenario: A keyframe is generated on Ideogram 4.6 through Tela
  Given a project with model_choice.image tela/ideogram-4.6, a ready Tela server, the installed model set "ideogram-4.6" and a keyframe item for a 16:9 master
  When the generation batch runs
  Then Tela is asked for one image on the Ideogram 4.6 checkpoint at a 16:9 size whose sides are multiples of 32
  And the image is filed at the item's out path at no cost

Scenario: An edit keeps the size of the image it edits
  Given an image-edit item on tela/ideogram-4.6 whose first reference is 1344x768 and whose second is a character reference
  When the generation batch runs
  Then Tela gets both references inside the request and is asked for 1344x768
  And the result is filed as a 1344x768 image

Scenario: A negative prompt is refused on Ideogram
  Given a keyframe item on tela/ideogram-4.6 with a negative prompt
  When the generation batch runs
  Then the batch is refused with "Ideogram 4.6 takes no negative prompt: describe what should be in the picture"
  And nothing is sent to Tela

Scenario: A character sheet of a tela image project runs on the local default
  Given a project with model_choice.image tela/ideogram-4.6 and a character-sheet item
  When the generation batch runs
  Then the character sheet is generated on the comfyui provider
  And Tela was asked to free its GPU memory before it

## Out of Scope
- Character sheets and background removal on Tela
- Ideogram's Magic Prompt: Tela's Ideogram guide names no such switch; the prompt goes to the model as written
- Masked edits and face fixes of a still (ST-198)

## Open Questions
- none
