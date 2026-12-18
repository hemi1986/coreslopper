---
id: ST-236
title: An item with guide frames runs on MiniMax H3 Max in the Multiframe mode
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: medium
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-233, ST-235]
touches: ["packages/core/src/schema.ts", "packages/core/src/h3.ts", "packages/providers/src/**", "packages/cli/src/generate.ts", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Story
As a queue run, I want an item with guide frames to run in the Max workflow's Multiframe mode, so that the clip
starts on its keyframe and reaches every guide frame at its second.

## Context
Feature `h3-max`, FLOW-H3Max. Rule of CMD-RunGenerationBatch: an item with `guideFrames` – the shape CMD-AddQueueItem gives the clip item, ST-235 – runs
on a MiniMax H3 Max model (`h3Max` in the catalog) in the mode Multiframe – the keyframe is the guide at frame 0,
each guide frame the guide at `round(atSeconds × 24)` (the adapter and its tags `cs:guide_<n>`, `cs:guide_at_<n>`
are ST-233's). Multiframe runs the reference model, so the item takes the reference form of the H3 prompt whatever
form its catalog operation names: the keyframe is `<Picture 1>`, guide frame n `<Picture n+1>`, each defined under
`pictures` (ST-208). Any other model refuses the item; nothing switches models. A guide frame whose frame lies
beyond the clip's last frame is refused. The cache key includes every guide frame's content and second.

## Acceptance Criteria

Scenario: An item with guide frames runs in the Multiframe mode
  Given an imageToVideo item "clip:shot-004" of 5 s on comfyui/minimax-h3-max with guide frames at 2 s and 4 s and an H3 prompt of the reference form that defines <Picture 1> to <Picture 3>
  When the generation batch runs
  Then the graph h3-max runs the mode "Multiframe" with 124 frames, the keyframe as the guide at frame 0 and the guide frames at the frames 48 and 96
  And the clip is filed

Scenario: A model without the Multiframe mode refuses the item
  Given an imageToVideo item "clip:shot-004" with one guide frame whose model resolves to comfyui/minimax-h3-pika
  When the generation batch runs
  Then the batch is refused with "clip:shot-004: comfyui/minimax-h3-pika takes no guide frames; pick a MiniMax H3 Max model"

Scenario: A guide frame beyond the clip is refused
  Given an imageToVideo item "clip:shot-004" of 3 s on comfyui/minimax-h3-max with a guide frame at 3.5 s
  When the generation batch runs
  Then the batch is refused with "clip:shot-004: guide frame 1 at 3.5 s lies beyond the clip's 73 frames"

Scenario: A changed guide frame is a new generation
  Given the item "clip:shot-004" with a guide frame at 2 s was generated and cached
  When the generation batch runs it again with another image as that guide frame, and once more with the guide frame at 2.5 s
  Then neither run reuses the cached clip

## Out of Scope
- Guide frames on plain MiniMax H3, Pika H3 Flex, `vast` or a cloud model
- Guide frames together with a control video, a camera shot or a chained clip (AGG-Storyboard refuses them, ST-234)

## Open Questions
- none
