---
id: ST-227
title: An item with a control video runs on plain MiniMax H3 with the Fun ControlNet patch
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: medium
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-225, ST-226]
touches: ["packages/core/src/schema.ts", "packages/core/src/h3.ts", "packages/providers/src/**", "packages/cli/src/generate.ts"]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/h3-controlnet-blockout.md, docs/research/tela-local-provider.md]
status: in-progress
---

## Story
As a queue run, I want an item with a control video to run on the H3 graphs with the Fun ControlNet patch, so that
the clip takes the blockout's layout, moves and camera.

## Context
Feature `blockout-control`, ADR 0073 decision 5. A batch item gets the optional field `control: { video, type,
strength }` – `type` depth or pose, `strength` 0 to 1.5, default 1 – on `referenceToVideo` and `textToVideo`.
Rules of CMD-RunGenerationBatch: it runs on plain MiniMax H3 (local `comfyui/minimax-h3` or `vast`) with the control
graphs of ST-225 – the depth graph for type depth, the pose graph (SDPose over the preview) for type pose – 20 steps
without turbo; a Pika model switches to plain H3 of its provider; any other model refuses
it naming the model. The prompt never names the control – a prompt with "mannequin", "grey figure", "depth map",
"skeleton", "pose overlay" or "control video" is refused (F26 of `docs/research/tela-local-provider.md`). The cache
key includes the control video's content, type and strength. On the mock provider the item completes as any other.
Checks run before the first call.

## Acceptance Criteria

Scenario: A reference-to-video item runs with its control video
  Given a referenceToVideo item of 73 frames on comfyui/minimax-h3 with a depth control video at strength 1
  When the generation batch runs
  Then the graph h3-ref2va-control gets the control video and strength 1, with 20 steps and no turbo LoRA
  And the clip is filed and its cache key differs from the same item with strength 1.2

Scenario: A model without control refuses the item
  Given a referenceToVideo item with a control video that resolves to comfyui/ltx
  When the generation batch runs
  Then the batch is refused with "clip:shot-004: comfyui/ltx takes no control video"

Scenario: A prompt that names the control is refused
  Given an item with a control video whose prompt says "two grey mannequins walk"
  When the generation batch runs
  Then the batch is refused with "clip:shot-004: the prompt names the control (mannequin); describe the scene instead"

Scenario: A Pika model switches to plain H3
  Given a referenceToVideo item with a control video whose model choice is the Pika H3 Flex model on comfyui
  When the generation batch runs
  Then the item runs on comfyui/minimax-h3 with the control graph and the switch is logged

## Out of Scope
- Turbo with a control video; a control video on image-to-video or first-and-last-frame items

## Open Questions
- none
