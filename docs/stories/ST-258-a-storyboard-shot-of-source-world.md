---
id: ST-258
title: A storyboard shot can be a world shot
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: medium
events: [EVT-StoryboardValidated]
depends_on: [ST-253]
touches: ["packages/core/src/schema.ts", "packages/core/src/timing.ts", "packages/core/src/index.ts", "packages/cli/src/contact-sheet.ts", "packages/cli/src/assets-plan.ts", "packages/cli/src/queue.ts", "schema/**", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want to plan a shot as a world shot, so that a place, a machine or a camera move through a set is rendered from the set world instead of prompted.

## Context
Feature `meridian`, ADR 0075 decision 4, invariant of AGG-Storyboard and rule of CMD-ValidateStoryboard. The shot
source gains `world` (`ShotSourceSchema`). A world shot names exactly one set in `refs.sets`, and the set bible gives
that set a `world` (ST-253). It names no character, state or prop reference and is no lip-sync shot; it has no
prompts, `asset`, `layers`, `cameraShot`, `blockout`, guide frames, chaining or `clipIn`; it lasts at least 2 frames
(F5 in `docs/research/meridian-studio.md`). Its description, section, anchors, `focus`, text and overlays stay as for every shot. Every broken rule
is reported, each with the shot's id. A world shot is no AI shot: it gets no keyframe, no queue item and no
generation batch. A `mixed` shot has no `world` layer (HS-308). `npm run schema` regenerates `schema/`. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A world shot in a set with a set world validates
  Given a set bible whose set "hangar" names a set world
  And a storyboard whose shot "shot-003" has the source "world" and names the set "hangar"
  When the storyboard is validated
  Then it is valid

Scenario: A world shot in a set without a set world is refused
  Given a set bible whose set "street" names no set world
  And a storyboard whose shot "shot-003" has the source "world" and names the set "street"
  When the storyboard is validated
  Then it is refused with "shot-003: a world shot needs a set with a set world, and street has none"

Scenario: A world shot that shows a character is refused
  Given a storyboard whose world shot "shot-003" names the set "hangar" and the character "mara"
  When the storyboard is validated
  Then it is refused with "shot-003: a world shot shows no character (mara)"

Scenario: A world shot with a camera shot is refused
  Given a storyboard whose world shot "shot-003" names the set "hangar" and the camera shot "crane-rise"
  When the storyboard is validated
  Then it is refused with "shot-003: a world shot has no cameraShot – its camera is in the world direction"

## Out of Scope
- A world layer in a mixed shot
- A world shot as the control video of an AI clip (HS-308)
- Checking that the treatment plans the world shot (a rule of the storyboard skill, ST-268)

## Open Questions
- none
