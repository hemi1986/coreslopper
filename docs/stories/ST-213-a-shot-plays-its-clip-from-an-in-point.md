---
id: ST-213
title: A shot names the clip in-point it plays its clip from
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: []
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: ready-for-human-review
---

## Story
As a stage runner, I want a shot to name the second of its clip it starts on, so that a camera shot rendered longer
than its shot shows its best window instead of its beginning.

## Context
Feature `h3-camera-shots`, ADR 0072 decision 3. A shot gets the optional field `clipIn` in seconds (a number, zero or
more, no upper limit in the storyboard: the clip's length is known only after it is generated, ST-217). Invariant of
AGG-Storyboard: only an AI clip or footage shot has a clip in-point. Without `clipIn` a clip plays from 0, as today.
`npm run schema` regenerates `schema/`.

## Acceptance Criteria

Scenario: A shot with a clip in-point validates
  Given a storyboard whose AI clip "shot-004" has the clip in-point 2.5
  When the stage runner validates the storyboard
  Then the storyboard is validated
  And the resolved shot "shot-004" has the clip in-point 2.5

Scenario: A negative clip in-point is refused
  Given a storyboard whose AI clip "shot-004" has the clip in-point -1
  When the stage runner validates the storyboard
  Then validation fails naming "shot-004" and "clipIn"

Scenario: A motion shot has no clip in-point
  Given a storyboard whose motion shot "shot-002" has the clip in-point 1
  When the stage runner validates the storyboard
  Then validation fails with "shot-002: only an AI clip or footage shot takes clipIn"

## Out of Scope
- Playing the clip from the in-point (ST-217)
- Mixed shots' layers: they keep playing from 0

## Open Questions
- none
