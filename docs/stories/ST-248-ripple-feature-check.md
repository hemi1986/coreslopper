---
id: ST-248
title: An edited frame ripples through a clip into the render
type: feature-check
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-244, ST-245, ST-246, ST-247]
labels: [feature:ripple]
feature: ripple
status: ready
touches: [tests/**, docs/features/ripple.md]
---

## Context
Closing story of feature `ripple` (`docs/features/ripple.md`): what only the finished feature shows. Its criteria are
product decisions, made under the user's blanket go of 2026-12-19 and not reviewed by the user (delegated).

## Task
Check in a sandbox workspace on `comfyui/minimax-h3-max`, with the provider answered by the tests' stand-in server and
without a GPU, that a clip goes from one edited frame through `ripple`, the art director and `--replace` into the
16:9 render. Then the developer runs it once on the local GPU on a real clip and records the time and the result in
`docs/features/ripple.md` (no test: the builder has no GPU).

## Acceptance Criteria

Scenario: An edited frame ripples through a shot's clip
  Given the sandbox workspace with the filed 5-second clip of shot-004 on "comfyui/minimax-h3-max"
  When the agent ripples it at second 2 with the change "her raincoat is red"
  Then the frame at second 2 is edited and the workflow runs in the mode "Ripple (edit a clip)" with it
  And attempt 2 is filed and recorded in "assets/review/ripples.jsonl" with no hand edit

Scenario: The art director judges the Ripple attempt against its edited frame
  Given the Ripple attempt 2 of shot-004
  When the art director judges it
  Then the review gets the edited frame and the change "her raincoat is red"

Scenario: A replaced Ripple clip reaches the render
  Given shot-004's clip rippled at second 2 with --replace
  When the project is rendered in 16:9
  Then the render plays the Ripple clip for shot-004 from its first frame

## Out of Scope
- A board button for Ripple

## Open Questions
- none
