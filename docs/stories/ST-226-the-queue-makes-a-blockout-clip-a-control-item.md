---
id: ST-226
title: The queue makes the clip of a blockout shot an item with its control video
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-AddQueueItem
ui: false
priority: should
size: null
risk: medium
events: [EVT-QueueItemAdded, EVT-QueueItemReplaced]
depends_on: [ST-224, ST-214]
touches: ["packages/core/src/schema.ts", "packages/cli/src/queue.ts", "packages/cli/src/generate.ts"]
labels: [feature:blockout-control]
feature: blockout-control
status: in-progress
---

## Story
As a stage runner, I want `queue add --kind clip` to build the clip of a blockout shot with its control video, so that
the clip follows the blockout and no keyframe pulls against it.

## Context
Feature `blockout-control`, ADR 0073 decision 4. Rule of CMD-AddQueueItem: the clip of a shot with a blockout is a
`referenceToVideo` item from the shot's character references (state reference, else sheet) and prop references, in
that order – a `textToVideo` item without any – with no keyframe, no plate and no `after: keyframe:<shot>`, the
blockout's length, and `control: { video, type, strength }`: the rendered blockout's depth video for type depth, its grey
preview for type pose (the pose graph finds the poses, ADR 0074), and its strength. A blockout that is not rendered, or not current (AGG-Blockout: file or
characters on screen changed since the render), is refused with the command that renders it. The keyframe item of
the shot is still built for the contact sheet. As for camera shots (ST-214), the `h3` prompt comes in through
`--overrides`.

## Acceptance Criteria

Scenario: A blockout clip carries the depth video of its blockout
  Given the AI clip "shot-004" of 3 seconds plans a blockout with control type "depth" and strength 1, rendered and current
  And the shot shows "mara" in the state "rain" and the prop "lantern"
  When the stage runner adds the clips of "shot-004" to the queue
  Then the item "clip:shot-004" has the operation referenceToVideo with mara's "rain" state reference and the lantern reference and no keyframe
  And its control video is "assets/blockouts/shot-004.depth.mp4" of type "depth" with strength 1, and its length is 73 frames

Scenario: A blockout that is not rendered is refused
  Given the AI clip "shot-004" plans a blockout that was never rendered
  When the stage runner adds the clips of "shot-004" to the queue
  Then nothing is added and the refusal reads "shot-004: render the blockout first (blockout <project> shot-004)"

Scenario: A blockout changed after its render is refused
  Given the blockout of "shot-004" was rendered and its file changed afterwards
  When the stage runner adds the clips of "shot-004" to the queue
  Then nothing is added and the refusal reads "shot-004: the blockout changed since its render (blockout <project> shot-004)"

Scenario: A blockout shot without references is text-to-video with its control video
  Given the AI clip "shot-011" plans a blockout with control type "pose", rendered and current, and shows no character or prop
  When the stage runner adds the clips of "shot-011" to the queue
  Then the item "clip:shot-011" has the operation textToVideo and the control video "assets/blockouts/shot-011.preview.mp4" of type "pose"

## Out of Scope
- Running the item (ST-227)

## Open Questions
- none
