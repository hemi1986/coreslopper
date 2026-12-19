---
id: ST-261
title: world render plans, drafts, and renders nothing twice
type: domain
context: BC-Render
aggregate: AGG-WorldRender
command: CMD-RenderWorldShots
ui: false
priority: should
size: null
risk: low
events: [EVT-WorldShotsRendered, EVT-WorldRenderPlanned, EVT-WorldRenderRefused]
depends_on: [ST-260]
touches: ["packages/core/src/world-render.ts", "packages/cli/src/world-render.ts", "packages/cli/src/index.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a stage runner, I want to plan and draft world shots before the long final render, so that a wrong camera costs seconds and not an hour.

## Context
Feature `meridian`, invariants of AGG-WorldRender, rules of CMD-RenderWorldShots. `--plan` runs Meridian's stage only – every set built and every
camera solved in both orientations, seconds on the CPU – and copies `Plan.html` to `review/worlds/shots.html`; it
files no clip and leaves the record alone. Every rendering run writes that plan viewer too. `--draft` renders with
Meridian's draft profile (640x360, F12 in `docs/research/meridian-studio.md`; 228 frames in both orientations took 22 s,
`docs/research/meridian-spike/README.md`) and records the quality `draft`; it is refused with
"the world render is final and current" while a final one is current. One function in `packages/core` says what a
world render is – not rendered, changed (the input hash differs), draft or current – for this command, `qa`, the
asset packages, `world shots` and the board. A run on a current world render of the asked quality runs no `produce`
and says "world render: 2 shots current". A project without a format taller than wide gets `portrait: false` and
16:9 clips only. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A plan renders nothing and writes the plan viewer
  Given a music video with two world shots and their world directions
  When the stage runner runs "world render --plan" for the project
  Then "review/worlds/shots.html" is written
  And no clip is filed and the record is unchanged

Scenario: A draft files draft clips
  Given a music video with the world shot "shot-003" and no world render
  When the stage runner runs "world render --draft" for the project
  Then "assets/worlds/shot-003.16x9.mp4" is filed with 640x360
  And the record names the quality "draft"

Scenario: A current final world render is not rendered again
  Given a final world render of the project and no change to its inputs since
  When the stage runner runs "world render" for the project
  Then Meridian renders nothing
  And the command says "world render: 2 shots current"

Scenario: A draft over a current final world render is refused
  Given a final world render of the project and no change to its inputs since
  When the stage runner runs "world render --draft" for the project
  Then the run is refused with "the world render is final and current"

## Out of Scope
- A quality between draft and final

## Open Questions
- none
