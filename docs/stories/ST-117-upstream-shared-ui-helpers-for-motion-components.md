---
id: ST-117
title: Upstream shared UI helpers for motion components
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
groomed with the user. Local kits repeat small helpers for motion components: reading a number, colour or anchor from props with a fallback, clamped interpolation options, and the component props contract. Upstream the generic ones into `packages/remotion/src/lib/`, so a local component imports them instead of copying them. Input: the helpers of a workspace's local kit, which the user points at when this story is groomed.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- Which helpers are generic – to settle with the user from the kit's source
