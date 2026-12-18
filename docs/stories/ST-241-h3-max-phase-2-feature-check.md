---
id: ST-241
title: Guide frames and a continued clip go from the storyboard to the render
type: feature-check
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-233, ST-234, ST-235, ST-236, ST-237, ST-238, ST-239, ST-240]
touches: ["tests/**", "packages/cli/src/**", "packages/providers/src/**"]
labels: [feature:h3-max]
feature: h3-max
status: in-progress
---

## Task
Check what only the finished feature shows (`docs/features/h3-max.md`, FLOW-H3Max): a shot with guide frames and a
chained shot travel through validation, the queue, the generation and the render with no hand edit, and a changed
guide frame makes a new clip. Runs in a temp workspace laid out as `npm run dev:workspace` makes it, with the `comfyui`
provider answered by the tests' stand-in server, without keys and without a GPU.

## Acceptance Criteria

Scenario: A shot with guide frames reaches the render
  Given a fresh sandbox workspace with a music video on comfyui/minimax-h3-max whose AI clip "shot-004" of 5 s names guide frames 2 s and 4 s after its start
  When the stage runner validates the storyboard, adds the keyframes and the clips to the queue, runs the queue and renders the 16:9 format
  Then the clip of "shot-004" was generated in the mode "Multiframe" from its keyframe and both guide frames at the frames 48 and 96
  And the contact sheet card of "shot-004" shows both guide frames with "2.0 s" and "4.0 s"

Scenario: A chained shot continues its predecessor into the render
  Given the same project, whose AI clip "shot-005" of 3 s chains from "shot-004"
  When the stage runner adds the clips to the queue, runs the queue and renders the 16:9 format
  Then the clip of "shot-005" was generated in the mode "Extend (continue a clip)" from the clip of "shot-004" and filed without its first 22 frames
  And the 16:9 render shows "shot-005" from the first frame of its filed clip

Scenario: A changed guide frame makes a new clip
  Given the clips of "shot-004" and "shot-005" were generated
  When the storyboard changes the prompt of guide frame 1 of "shot-004" and the stage runner replaces the keyframes and the clips of both shots and runs the queue
  Then guide frame 1 and the clips of "shot-004" and "shot-005" are generated again and none is reused from the cache

## Out of Scope
- Judging on a real GPU whether a clip reaches its guide frames or joins its predecessor: the real runs of ST-233
  and the art director in production
- Ripple (the spike ST-240 and the feature that follows it)

## Open Questions
- none
