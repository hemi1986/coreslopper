---
id: ST-234
title: A storyboard shot names the guide frames its clip passes through
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: medium
events: [EVT-StoryboardValidated]
depends_on: []
touches: ["packages/core/src/schema.ts", "packages/core/src/timing.ts", "schema/**", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Story
As a stage runner, I want a shot to name up to three guide frames, so that its clip passes through a planned picture
at a planned moment of the song or script.

## Context
Feature `h3-max`, FLOW-H3Max. A shot gets the optional list `guideFrames`, each entry `{ at, prompt }`: `at` is an
anchor like the shot's `start` and `end` (ADR 0005), `prompt` the keyframe prompt of the guide frame. Invariant of
AGG-Storyboard: only an AI clip that is no lip-sync shot, names no camera shot, plans no blockout and is not chained
names guide frames; one to three; each lies at least 0.5 seconds after the shot's start and after the guide frame
before it, and not after the shot's end. The resolved shot lists each guide frame with its seconds after the shot's
start. A storyboard without `guideFrames` validates as today. `npm run schema` regenerates `schema/`.

The anchor form, the limit of three and the 0.5 seconds are a recommendation, not reviewed by the user (delegated).

## Acceptance Criteria

Scenario: A shot with guide frames validates
  Given the AI clip "shot-004" runs from 12 s to 17 s and names two guide frames with a prompt each, at the time anchors 14 s and 16 s
  When the stage runner validates the storyboard
  Then the storyboard is valid and the resolved "shot-004" lists its guide frames at 2 s and 4 s after its start

Scenario: A guide frame outside its shot is refused
  Given the AI clip "shot-004" runs from 12 s to 17 s and names a guide frame at the time anchor 17.5 s
  When the stage runner validates the storyboard
  Then validation fails with "shot-004: guide frame 1 lies at 17.5 s, after the shot's end at 17 s"

Scenario: Guide frames too close, out of order or too many are refused
  Given the AI clip "shot-004" runs from 12 s to 17 s and names guide frames at the time anchors 14 s and 14.3 s
  When the stage runner validates the storyboard
  Then validation fails with "shot-004: guide frame 2 lies 0.3 s after guide frame 1; at least 0.5 s"
  And a guide frame at 12.2 s fails with "shot-004: guide frame 1 lies 0.2 s after the shot's start; at least 0.5 s"
  And four guide frames fail with "shot-004: a shot names at most three guide frames, got 4"

Scenario: A shot of another kind refuses guide frames
  Given a lip-sync shot, a shot that names a camera shot, a shot that plans a blockout, a chained shot and a motion shot, each with one guide frame
  When the stage runner validates the storyboard with one of them at a time
  Then each validation fails with "<shot>: only an AI clip without lip-sync, camera shot, blockout and chaining names guide frames"

## Out of Scope
- The queue items of a guide frame (ST-235) and the clip that passes through it (ST-236)
- Guide frames on a chained shot, a camera shot or a blockout shot

## Open Questions
- none
