---
id: ST-096
title: H3 Full HD on vast as its own catalog model
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-091, ST-095]
labels: [feature:h3-full-hd]
feature: h3-full-hd
status: in-progress
---

## Task
Feature `h3-full-hd`. Only if the bench (ST-095) passes; the user decides on its numbers.

- Catalog (ST-091): "H3 Full HD" (vast) next to the fast 0.9 MP model for clip, and for lip-sync if its case passed.
  `maxDuration` 15 where the bench carried it, else 10. Price per clip from the bench's time and the rent rate.
- The vast default becomes the model the bench ranked first.
- Docs: `docs/providers.md`, `comfyui/README.md`, an addendum to ADR 0059 with the bench numbers.

## Acceptance Criteria
- [ ] A vast clip item with the Full HD model passes 1920x1080 (1080x1920 for 9:16) and its length to the workflow
- [ ] A 12 s clip on the Full HD model is accepted, on the fast model refused if its `maxDuration` stays 10
- [ ] The wizard offers both vast models with their prices
- [ ] typecheck and vitest green

## Out of Scope
- Other providers

## Open Questions
- none
