---
id: ST-214
title: The queue makes a camera-shot clip a reference-to-video item without a keyframe
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-AddQueueItem
ui: false
priority: should
size: null
risk: null
events: [EVT-QueueItemAdded, EVT-QueueItemReplaced]
depends_on: [ST-212]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: ready-for-human-review
---

## Story
As a stage runner, I want `queue add --kind clip` to build the item of a camera-shot clip the way the shot library
renders it, so that the camera move is not lost to a keyframe or a too-short clip.

## Context
Feature `h3-camera-shots`, ADR 0072 decisions 1 and 3. Rule of CMD-AddQueueItem: the clip of a shot with a camera
shot is a `referenceToVideo` item from the shot's character references (each character's state reference, else its
sheet) and prop references, in that order – no keyframe, no plate, no `after: keyframe:<shot>` – carrying
`cameraShot`, with the clip length of the shot library (124 frames = 5.17 s, 192 frames = 8 s at 24 fps) unless the
shot plans a longer clip in `motion.props.clipSeconds`. A shot without any character or prop reference becomes a
`textToVideo` item. The keyframe item of the shot is still built for the contact sheet. The `h3` prompt comes in
through `--overrides`, as for every plain H3 item (`h3.md`, ST-218).

## Acceptance Criteria

Scenario: A camera-shot clip is reference-to-video from the character references
  Given the AI clip "shot-004" names the camera shot "dolly-zoom", the character "mara" in the state "rain" and the prop "lantern"
  When the stage runner adds the clips of "shot-004" to the queue
  Then the item "clip:shot-004" has the operation referenceToVideo and the camera shot "dolly-zoom"
  And its references are mara's "rain" state reference and the lantern reference, in that order, with no keyframe
  And its length is 5.17 seconds

Scenario: A three-phase camera shot gets 192 frames
  Given the AI clip "shot-006" names the camera shot "yoyo-zoom" and the character "mara"
  When the stage runner adds the clips of "shot-006" to the queue
  Then the item "clip:shot-006" is 8 seconds long

Scenario: A planned clip shorter than the camera shot is refused
  Given the AI clip "shot-004" names the camera shot "dolly-zoom" and plans a clip of 3 seconds
  When the stage runner adds the clips of "shot-004" to the queue
  Then nothing is added and the refusal reads "shot-004: the camera shot dolly-zoom needs a clip of at least 5.17 s"

Scenario: A camera shot without references is text-to-video
  Given the AI clip "shot-011" names the camera shot "aerial-pullback" and no character or prop
  When the stage runner adds the clips of "shot-011" to the queue
  Then the item "clip:shot-011" has the operation textToVideo, the camera shot "aerial-pullback" and no references

## Out of Scope
- The render settings and the model switch (ST-215)

## Open Questions
- none
