---
id: ST-141
title: The storyboard stage and the Short pick read the Short learnings
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-130, ST-131, ST-135, ST-140]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Close the loop: the two places that choose hook lines read `learnings/shorts.md` (ST-140) and say which past result
they apply. Load `writing-for-agents` first (user, 2026-12-06, Q12).

- **Storyboard skill:** read `learnings/shorts.md` when it exists before choosing the Short openers. The
  "Short openers" table of `storyboard.md` gets a column "Applies": the past Short and the number the choice rests
  on (`<project>/<Short>: viewed 38.9 % at 7 d`), or "no measured Short yet".
- **`video-qa/release.md`:** the same before picking the windows; each Short's `hook.applies` in `upload.yaml`
  (ST-129) names the past result.
- Both say: a single result is a hint, not a rule; compare loop cuts by engaged views; never copy a hook line's
  wording from another song.
- **QA:** when `learnings/shorts.md` lists at least one measured Short and a Short's hook has no `applies`, the row
  `Short hooks` is WARN (`<name>: name the past result it applies (hook.applies)`), unless it is FAIL for another
  reason. Without measured Shorts nothing is asked.

## Acceptance Criteria
- [ ] The storyboard skill and `release.md` name `learnings/shorts.md`, the "Applies" column and `hook.applies`, and the three cautions
- [ ] `Short hooks` is WARN for a hook without `applies` when the learnings list a measured Short, and PASS without measured Shorts (test)
- [ ] `docs/pipeline.md` says where the learnings are read

## Out of Scope
- Weighing or ranking past results by code

## Open Questions
- none
