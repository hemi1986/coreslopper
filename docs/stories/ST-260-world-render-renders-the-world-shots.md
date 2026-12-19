---
id: ST-260
title: world render renders the world shots into their clips
type: domain
context: BC-Render
aggregate: AGG-WorldRender
command: CMD-RenderWorldShots
ui: false
priority: should
size: null
risk: medium
events: [EVT-WorldShotsRendered, EVT-WorldRenderPlanned, EVT-WorldRenderRefused]
depends_on: [ST-250, ST-256, ST-259]
touches: ["packages/core/src/world-render.ts", "packages/core/src/project.ts", "packages/core/src/index.ts", "packages/cli/src/world-render.ts", "packages/cli/src/meridian.ts", "packages/cli/src/index.ts", "config/defaults.yaml", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want `world render <project>` to render every world shot from its set world, so that the film gets clips that are frame-exact to the storyboard.

## Context
Feature `meridian`, ADR 0075 decisions 3, 5 and 6, invariants of AGG-WorldRender, rules of CMD-RenderWorldShots. The
command reads the validated storyboard, the set bible and the world directions (ST-259) and writes Meridian's stage
input into a build folder under `.cache/meridian/`: a copy of every set world a world shot uses, and the world shots
in storyboard order – a Meridian shot name by position (`s001`, …), the set as its world, `frames` the shot's length
in frames at the master's frame rate, the direction's keys with resolved times, and the direction's `note` or else the
shot's description, cut to 600 characters (F5 in `docs/research/meridian-studio.md`). It runs `stage --out` (F4), sets `portrait` in the written
`production.yaml` to whether the project has a format taller than wide, and runs `produce` with `--profile master`,
`--height` the master's short side and `--samples`, `--rays`, `--crf` from `config/defaults.yaml` `meridian`
(48, 512, 14; ST-256) and a shared `--cache` (F10). Success is exit 0 with `ok` and `complete`. The clips are mapped
through `production.json` – `edit.shots[]` in edit order (F11) – and installed by rename as
`assets/worlds/<shot>.16x9.mp4` and `<shot>.9x16.mp4`; a project with portrait formats only files the 9:16 clip
alone, although Meridian renders both (HS-308). `assets/worlds/render.json` records Meridian's version, the quality
`final`, the input hash (invariant of AGG-WorldRender), per shot its set, frames and clips, and the credits of
Meridian's `credits.json` when it wrote one (F16); `assets/worlds/stage.json` is Meridian's stage record. Clips of
shots that are no longer world shots are removed. Warnings of Meridian do not block (no `--strict`); a negative check
does (exit 3, F11). Refused before Meridian runs, with every reason at once: Meridian not ready, no world shot in the
storyboard, a world shot without a world direction, a world direction that fails ST-259's check, a missing venue
file. No provider is called and nothing is spent. About 2 s a frame and orientation at 1920x1080 on an RTX 5070 Ti
(`docs/research/meridian-spike/README.md`): the command prints Meridian's progress as it comes. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: World shots are rendered in both orientations
  Given a music video with the formats 1920x1080 as master and 1080x1920
  And its world shots "shot-003" of 120 frames and "shot-007" of 90 frames in the set "hangar", each with a world direction
  When the stage runner runs "world render" for the project
  Then "assets/worlds/shot-003.16x9.mp4" and "assets/worlds/shot-003.9x16.mp4" are filed, and the same for "shot-007"
  And the record names the quality "final", Meridian's version and both shots with their frames

Scenario: A world shot without a world direction is refused
  Given the world shot "shot-007" has no world direction
  When the stage runner runs "world render" for the project
  Then the run is refused with "shot-007: no world direction (assets/worlds/shot-007.yaml)"
  And Meridian is not run

Scenario: A negative check of Meridian keeps the earlier world render
  Given a world render of the project exists
  And Meridian answers the shot "shot-003" with the negative check "flat frames 12 to 40"
  When the stage runner runs "world render" for the project
  Then the run is refused naming "shot-003" and "flat frames 12 to 40"
  And the earlier clips, the record and the stage record are unchanged

Scenario: A project without a world shot is refused
  Given a music video whose storyboard has no world shot
  When the stage runner runs "world render" for the project
  Then the run is refused with "no world shot in the storyboard"

## Out of Scope
- Plans, drafts and skipping a current render (ST-261)
- Continuing an earlier episode (ST-262)
- Rendering single shots – shots of one set share a clock (F8)

## Open Questions
- none
