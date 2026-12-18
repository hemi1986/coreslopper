---
id: ST-242
title: A camera shot benched on Pika runs on Pika
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: could
size: null
risk: medium
touches: [packages/core/src/camera-shots.ts, packages/cli/src/generate.ts, docs/domain/events.yaml, tests/**]
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-215, ST-219]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
sources: [docs/research/h3-camera-shots-on-pika.md]
status: in-progress
---

## Story
As a queue run, I want a camera-shot item on Pika to stay on Pika for the shots the bench passed, so that these
shots render in about a third of the time.

## Context
Feature `h3-camera-shots`, ADR 0072 decision 4. The bench of ST-219 showed `crash-zoom-in`, `whip-pan`, `orbit-360`,
`dutch-angle` and `aerial-pullback` reading as the intended shot on Pika H3 Flex reference-to-video as its graph
ships (about 600 s against 1500–2200 s on plain H3). The camera-shot catalog marks these five as benched on Pika.
Rule of CMD-RunGenerationBatch: a camera-shot item of a benched shot whose model resolves to a Pika model and that
gives a Flex prompt runs on that Pika model with the graph's own LoRA, sampler and steps, and at least the camera
shot's length. An `h3` or plain prompt is written for plain MiniMax H3 (the queue builds a plain one from the
storyboard), so such an item switches there and the log says why.
A shot the catalog does not mark keeps switching to the plain MiniMax H3 model of the provider (ST-215); with a Flex
prompt, which plain H3 cannot take, it is refused before any call. The Max graph keeps switching (ST-232). ST-242
supersedes ST-215's scenario "A Pika model switches to plain MiniMax H3": its `orbit-360` is now benched, so the
log gives another reason.
The decisions to key the lift on the prompt form and to refuse an unbenched shot's Flex prompt were delegated and are
not reviewed by the user.

## Acceptance Criteria

Scenario: A benched camera shot with a Flex prompt runs on Pika
  Given a reference-to-video item with the camera shot "orbit-360" and a Flex prompt whose model resolves to "comfyui/minimax-h3-pika"
  When the queue run generates the batch
  Then the item runs on "comfyui/minimax-h3-pika" with the graph's own LoRA, sampler and steps and 124 frames
  And the clip is filed

Scenario: A camera shot without a Pika bench still switches to plain MiniMax H3
  Given a reference-to-video item with the camera shot "dolly-zoom" and an H3 prompt whose model resolves to "comfyui/minimax-h3-pika"
  When the queue run generates the batch
  Then the item runs on "comfyui/minimax-h3"
  And the log reads "camera shot dolly-zoom: minimax-h3-pika → minimax-h3 (Pika is not benched for dolly-zoom)"

Scenario: An H3 prompt keeps a benched camera shot on plain MiniMax H3
  Given a reference-to-video item with the camera shot "whip-pan" and an H3 prompt whose model resolves to "comfyui/minimax-h3-pika"
  When the queue run generates the batch
  Then the item runs on "comfyui/minimax-h3"
  And the log reads "camera shot whip-pan: minimax-h3-pika → minimax-h3 (an h3 prompt runs on plain MiniMax H3)"

Scenario: A Flex prompt for a camera shot without a Pika bench is refused
  Given a reference-to-video item with the camera shot "dolly-zoom" and a Flex prompt whose model resolves to "comfyui/minimax-h3-pika"
  When the queue run generates the batch
  Then the batch is refused before any call with "camera shot dolly-zoom is not benched on Pika: give an "h3" prompt, it runs on plain MiniMax H3"

## Out of Scope
- The ai-clips skill writing a Flex prompt for a benched shot on Pika (a chore after this story)
- Benching further camera shots on Pika, or any shot on the Max graph
- Changing the Pika LoRA or its sampler

## Open Questions
- none
