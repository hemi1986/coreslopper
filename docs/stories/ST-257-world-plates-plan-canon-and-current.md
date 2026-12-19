---
id: ST-257
title: world plates plans, renders a canon, and skips current plates
type: domain
context: BC-Bibles
aggregate: AGG-SetWorld
command: CMD-RenderWorldPlates
ui: false
priority: should
size: null
risk: low
events: [EVT-WorldPlatesRendered, EVT-WorldPlatesPlanned, EVT-WorldPlatesRefused]
depends_on: [ST-256]
touches: ["packages/core/src/set-world.ts", "packages/cli/src/world-plates.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want to plan plates before rendering, render a series canon, and render only what changed, so that building a set world is a quick loop.

## Context
Feature `meridian`, invariants of AGG-SetWorld, rules of CMD-RenderWorldPlates. `--plan` runs Meridian's stage only – it solves the set and
every plate view on the CPU in seconds (`docs/research/meridian-spike/README.md`) – and copies Meridian's
`Plan.html` to `review/worlds/plates.html`; a rendering run writes that plan viewer too. `--series <series>` reads the
canon's set bible and writes into the canon; the size comes from the series' master format. `--set <id>` limits the run
to one set; an id the set bible does not have, or a set without a world, is refused with the ids that have one. A
plate is current while its set world's hash and its view equal the record's (ST-256) and its image exists; a current
plate is not rendered again, and a run in which every plate is current calls Meridian for nothing and says
"world plates: 3 plates current". Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A plan renders nothing and writes the plan viewer
  Given the set "hangar" names a set world and has two plates with a plate view
  When the stage runner runs "world plates --plan" for the project
  Then "review/worlds/plates.html" is written
  And no plate image is written

Scenario: The plates of a canon are rendered into the canon
  Given the series "orbit" whose canon set "bridge" names a set world and has the plate "helm" with a plate view
  When the stage runner runs "world plates --series orbit"
  Then the canon's "sets/bridge/plates/helm.png" is written

Scenario: Current plates are not rendered again
  Given the plates of "hangar" were rendered and neither its set world nor a plate view changed since
  When the stage runner runs "world plates" for the project
  Then Meridian renders nothing
  And the command says "world plates: 2 plates current"

Scenario: A changed plate view renders that plate only
  Given the plates "door-wide" and "deck-high" of "hangar" were rendered
  And the yaw of the plate view of "deck-high" changed since
  When the stage runner runs "world plates --set hangar" for the project
  Then only "deck-high" is rendered again

## Out of Scope
- Serving the plan viewer on the board (ST-270)

## Open Questions
- none
