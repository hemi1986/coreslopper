---
id: ST-263
title: world shots lists the world shots with their frames and anchors
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-261]
touches: ["packages/cli/src/world-render.ts", "packages/cli/src/index.ts", "packages/core/src/world-render.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, RM-WorldShots. To put a move on the music the agent needs each world shot's length in frames and
the beats inside it; to know what is left it needs the state of the world direction and the world render. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add `world shots <project> [--json]`, read from the validated storyboard, the timing, the world directions and the world render's record.

## Acceptance Criteria
- [ ] It lists every world shot in storyboard order with its set, its first frame in the film, its frames, the frame rate, whether its world direction exists, and the world render's state from ST-261's function: not rendered, changed, draft or current
- [ ] `--json` adds per shot `anchors`: every beat, downbeat, lyric line start and section start inside the shot, each with its time in the film, its frame in the shot, and the anchor to write into a world direction
- [ ] A project without a world shot prints "no world shots" and exits 0; a storyboard that is not validated is refused as the other storyboard readers refuse it
- [ ] Tests pin the frames and the anchor frames on a fixture with a known timing
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Listing the objects of a set world (Meridian's `plan` and `inspect` through `meridian run`)

## Open Questions
- none
