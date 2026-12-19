---
id: ST-253
title: A set names its set world and a plate its plate view
type: domain
context: BC-Bibles
aggregate: AGG-SetBible
command: CMD-WriteSetBible
ui: false
priority: should
size: null
risk: medium
events: [EVT-SetBibleWritten]
depends_on: []
touches: ["packages/core/src/schema.ts", "packages/core/src/set-world.ts", "packages/core/src/index.ts", "packages/cli/src/validate-file.ts", "schema/**", "workspace/.claude/hooks/**", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want the set bible to say which set has a set world and from where each plate looks at it, so that plates are rendered from the world and shots can be staged in it.

## Context
Feature `meridian`, ADR 0075 decision 4, invariants of AGG-SetBible. `sets.yaml` gains two optional fields. A set's
`world` is the path of its venue file, a YAML file directly in `sets/<set>/world/` of the same project or canon
(Meridian reads prefab libraries and references beside it, F6 in `docs/research/meridian-studio.md`). A set that names a world has an id Meridian
takes as a name – a lowercase letter, then at most 47 lowercase letters, digits, `-` or `_` (F5); another id is
refused with that rule. A plate's `view` is a mapping with the keys of a held camera: `target` (required), `include`,
`must_see`, `left_of`, `front_deg`, `safe_margin`, `min_transmission`, `fill`, `yaw`, `pitch`, `roll`, `fov`,
`radius`, `bias`, `iris_mm`, `refs`. It never holds a move (`mode`, `sweep`, `travel`, `arc`), `actions`,
`effects`, or what coreslopper sets (`shot`, `world`, `frames`, `note`, `label`, `layer`). coreslopper checks the
keys only; Meridian checks the values when the plates are planned (ST-256). The file check (`validate-file`, the
artifacts hook) does not look for the venue file – `world plates` does. `npm run schema` regenerates `schema/`.
Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A set with a set world and a plate view is accepted
  Given a set bible whose set "hangar" names the world "sets/hangar/world/venue.yaml"
  And its plate "door-wide" has a view with the target "door" and a yaw of 20
  When the set bible is checked
  Then it is accepted

Scenario: A world outside the set's world folder is refused
  Given a set bible whose set "hangar" names the world "sets/bridge/world/venue.yaml"
  When the set bible is checked
  Then it is refused with "set hangar: world is a YAML file in sets/hangar/world/"

Scenario: A plate view without a set world is refused
  Given a set bible whose set "hangar" names no world and whose plate "door-wide" has a view
  When the set bible is checked
  Then it is refused with "set hangar, plate door-wide: a plate view needs a set world"

Scenario: A plate view with a camera move is refused
  Given a set bible whose set "hangar" names a world and whose plate "door-wide" has a view with the mode "orbit"
  When the set bible is checked
  Then it is refused with "set hangar, plate door-wide: a plate view is a held camera and has no mode"

## Out of Scope
- Checking the venue file itself (Meridian does, ST-256)
- A set world for a prop

## Open Questions
- none
