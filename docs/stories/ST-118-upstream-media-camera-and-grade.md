---
id: ST-118
title: Upstream a camera move and a grade for media shots
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-112]
labels: [feature:local-motion-registry]
feature: local-motion-registry
status: draft
---

## Task
Follow-up of feature `local-motion-registry` (ADR 0065), written as a placeholder: it stays `draft` until it is
groomed with the user. Local kits move and grade media themselves: a camera transform, a punch-in on a beat, a Ken Burns move from a text description, and a colour grade. Upstream the generic ones as shot keys of `motion.props` or as built-in components, with schemas, so footage and AI-clip shots get them without a local kit. Input: the local camera and grade code, which the user points at when this story is groomed.

## Acceptance Criteria
- [ ] Settled in grooming

## Out of Scope
- Moving a workspace's own kits (the user does that in the workspace)

## Open Questions
- Shot keys or built-in components, and the form of the Ken Burns text – to grill
