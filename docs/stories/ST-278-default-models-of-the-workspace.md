---
id: ST-278
title: Default models for new productions
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
touches: ["packages/core/src/project.ts", "packages/cli/src/index.ts", "packages/cli/src/validate-file.ts", "workspace/.claude/**", "scripts/runtime-files.mjs", "tests/board-models.test.ts"]
labels: [feature:model-choice]
feature: model-choice
status: done
---

## Context
Feature `model-choice`, ADR 0078 decision 6, decided by the user on 2026-12-22.

## Task
The production view links the default models, saved in `config/model-choice.yaml`.

## Acceptance Criteria
- [x] The music-video, series, and meme wizards start with them; existing productions keep theirs
- [x] `new` and `new-series` use them when the command names no provider
- [x] `validate-file` and the hook check the file against the catalog; `init` and `update` never write it


## Out of Scope
- Generating from the board
- Making characters, sets, voices, or sounds again

## Open Questions
- none
