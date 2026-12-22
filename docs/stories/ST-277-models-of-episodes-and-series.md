---
id: ST-277
title: Pick models for an episode and change those of a series
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
touches: ["packages/cli/src/board-wizard.ts", "packages/cli/src/new-project.ts", "packages/cli/src/board/**", "tests/board-models.test.ts"]
labels: [feature:model-choice]
feature: model-choice
status: done
---

## Context
Feature `model-choice`, ADR 0078 decision 5. The episode wizard had no models. The user decided on 2026-12-22 that the
board asks which existing episodes a series' change reaches.

## Task
The episode wizard shows the model fields, preselected from the series, and a series' page links its model settings.

## Acceptance Criteria
- [x] A new episode has the models picked in the wizard; without a choice (the CLI) it copies its series'
- [x] A series' change writes `series.yaml` and only the ticked episodes, each with its own question


## Out of Scope
- Generating from the board
- Making characters, sets, voices, or sounds again

## Open Questions
- none
