---
id: ST-267
title: The asset packages hold one package for the world shots
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-266]
touches: ["packages/cli/src/assets-plan.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, RM-AssetPackages. `assets-plan` derives the assets stage's work from the files. World shots are
neither components nor AI shots: without a package of their own the stage would count as done while they are
unrendered. One package, because one world render covers all world shots (ADR 0075 decision 5). Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add the package `world` to `assets-plan`.

## Acceptance Criteria
- [ ] A project with world shots has exactly one package of kind `world` that names them; a project without has none
- [ ] It is open with its reason while a world direction is missing, the world render is not rendered, changed or a draft, or a world shot has no verdict on the current final world render
- [ ] It is done when the world render is final and current and every world shot has a passing verdict on it, or failed three verdicts – as the other packages count failed verdicts; the reason then names the shot
- [ ] World shots appear in no generation batch and in no component package; a test pins it on a storyboard that mixes all sources
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- An order between the world package and the generation batches (a rule of the skill, ST-268)

## Open Questions
- none
