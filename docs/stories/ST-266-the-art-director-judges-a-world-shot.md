---
id: ST-266
title: The art director judges a world shot
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-261]
touches: ["packages/cli/src/review-image.ts", "packages/cli/src/index.ts", "workspace/.claude/agents/art-director.md", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, rule of CMD-GiveVerdict for a world shot. The user decided (2026-12-19): the art director judges
world shots, the user sees them on the board and approves nothing. A world shot has no keyframe to compare with; it
is judged against what the storyboard and the set bible say. Meridian's own checks catch flat frames and a blocked
camera (F11 in `docs/research/meridian-studio.md`), not a wrong picture. Load `writing-for-agents` before editing the agent. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add `review-image <project> --world <shot>` with the verdict subject `world:<shot>`, and teach the art director the defects of a world shot.

## Acceptance Criteria
- [ ] It builds one sheet of the first, middle and last frame of each filed clip of the shot and hands the art director the shot's description, its set's description, the world direction and the style bible; no keyframe and no start-frame comparison
- [ ] The verdict records the world render's input hash and quality; a verdict on a draft or on an earlier world render does not count for the current final one (ST-267)
- [ ] `BLOCKING_DEFECTS` and `workspace/.claude/agents/art-director.md` name the world-shot defects of CMD-GiveVerdict: an empty or broken frame, the camera inside or through an object, the shot's subject out of frame or hidden, a move or effect the description names that does not happen, a break with the style bible; a draft is judged for all of them except picture quality; a test pins the text
- [ ] A shot that is no world shot, and a world shot without a clip, are refused with the reason
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- An approval by the user
- Rendered plates – they are judged like every plate

## Open Questions
- none
