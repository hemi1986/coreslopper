---
id: ST-256
title: world plates renders the plates of a set from its set world
type: domain
context: BC-Bibles
aggregate: AGG-SetWorld
command: CMD-RenderWorldPlates
ui: false
priority: should
size: null
risk: medium
events: [EVT-WorldPlatesRendered, EVT-WorldPlatesPlanned, EVT-WorldPlatesRefused]
depends_on: [ST-250, ST-253]
touches: ["packages/core/src/set-world.ts", "packages/core/src/project.ts", "packages/cli/src/world-plates.ts", "packages/cli/src/meridian.ts", "packages/cli/src/index.ts", "config/defaults.yaml", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want `world plates <project>` to render every plate that has a plate view, so that the plates of a set are the same place from every angle.

## Context
Feature `meridian`, invariants of AGG-SetWorld, rules of CMD-RenderWorldPlates. The command reads the set bible and,
for the sets that name a world, writes Meridian's stage input into a build folder under `.cache/meridian/`: a copy of
each set world as `sets/<set>/` (set paths must lie beside the stage file, F6 in `docs/research/meridian-studio.md`) and one shot per plate with a
view – `mode: hold`, `frames: 2`, the set as its world, the view's keys, and "<set name>: <angle>" as the note. It
runs `stage --out` (F4), then per plate `frame <out>/sets/<set> --frame <the shot's first local frame>` (F12) with
`--portrait` when the master format is taller than wide, `--profile master`, `--height` the master's short side and
`--samples` / `--rays` from the new block `meridian` of `config/defaults.yaml` (`samples: 48`, `rays: 512`,
`crf: 14`). Each image is installed as `sets/<set>/plates/<plate>.png` by rename, the plate's `ref` is written into
the set bible, and `sets/<set>/world-plates.json` records the set world's hash (every file of the world folder but
`.meridian/`), each plate's view, the size, Meridian's version and the credits – the references of role texture, mesh
or plate that `references <set folder> --json` reports with their title, credit and rights. No provider is called
and nothing is spent. Refused, naming every set at once and with nothing rendered: Meridian not ready
("Meridian is not installed – run meridian install"), a venue file that does not exist, a master short side that is
odd or outside 144 to 4320. An answer of Meridian with exit 2 or 3 is refused with the set, the plate when Meridian
names its shot, and Meridian's own message. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: Plates with a plate view are rendered
  Given a music video whose master format is 1920x1080
  And its set "hangar" names a set world and has the plates "door-wide" and "deck-high", each with a plate view
  When the stage runner runs "world plates" for the project
  Then "sets/hangar/plates/door-wide.png" and "sets/hangar/plates/deck-high.png" are images of 1920x1080
  And the set bible names both images as the plates' references
  And the record of "hangar" holds the set world's hash and Meridian's version

Scenario: A plate without a plate view is left alone
  Given the set "hangar" also has the plate "generated-wide" with an image and no plate view
  When the stage runner runs "world plates" for the project
  Then the image and the reference of "generated-wide" are unchanged

Scenario: Without Meridian the run is refused
  Given a workspace without Meridian and a set "hangar" that names a set world
  When the stage runner runs "world plates" for the project
  Then the run is refused with "Meridian is not installed – run meridian install"
  And no plate is written

Scenario: A plate view Meridian cannot solve is refused with its message
  Given earlier rendered plates of "hangar"
  And Meridian answers the set "hangar" with the negative check "door: hidden from every camera position"
  When the stage runner runs "world plates" for the project
  Then the run is refused naming "hangar" and "door: hidden from every camera position"
  And the earlier plates and their record are unchanged

## Out of Scope
- Planning without rendering, a canon, one set only, and skipping current plates (ST-257)
- Plates in an orientation other than the master's

## Open Questions
- none
