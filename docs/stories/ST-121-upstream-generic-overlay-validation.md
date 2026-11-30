---
id: ST-121
title: Upstream generic checks of shot overlays
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-109]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: draft
---

## Task
Follow-up of feature `local-motion-registry` (ADR 0065), written as a placeholder: it stays `draft` until it is
groomed with the user. Local kits check their overlays beyond their props schema (timing windows, anchors, stacking). Upstream the generic checks into `validateProdkit`'s overlay pass, so every overlay of the registry – built in or local – gets them. Input: the local overlay checks, which the user points at when this story is groomed.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- Which checks are generic – to settle with the user from the kit's source
