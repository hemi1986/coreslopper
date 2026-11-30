---
id: ST-120
title: Upstream a media probe for clips a component plays itself
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-111]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: draft
---

## Task
Follow-up of feature `local-motion-registry` (ADR 0065), written as a placeholder: it stays `draft` until it is
groomed with the user. Some local components play clips themselves and need their length, size and frame rate. Upstream a media probe in the CLI that reads this for the files a component's asset props name and passes it to the components as `media`, keyed by public path. Input: the local probe code, which the user points at when this story is groomed.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- Which fields the probe returns and whether it belongs in the render record's inputs – to grill
