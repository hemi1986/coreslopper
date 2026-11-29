---
id: ST-093
title: The shot card shows the model that made the clip
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-091]
labels: [feature:model-catalog]
feature: model-catalog
status: in-progress
---

## Task
Feature `model-catalog`. The contact sheet card shows the role's default ("Clip: ltx-i2v") although
`manifest.jsonl` says the clip was made with `pika-h3-flf2va`.

- Once the shot's keyframe or clip exists, the card shows provider and model of the latest `manifest.jsonl` line
  for that asset; before that, the planned model (shot > project > default, ST-091).
- Planned and used look different (e.g. "planned" chip), so the user sees what ran.

## Acceptance Criteria
- [x] A test: a manifest line with `pika-h3-flf2va` makes the card show it, even if the project's choice is another model
- [x] Without a manifest line the card shows the planned model
- [x] With two lines for the same asset the latest wins
- [x] Texts in German and English

## Out of Scope
- A history of all takes on the card

## Open Questions
- none
