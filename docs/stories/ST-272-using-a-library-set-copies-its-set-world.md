---
id: ST-272
title: Using a library set copies its set world
type: domain
context: BC-Bibles
aggregate: AGG-SetBible
command: CMD-UseLibrarySet
ui: false
priority: should
size: null
risk: low
events: [EVT-LibrarySetUsed, EVT-LibrarySetUseRefused]
depends_on: [ST-271]
touches: ["packages/cli/src/set-library.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user, I want `set use` to bring a library set's world into my production, so that I can stage world shots in a place I built before.

## Context
Feature `meridian`, rule of CMD-UseLibrarySet, invariant of AGG-LibrarySet (ADR 0052). `set use` copies the entry's `world/` folder to
`sets/<id>/world/` of the target, with its layout, and writes `world` into the target's set; the plates keep their
`view`. A target set that already names a set world keeps its own files and its `world`; a second use adds nothing
to it. The plan of `set use` lists the world's files with the other files it would copy. The copy is the target's
own from then on: the library set does not change when the target's world does. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A library set's world is copied into the production
  Given the library set "hangar" holds the set world "world/venue.yaml"
  And a music video without a set "hangar"
  When the user uses the library set "hangar" in the music video
  Then "sets/hangar/world/venue.yaml" exists in the music video
  And its set bible's set "hangar" names that file as its world

Scenario: A set that already names a set world keeps its own
  Given a music video whose set "hangar" came from the library set "hangar" and whose set world was changed since
  When the user uses the library set "hangar" in the music video again
  Then the music video's set world of "hangar" is unchanged

Scenario: The plan lists the world's files
  Given the library set "hangar" holds a set world of 3 files
  When the user asks for the plan of using "hangar" in a music video
  Then the plan lists the 3 files below "sets/hangar/world/"

## Out of Scope
- Rendering the plates after the copy (`world plates`)

## Open Questions
- none
