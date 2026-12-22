---
id: ST-276
title: Change the models of a production on the board
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
touches: ["packages/cli/src/board-models.ts", "packages/cli/src/release-board.ts", "packages/cli/src/board/**", "packages/core/src/**", "tests/board-models.test.ts"]
labels: [feature:model-choice]
feature: model-choice
status: done
---

## Context
Feature `model-choice`, ADR 0078. The user asked for it and decided the scope of "again" on 2026-12-22: only the shot
assets whose model changes.

## Task
A project's page links its model settings. Saving changes the models, and asks first when shots have assets on another
model.

## Acceptance Criteria
- [x] Without assets on another model the save writes `providers` and `model_choice` and nothing else
- [x] With such assets the page names their number and planned cost and asks; the server refuses a change without the answer
- [x] "No" leaves the queue and the stages as they are
- [x] "Yes" requeues the affected items and what starts from them as next attempts and opens the stages from `assets` on
- [x] The refusals of ADR 0078 decision 7 hold, and an untouched form saves every pick as it was, its settings included


## Out of Scope
- Generating from the board
- Making characters, sets, voices, or sounds again

## Open Questions
- none
