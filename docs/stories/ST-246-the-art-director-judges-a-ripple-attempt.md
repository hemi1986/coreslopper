---
id: ST-246
title: The art director judges a Ripple attempt against its edited frame, and the agents know when to ripple
type: task
ui: false
priority: should
size: null
risk: low
depends_on: [ST-245]
labels: [feature:ripple]
feature: ripple
status: in-progress
touches: [packages/cli/src/review-image.ts, packages/cli/src/queue.ts, workspace/.claude/agents/art-director.md, workspace/.claude/skills/ai-clips/**, workspace/AGENTS.md, tests/**]
---

## Context
Feature `ripple`, rule of CMD-GiveVerdict for a Ripple attempt. Ripple renders every frame again, so faces and small
details drift a little (ST-240): a Ripple attempt needs the art director's verdict like a new clip, and in addition a
look at whether the change holds. `review-image --clip <mp4>` finds the clip's EVT-ClipRippled record in
`assets/review/ripples.jsonl` (ST-245) by the attempt file or the clip. The art director then also gets the edited frame and the change, and the
first frame is not measured against the keyframe, because the change may touch the first frame too. The agents learn
when to ripple: a clip that passes but for one detail a frame edit can show, in the final pass, at about 6 minutes per
3 s. Delegated decisions, not reviewed by the user.

## Task
Pass the Ripple record into the clip review, add the Ripple defect to `BLOCKING_DEFECTS` and the art director agent,
and teach `ai-clips` and the workspace `AGENTS.md` when and how to ripple.

## Acceptance Criteria
- [x] `review-image --clip` of a clip with a record in `ripples.jsonl` hands the art director the edited frame and the
      change, and skips the start-frame PSNR check; a test pins both
- [x] `BLOCKING_DEFECTS` and `workspace/.claude/agents/art-director.md` name the Ripple defect: a change that does not
      hold from the first frame to the last, or a Ripple that changes more than the change asks; a test pins the text
- [x] `ai-clips` (`SKILL.md`, the review loop) says when to ripple instead of regenerating and gives the command, its
      time on 16 GB and its final-pass use; `workspace/AGENTS.md` names the command
- [x] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- A Ripple requeued automatically from a verdict

## Open Questions
- none
