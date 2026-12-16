---
id: ST-217
title: The render plays a shot's clip from its clip in-point
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: should
size: null
risk: null
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-213]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: ready-for-human-review
---

## Story
As a stage runner, I want the render to start a shot's clip at its clip in-point, so that a camera shot longer than
its shot shows the moment the move happens.

## Context
Feature `h3-camera-shots`, ADR 0072 decision 3. Rule of CMD-RenderFormat: a shot with a clip in-point plays its clip
from that second; a clip that ends before the shot does is refused, naming the shot and the missing seconds (the clip
length is read before the render starts, from the file). Applies to the master and every format, the preview render
included, so the board shows the same window. Without `clipIn` nothing changes.

## Acceptance Criteria

Scenario: The clip starts at its in-point
  Given the AI clip "shot-004" of 3 seconds with the clip in-point 2 and a clip of 5.17 seconds
  When the stage runner renders the master
  Then the first frame of "shot-004" in the render is the clip's frame at 2 seconds
  And the format is rendered

Scenario: A clip too short for its in-point is refused
  Given the AI clip "shot-004" of 3 seconds with the clip in-point 4 and a clip of 5.17 seconds
  When the stage runner renders the master
  Then the render fails before it starts with "shot-004: its clip ends 1.83 s before the shot does (clipIn 4)"

## Out of Scope
- Setting the in-point: the agent's choice after watching the clip (ST-218)

## Open Questions
- none
