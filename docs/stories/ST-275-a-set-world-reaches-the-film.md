---
id: ST-275
title: A set world goes from the set bible to the rendered film
type: feature-check
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-249, ST-250, ST-251, ST-252, ST-253, ST-254, ST-255, ST-256, ST-257, ST-258, ST-259, ST-260, ST-261, ST-262, ST-263, ST-264, ST-265, ST-266, ST-267, ST-268, ST-269, ST-270, ST-271, ST-272, ST-273, ST-274]
touches: ["tests/**", "docs/features/meridian.md"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Closing story of feature `meridian` (`docs/features/meridian.md`): what only the finished feature shows. Its criteria
are product decisions, made by recommendation and not reviewed by the user (delegated, 2026-12-19).

## Task
Check in a sandbox workspace, with Meridian answered by the tests' stand-in and without a GPU, that a set world goes
from the set bible through plates, a world shot and its world render into the 16:9 and the 9:16 render, and that an
episode continues the earlier one. Then the developer runs it once for real on the local GPU – `meridian install`, a
set world the agent builds with `set-world`, its plates, two world shots with a move on a downbeat, the final world
render in both orientations, the art director, the film – and records the times and the result in
`docs/features/meridian.md` (no test: the builder has no GPU).

## Acceptance Criteria

Scenario: A set world becomes the plates of its set
  Given the sandbox workspace with a set "hangar" that names a set world and two plates with a plate view
  When the agent runs "world plates" for the project
  Then both plates are rendered and named in the set bible with no hand edit
  And the board lists the set world "hangar" with its plan

Scenario: A world shot reaches both renders
  Given a validated storyboard with the world shot "shot-003" in "hangar" and a world direction whose action ends on a downbeat
  When the agent runs "world render" and the art director passes "shot-003"
  Then the 1920x1080 render plays the landscape clip and the 1080x1920 render the portrait clip of "shot-003"
  And "qa" passes its world-render row and the asset packages count the world package as done

Scenario: The next episode continues the world state
  Given episode 1 of a series has a world render that opened "door" in the canon set "hangar"
  When the agent runs "world render" for episode 2
  Then episode 2 is staged from episode 1's stage record and names it as continued from

Scenario: Without Meridian nothing changes
  Given a workspace without Meridian and a music video without a set world
  When the music video is validated, planned and rendered
  Then every step passes as before
  And "doctor" shows Meridian as one optional row and still passes

## Out of Scope
- Depth and motion exports, performers in a set world, 3D figures (HS-308)

## Open Questions
- none
