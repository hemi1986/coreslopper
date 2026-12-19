---
id: ST-259
title: A world direction is checked when it is written
type: domain
context: BC-Render
aggregate: AGG-WorldRender
command: CMD-WriteWorldDirection
ui: false
priority: should
size: null
risk: medium
events: [EVT-WorldDirectionWritten]
depends_on: [ST-258]
touches: ["packages/core/src/world-direction.ts", "packages/core/src/index.ts", "packages/cli/src/validate-file.ts", "workspace/.claude/hooks/**", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want my world direction checked on every edit, so that a wrong key or a move outside the shot shows before a render starts.

## Context
Feature `meridian`, ADR 0075 decision 3, invariants of AGG-WorldRender. `assets/worlds/<shot>.yaml` is a mapping with
what Meridian takes for one take (F5 in `docs/research/meridian-studio.md`): `target` (required), `note`, `mode`, `include`, `must_see`, `left_of`,
`front_deg`, `safe_margin`, `min_transmission`, `fill`, `yaw`, `pitch`, `sweep`, `roll`, `fov`, `travel`, `arc`,
`radius`, `bias`, `iris_mm`, `refs`, `actions` and `effects`. What the storyboard owns is refused – `shot`, `world`,
`frames`, `label`, `layer` – and so is every other unknown key, by name. coreslopper checks the keys and the times
only; the values are Meridian's to check (`world render --plan`, ST-261). A time – the `start` and `end` of an
action, the `start` and `stop` of an effect – is a frame of the shot (an integer from 0) or an anchor of the anchor
schema; an anchor becomes the frame of its moment in the film minus the shot's first frame, at the master's frame
rate, with the code every anchor uses. After that an action needs 0 <= start < end < frames and an effect
0 <= start < stop <= frames (an action's start is 0 when missing). `validate-file` and the artifacts hook run the
check on every edit; it needs the validated storyboard and the timing. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: An action that ends on a downbeat is accepted
  Given the world shot "shot-003" runs from frame 300 to frame 420 at 30 fps and the song has a downbeat at 11.5 s
  And its world direction has the target "door" and an action of "door" that ends on that downbeat
  When the world direction is checked
  Then it is accepted
  And the action ends at frame 45 of the shot

Scenario: A key the storyboard owns is refused
  Given the world direction of "shot-003" sets "frames" to 200
  When the world direction is checked
  Then it is refused with "assets/worlds/shot-003.yaml: frames comes from the storyboard"

Scenario: An anchor outside the shot is refused
  Given the world shot "shot-003" runs from frame 300 to frame 420 at 30 fps and the song has a downbeat at 15 s
  And its world direction has an action of "door" that ends on that downbeat
  When the world direction is checked
  Then it is refused with "shot-003: action 1 ends at frame 150, outside the shot's 120 frames"

Scenario: A world direction without a world shot is refused
  Given the storyboard's shot "shot-005" is an AI clip
  When the world direction "assets/worlds/shot-005.yaml" is checked
  Then it is refused with "assets/worlds/shot-005.yaml: shot-005 is not a world shot"

## Out of Scope
- Checking targets and objects against the set world (Meridian does, ST-261)
- Writing the file (ST-268)

## Open Questions
- none
