---
id: ST-119
title: Upstream positions for the shot's text overlay
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-107]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: draft
---

## Task
Follow-up of feature `local-motion-registry` (ADR 0065), written as a placeholder: it stays `draft` until it is
groomed with the user. Local kits place the shot's text overlay at positions the built-in text overlay does not offer. Upstream named positions (and their safe areas per format) for the text overlay, checked by validation. Input: the local position code, which the user points at when this story is groomed.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- The set of positions and their names – to grill
