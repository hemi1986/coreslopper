---
id: ST-262
title: An episode's world render continues where the earlier episode ended
type: domain
context: BC-Render
aggregate: AGG-WorldRender
command: CMD-RenderWorldShots
ui: false
priority: should
size: null
risk: medium
events: [EVT-WorldShotsRendered, EVT-WorldRenderPlanned, EVT-WorldRenderRefused]
depends_on: [ST-261]
touches: ["packages/core/src/world-render.ts", "packages/cli/src/world-render.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want an episode to find its sets as the earlier episode left them, so that a door opened in episode 1 is open in episode 2.

## Context
Feature `meridian`, ADR 0075 decision 7, invariants of AGG-WorldRender. An episode's set worlds are the canon's. Its
world render looks for the nearest earlier episode of its series – the highest episode number below its own – whose
`assets/worlds/stage.json` names at least one of the sets its world shots use, and passes that file to Meridian's
stage with `--match` and `--carry` (F9 in `docs/research/meridian-studio.md`): Meridian then requires every set both name to be physically the same,
and starts every part an action moved where it ended. The record names that episode as continued from, and the
earlier stage record's hash is part of the input hash. Without such an episode the run starts every part at rest, as
does `--fresh`. When Meridian answers that a set differs – the canon's set world changed, or Meridian's pinned
version did (ADR 0075, consequences) – the run is refused with
"set <id> differs from <episode>'s world render: render that episode again, or run with --fresh". Not carried:
effects and whatever no action moved (F9). A music video and a meme never continue anything. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: An episode continues from the earlier episode
  Given the series "orbit" whose canon set "hangar" names a set world
  And episode 1 has a world render whose action opened "door" in "hangar"
  And episode 2 has a world shot in "hangar"
  When the stage runner runs "world render" for episode 2
  Then Meridian stages episode 2 from the stage record of episode 1 and carries its world state
  And the record of episode 2 names episode 1 as continued from

Scenario: An episode whose sets no earlier episode rendered starts at rest
  Given episode 1 has a world render in the set "bridge" only
  And episode 2 has a world shot in "hangar" only
  When the stage runner runs "world render" for episode 2
  Then Meridian stages episode 2 without an earlier stage record
  And the record of episode 2 names no episode as continued from

Scenario: A set that changed since the earlier episode is refused
  Given episode 1 has a world render in "hangar" and the canon's set world of "hangar" changed since
  When the stage runner runs "world render" for episode 2
  Then the run is refused with "set hangar differs from orbit-e01's world render: render that episode again, or run with --fresh"
  And nothing is filed

Scenario: A fresh run starts every part at rest
  Given episode 1 has a world render whose action opened "door" in "hangar"
  When the stage runner runs "world render --fresh" for episode 2
  Then Meridian stages episode 2 without an earlier stage record

## Out of Scope
- Carrying effects, or the pose of a part no action moved
- Continuing from a later episode or another series
- A world state edited by hand

## Open Questions
- none
