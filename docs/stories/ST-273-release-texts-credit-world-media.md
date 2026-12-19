---
id: ST-273
title: The release texts credit the media of a set world
type: domain
context: BC-Release
aggregate: AGG-ReleasePackage
command: CMD-BuildReleasePackage
ui: false
priority: should
size: null
risk: medium
events: [EVT-ReleasePackageBuilt, EVT-ReleaseRulesBroken, EVT-ReleaseCalendarPlanned]
depends_on: [ST-257, ST-261]
touches: ["packages/cli/src/release.ts", "packages/core/src/world-render.ts", "packages/core/src/set-world.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user, I want a texture or model with a credit duty to appear in my release texts, so that I publish a film from a set world without breaking a licence.

## Context
Feature `meridian`, rule of CMD-BuildReleasePackage. A set world built from Meridian's catalog alone uses no outside
media; one with a referenced texture, model or plate carries that reference's credit and rights (F15, F16 in `docs/research/meridian-studio.md`).
The credits are already recorded: by the world render in `assets/worlds/render.json` (ST-260) and by the rendered
plates in `sets/<set>/world-plates.json` (ST-256). The release package adds, with the other media credits
(`releaseMediaCredits`), one line per credit of a set the storyboard uses – through a world shot, or through a
rendered plate a shot names in `refs.plate` – each credit once. A set world no shot uses adds nothing. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A world shot's texture credit reaches the platform texts
  Given a music video whose world render records the credit "Earth texture: NASA Blue Marble" for the set "orbit"
  And its storyboard has a world shot in "orbit"
  When the release package is built
  Then the platform texts carry "Earth texture: NASA Blue Marble" among the media credits

Scenario: A rendered plate's credit reaches the platform texts
  Given a music video whose rendered plates of "hangar" record the credit "Crate model: A. Example, CC BY 4.0"
  And an AI clip of its storyboard names a plate of "hangar"
  When the release package is built
  Then the platform texts carry "Crate model: A. Example, CC BY 4.0" once

Scenario: A set world without outside media adds no credit
  Given a music video whose world render records no credit
  When the release package is built
  Then the media credits name nothing for the world shots

## Out of Scope
- Checking the rights of a reference (Meridian's `ref-add` asks for them)
- A credit for Meridian itself

## Open Questions
- none
