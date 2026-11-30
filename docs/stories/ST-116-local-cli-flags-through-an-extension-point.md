---
id: ST-116
title: Local CLI flags through a workspace extension point
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-115]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: draft
---

## Task
Follow-up of feature `local-motion-registry` (ADR 0065), written as a placeholder: it stays `draft` until it is
groomed with the user. A workspace that needs its own CLI options (examples: a scrim option for a render command, a flag that queues an item without review) edits `packages/cli` today, which `update` ships. Use the same pattern as the local motion kit (ADR 0065): a workspace-owned module under `local/` that declares its options, a clear error on a clash with an upstream option, and `update` leaving it alone. Needs its own grilling: which commands are extensible, and whether a flag may change a domain rule.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- Which commands accept local options, and how a local option reaches the command's code – to grill before this story leaves draft
