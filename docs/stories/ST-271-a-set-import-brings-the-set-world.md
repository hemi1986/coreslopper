---
id: ST-271
title: A set import brings the set world into the library
type: domain
context: BC-Library
aggregate: AGG-LibrarySet
command: CMD-ImportSets
ui: false
priority: should
size: null
risk: low
events: [EVT-LibrarySetCreated, EVT-LibrarySetExtended]
depends_on: [ST-253]
touches: ["packages/core/src/schema.ts", "packages/cli/src/set-library.ts", "packages/cli/src/library-entry.ts", "schema/**", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user, I want a set's world to go into the set library with the set, so that the same place can be used in another production.

## Context
Feature `meridian`, invariant of AGG-LibrarySet and rule of CMD-ImportSets (ADR 0052). A library set gains `world`:
the venue file's path inside the entry, under `world/`. An import copies every file of `sets/<set>/world/` except
Meridian's cache folder `.meridian/`, keeps the folder's layout – Meridian finds prefab libraries and references by
their place beside the venue file (F6 in `docs/research/meridian-studio.md`) – and names each file in `set.yaml`, as the entry's invariant asks.
An entry that already has a world keeps its own, whatever the imported set holds; the history row says so. A plate
keeps its `view` in the entry. The sets of a finished set bible reach the library by POL-ImportFinishedSets, so a
set world arrives there without a command of the user. `npm run schema` regenerates `schema/`. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: An imported set brings its set world
  Given a music video whose set "hangar" names the world "sets/hangar/world/venue.yaml" with a prefab library beside it
  And the set library has no entry for it
  When the sets of the music video are imported
  Then the library set "hangar" holds "world/venue.yaml" and the prefab library at the same place below "world/"
  And its set.yaml names the world and every file of it

Scenario: A library set with a set world keeps its own
  Given the library set "hangar" holds a set world
  And a series canon's set "hangar" from that entry names a changed set world
  When the sets of the canon are imported
  Then the set world of the library set "hangar" is unchanged
  And the history row of the import says that the entry kept its set world

Scenario: A plate keeps its plate view
  Given a music video whose set "hangar" has the rendered plate "door-wide" with a plate view
  When the sets of the music video are imported
  Then the plate "door-wide" of the library set "hangar" has the same plate view

## Out of Scope
- Replacing a library set's world
- Editing a set world on the board

## Open Questions
- none
