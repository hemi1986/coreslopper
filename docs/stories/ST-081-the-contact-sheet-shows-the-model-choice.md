---
id: ST-081
title: The contact sheet shows each shot's provider and model
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-080]
labels: [feature:model-choice]
feature: model-choice
status: in-progress
---

## Task
Feature `model-choice`, decided by the user on 2026-11-29 (ADR 0060 proposed, RM-ContactSheet). The exceptions the
agent writes stay visible.

- A card of an `ai-clip` or `mixed` shot names the model of its clip ("Clip: Seedance 2.5 · fal"); a lip-sync shot
  names its lip-sync model; every card with a keyframe names its keyframe model. Motion and footage cards name none.
- The model comes from the same resolution as the run (ST-080), without `--provider`: the shot's override, else the
  project's choice, else the role's model at the project's provider (tier `quality` for clips).
- A value from the shot's override is marked as one: a highlighted chip "Shot override" on the card. A project
  without `model_choice` shows the resolved models without a mark.
- `ContactSheetCard` gets the resolved models per purpose and whether each is an override.

## Acceptance Criteria
- [x] An `ai-clip` card of a project with a clip choice shows that model and provider
- [x] A shot with `model_choice.clip` shows its own model with the "Shot override" chip
- [x] A motion card shows no model
- [x] Texts in German and English

## Out of Scope
- Changing the model from the card (feature `shot-workbench`)
- Showing which model generated an existing attempt (the manifest has it; the shot modal of `shot-workbench`)

## Open Questions
- none
