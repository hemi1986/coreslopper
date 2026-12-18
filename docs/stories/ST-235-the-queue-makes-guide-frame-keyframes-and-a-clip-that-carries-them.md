---
id: ST-235
title: The queue makes a keyframe item per guide frame and a clip item that carries them
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-AddQueueItem
ui: false
priority: should
size: null
risk: medium
events: [EVT-QueueItemAdded, EVT-QueueItemReplaced]
depends_on: [ST-234]
touches: ["packages/core/src/schema.ts", "packages/cli/src/queue.ts", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Story
As a stage runner, I want `queue add` to build the guide frames of a shot as keyframe items and to hand them to the
shot's clip item, so that every guide frame is generated, judged and filed like a keyframe before the clip uses it.

## Context
Feature `h3-max`, FLOW-H3Max. Rule of CMD-AddQueueItem: with `--kind keyframe` a shot with guide frames gets, besides
its keyframe item, one item per guide frame – `keyframe:<shot>:guide-<n>`, an `editImage` of the shot's keyframe with
the guide frame's prompt, the keyframe as its first reference and the shot's character references (state reference,
else sheet) and prop references after it, no plate, filed as `assets/keyframes/<shot>.guide-<n>.png`, waiting for
`keyframe:<shot>`. With `--kind clip` the clip item is built as today and also carries
`guideFrames: [{ image, atSeconds }]` and waits for every guide frame item; `atSeconds` is the guide frame's seconds
after the shot's start (AGG-Storyboard, ST-234) plus the shot's clip in-point. Guide frames are numbered from 1 in
the storyboard's order.

The item shape is a recommendation, not reviewed by the user (delegated).

## Acceptance Criteria

Scenario: A guide frame becomes an edit of the shot's keyframe
  Given the AI clip "shot-004" shows "mara" in the state "rain" and names guide frames 2 s and 4 s after its start
  When the stage runner adds the keyframes of "shot-004" to the queue
  Then the queue holds "keyframe:shot-004", "keyframe:shot-004:guide-1" and "keyframe:shot-004:guide-2"
  And "keyframe:shot-004:guide-1" is an editImage with the prompt of guide frame 1, the references "assets/keyframes/shot-004.png" and mara's "rain" state reference in that order, the out path "assets/keyframes/shot-004.guide-1.png", and it waits for "keyframe:shot-004"

Scenario: The clip item carries its guide frames
  Given the AI clip "shot-004" names guide frames 2 s and 4 s after its start
  When the stage runner adds the clips of "shot-004" to the queue
  Then "clip:shot-004" is an imageToVideo item from "assets/keyframes/shot-004.png" with the guide frames "assets/keyframes/shot-004.guide-1.png" at 2 s and "assets/keyframes/shot-004.guide-2.png" at 4 s
  And it waits for "keyframe:shot-004", "keyframe:shot-004:guide-1" and "keyframe:shot-004:guide-2"

Scenario: A clip in-point shifts the guide frames
  Given the AI clip "shot-004" has the clip in-point 0.5 s and names a guide frame 2 s after its start
  When the stage runner adds the clips of "shot-004" to the queue
  Then the guide frame of "clip:shot-004" lies at 2.5 s

Scenario: A shot without guide frames is built as before
  Given the AI clip "shot-006" names no guide frames
  When the stage runner adds the keyframes and the clips of "shot-006" to the queue
  Then the queue holds "keyframe:shot-006" and "clip:shot-006" only, and "clip:shot-006" carries no guide frames

## Out of Scope
- Running the items (ST-236)
- Removing the item of a guide frame the storyboard no longer names: `queue drop` as for any stale item

## Open Questions
- none
