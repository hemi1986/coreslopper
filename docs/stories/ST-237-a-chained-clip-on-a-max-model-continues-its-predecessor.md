---
id: ST-237
title: A chained clip on a MiniMax H3 Max model continues the clip it chains from
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: medium
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-233]
touches: ["packages/core/src/schema.ts", "packages/cli/src/queue.ts", "packages/cli/src/generate.ts", "packages/providers/src/**", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Story
As a queue run, I want a chained clip on a Max model to continue the clip it chains from, so that motion and sound
run on across the cut instead of restarting from one still frame.

## Context
Feature `h3-max`, FLOW-H3Max; the glossary's **Frame Chaining**. Today the queue run extracts the last frame of the
clip a chained item chains from (`chainFrom`) and the item runs as image-to-video from it. Rule of
CMD-RunGenerationBatch: on a MiniMax H3 Max model (`h3Max`) the item runs the mode Extend (continue a clip) instead
(the adapter and `cs:extend_video` are ST-233's) – the filed clip it chains from is the video, its last 22 frames
and their sound start the new clip. The clip is generated at the shortest H3 length (17n+5 frames) that holds its
own length after those 22 frames, and the 22 frames are cut off before it is filed, so the filed clip starts on the
frame after its predecessor's last and keeps its sound from there. Any other model chains from the last frame as
before, and so does a clip whose length plus 22 frames exceeds the model's `maxDuration`; that fallback is logged.
The cache key includes the content of the clip it continues. The shot's clip in-point stays the agent's and is not
changed.

Cutting the overlap off before filing, instead of skipping it with the clip in-point, is a recommendation, not
reviewed by the user (delegated).

## Acceptance Criteria

Scenario: A chained clip on a Max model continues its predecessor
  Given the item "clip:shot-005" of 3 s on comfyui/minimax-h3-max chains from "clip:shot-004", whose clip is filed
  When the generation batch runs
  Then the graph h3-max runs the mode "Extend (continue a clip)" with "assets/clips/shot-004.mp4" as its video and 107 frames
  And the filed clip of "shot-005" has 85 frames and starts on frame 23 of the generated clip, with its sound from there

Scenario: Another model chains from the last frame as before
  Given the item "clip:shot-005" chains from "clip:shot-004" and its model resolves to comfyui/minimax-h3-pika
  When the generation batch runs
  Then the item runs as image-to-video from "assets/keyframes/chain/shot-005-start.png" and nothing is cut off

Scenario: A clip too long to extend chains from the last frame
  Given the item "clip:shot-005" of 9.5 s on comfyui/minimax-h3-max, whose longest clip is 10 s, chains from "clip:shot-004"
  When the generation batch runs
  Then the item runs as image-to-video from "assets/keyframes/chain/shot-005-start.png"
  And the log says "clip:shot-005: 9.5 s plus the 22 frames of Extend exceed 10 s; chained from the last frame"

Scenario: A replaced predecessor is a new generation
  Given the item "clip:shot-005" was generated as a continuation of "clip:shot-004" and cached
  When a new attempt of "clip:shot-004" is filed and the generation batch runs "clip:shot-005" again
  Then the cached clip is not reused

## Out of Scope
- One shot made of several generations (user, 2026-12-18: a long take is planned as chained shots)
- Extend on `vast` or a cloud model
- A switch for *Extend: keep the clip's sound*: it stays on

## Open Questions
- none
