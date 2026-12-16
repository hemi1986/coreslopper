---
id: ST-212
title: A storyboard shot names a camera shot of the shot library
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: [ST-211]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: ready-for-human-review
---

## Story
As a stage runner, I want a storyboard shot to name a camera shot of the shot library, so that a cinematic move is
planned per shot and checked before anything is generated.

## Context
Feature `h3-camera-shots`, ADR 0072. A shot gets the optional field `cameraShot: <slug>`, one camera shot of the
catalog in `packages/core/src/camera-shots.ts` (ST-211). The free-text `camera` direction stays as it is (HS-75).
Invariant of AGG-Storyboard: only an AI clip that is no lip-sync shot names a camera shot, and a camera shot of two
or three subjects needs that many characters on screen (`refs.characters`). Rule of CMD-ValidateStoryboard: an
unknown camera shot is refused with the known ones listed. A mixed shot's AI-clip layer takes no camera shot.
`npm run schema` regenerates `schema/`.

## Acceptance Criteria

Scenario: A shot with a known camera shot validates
  Given a storyboard whose AI clip "shot-004" names the camera shot "dolly-zoom" and the character "mara"
  When the stage runner validates the storyboard
  Then the storyboard is validated
  And the resolved shot "shot-004" carries the camera shot "dolly-zoom"

Scenario: An unknown camera shot is refused with the known ones
  Given a storyboard whose AI clip "shot-004" names the camera shot "bullet-time"
  When the stage runner validates the storyboard
  Then validation fails with "shot-004: unknown camera shot bullet-time"
  And the message lists "dolly-zoom" among the known camera shots

Scenario: A motion or lip-sync shot cannot name a camera shot
  Given a storyboard whose lip-sync shot "shot-007" names the camera shot "orbit-360"
  When the stage runner validates the storyboard
  Then validation fails with "shot-007: only an AI clip without lip-sync takes a camera shot"

Scenario: A camera shot of two subjects needs two characters on screen
  Given a storyboard whose AI clip "shot-009" names the camera shot "whip-pan" and only the character "mara"
  When the stage runner validates the storyboard
  Then validation fails with "shot-009: the camera shot whip-pan needs 2 characters on screen, the shot has 1"

## Out of Scope
- Choosing a camera shot: the storyboard agent's work (ST-218)
- The video model of the shot: checked when the clip is generated (ST-215)

## Open Questions
- none
