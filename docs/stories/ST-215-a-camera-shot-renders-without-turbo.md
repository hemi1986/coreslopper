---
id: ST-215
title: A camera-shot item renders on plain MiniMax H3 without the turbo LoRA
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-211]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
sources: [https://github.com/loopforge0/minimaxh3-shots-skills]
status: ready-for-human-review
---

## Story
As a queue run, I want an item with a camera shot to run with the settings the shot library measured, so that the
camera actually moves.

## Context
Feature `h3-camera-shots`, ADR 0072 decisions 2 and 4. A batch item gets the optional field `cameraShot` (a slug of
the catalog, ST-211). Rule of CMD-RunGenerationBatch: a camera-shot item runs on plain MiniMax H3 – local
`comfyui/minimax-h3` or `vast` – without the turbo LoRA, 20 steps with `res_multistep`/`simple`, the reference images
at `ref_image_size: max`, and at least the camera shot's length (124 or 192 frames). The H3 graphs in
`comfyui/workflows/` and `comfyui/vast/` get tags for the turbo LoRA, the steps and the reference size, so the same
graphs serve both (README tag table); their default stays the fast one. A Pika model switches to the plain H3 model
of its provider and says so in the log, until the bench of ST-219 shows the camera shot works on Pika. Any other
model refuses the item before any call, as does an H3 prompt whose summary asks for `keyframe completion` (it
suppresses camera motion). The cache key includes the camera shot, so a fast clip of the same prompt is not reused.
`generate --dry-run` prints model, steps, turbo and frames per item.

## Acceptance Criteria

Scenario: A camera-shot clip runs 20 steps without turbo at full reference size
  Given a reference-to-video item with the camera shot "dolly-zoom" on the model "comfyui/minimax-h3"
  When the queue run generates the batch
  Then the workflow is sent with the turbo LoRA off, 20 steps, "ref_image_size" "max" and 124 frames
  And the clip is filed

Scenario: A Pika model switches to plain MiniMax H3
  Given a reference-to-video item with the camera shot "orbit-360" whose model resolves to "comfyui/minimax-h3-pika"
  When the queue run generates the batch
  Then the item runs on "comfyui/minimax-h3"
  And the log reads "camera shot orbit-360: minimax-h3-pika → minimax-h3 (Pika is not benched for camera shots)"

Scenario: Another video model refuses a camera-shot item
  Given a reference-to-video item with the camera shot "whip-pan" whose model resolves to "fal/kling-4"
  When the queue run generates the batch
  Then the batch is refused before any call with "camera shot whip-pan runs on plain MiniMax H3 (comfyui/minimax-h3, vast/minimax-h3), not fal/kling-4"

Scenario: Keyframe completion is refused for a camera shot
  Given an item with the camera shot "crane-rise" whose H3 prompt summary has the task "keyframe completion"
  When the queue run generates the batch
  Then the batch is refused before any call with "camera shot crane-rise: keyframe completion suppresses the camera move; use reference generation"

## Out of Scope
- Ramping a crash zoom (ST-216)
- Lip-sync and first-and-last-frame items: they take no camera shot

## Open Questions
- none
