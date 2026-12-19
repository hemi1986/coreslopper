---
id: ST-265
title: qa fails on a missing, draft or outdated world render
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-261]
touches: ["packages/cli/src/qa.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, RM-RenderChecks. A film with a draft clip or with a clip of an earlier storyboard must not
pass `qa`: a draft is 640x360, and a changed shot length would cut or freeze the clip. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add the world render to `qa`'s asset checks, with the state from ST-261's function.

## Acceptance Criteria
- [ ] FAIL per reason, naming the shots: "world render missing for shot-003 – run world render", "the world render is a draft – run world render", "the world render is out of date – run world render"
- [ ] A clip a format of the project needs and the record does not name is a FAIL with the shot and the orientation
- [ ] PASS "world shots: 2 rendered, current" when all hold; a project without a world shot gets no row
- [ ] Tests pin each row
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Judging the picture (ST-266)

## Open Questions
- none
