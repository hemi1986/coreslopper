---
id: ST-196
title: A control video steers the motion or the layout of a clip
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
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want a clip to follow the motion or the layout of a control video, so that a dance, a walk or a camera
move I already have decides how the generated clip moves.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). A **Control Video** is an optional input of a
clip generation on a model whose catalog operation says `control: true` (ST-179): the tela H3 video models with the
model set `minimax-h3-controlnet` (the Fun ControlNet-Union patch for depth, pose and canny; F18, F26).

- **Item.** `control: { video, type, strength? }` on a `textToVideo`, `imageToVideo`, `firstLastFrameToVideo` or
  `referenceToVideo` item. `video` is a file of the project that already is a control clip of its `type`: `pose` (a
  skeleton render, as `pose-extract` writes it for a **Pose Track**), `depth` or `canny`. `strength` from 0 to 1,
  default 1.
- **Fit.** Tela crops the control clip to the output's aspect and holds its last frame when it is shorter than the
  clip (F26). `generate` refuses a control clip shorter than half the clip's length.
- **Not together with** a clip edit's canvas or Tela's long-clip windows (F26); and only on INT8 or BF16
  checkpoints, which the catalog's tela H3 models are.
- **Prompt.** The prompt describes the scene and never names the skeleton, the guide or the overlay, not even to
  forbid it (F26); `generate` refuses a prompt of a control item that contains "skeleton", "pose overlay",
  "control video" or "depth map".
- **Cache.** The cache key includes the control clip's content, its type and its strength.
- The spike on Tela 0.5.20 rendered a clip with a control clip and the ControlNet patch over HTTP, sent inside the
  request: the result took the layout of the control clip and the content of the prompt. Loading the patch took
  about ten minutes, the render 38 seconds; the control was an ordinary clip, so a real pose render is verified in
  ST-206.
- Checks before the first call, GPU handover and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A pose clip steers an image-to-video clip
  Given an image-to-video item of 4 seconds on tela/minimax-h3 with a control video of type "pose" and the installed model set "minimax-h3-controlnet"
  When the generation batch runs
  Then Tela gets the control clip inside the request with the ControlNet patch at strength 1
  And the clip is filed and its cache key differs from the same item without the control video

Scenario: A model without control refuses the control video
  Given an image-to-video item with a control video that resolves to comfyui/ltx
  When the generation batch runs
  Then the batch is refused with a message that names the model and says it takes no control video
  And nothing is generated

Scenario: A control clip that is too short is refused
  Given an image-to-video item of 8 seconds with a control video of 3 seconds
  When the generation batch runs
  Then the batch is refused with "The control video is 3 s for an 8 s clip; it must cover at least half of it"
  And nothing is sent to Tela

Scenario: A prompt that names the skeleton is refused
  Given an image-to-video item with a control video whose prompt says "follow the skeleton"
  When the generation batch runs
  Then the batch is refused with "With a control video the prompt describes the scene and never names the skeleton or the guide"
  And nothing is sent to Tela

## Out of Scope
- Making depth or canny clips from footage: only pose clips have a command (`pose-extract`); other control clips
  are files the user brings
- Control videos on ComfyUI workflows
- Control images for stills

## Open Questions
- none
