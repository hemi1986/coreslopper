---
id: ST-143
title: QA and the release skill handle Short variants
type: task
ui: false
priority: could
size: null
risk: null
depends_on: [ST-130, ST-131, ST-140, ST-142]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Make the Short variant (ST-142) part of the Short pick, the QA rows and the learnings (user, 2026-12-06, HS-277,
Q8). Load `writing-for-agents` first for the skill text.

- **`video-qa/release.md`:** after the three hook lines, cut one Short variant of the hook line the agent trusts
  most: the same hook line, another start (a line earlier, or a word later), its own name
  (`<Letter>4-<word>-b`), its own opening check, listed last in `upload.yaml` with `variant_of`. A variant that is
  judged `SWIPE` is dropped without a note.
- **QA, `Short hooks`:** two Shorts on one hook line fail only when neither is a variant of the other. A variant
  fails when its `hook.line` is not its original's (`<v>: a variant of <o> must share its hook line`), when that
  line's start does not lie inside the variant's window (`<v>: the hook line <id> is not in its window`), or when it
  starts within one frame of the original's start (`<v> starts where <o> starts`). The rule "hook line equals the
  record's start line" (ST-130) holds for the original only.
- **QA, `Shorts`:** three Shorts means three that are no variants; `PASS` names the variants separately
  (`3 Shorts and 1 variant`).
- **Calendar:** a variant listed after its original gets a later slot day.

## Acceptance Criteria
- [ ] `release.md` describes the variant as the fourth Short with the rules above
- [ ] `Short hooks` is PASS for three Shorts and a variant that starts a line before its original's hook line, and FAIL with the texts above for a variant on another hook line, without the hook line in its window, or with the original's start (test)
- [ ] Two Shorts and one variant: `Shorts` is WARN "2 of 3" (test)
- [ ] The planned calendar puts a variant's `short` events on a later day than its original's (test)
- [ ] The learnings section of a variant names the Short it varies (ST-140 lists the field; test)

## Out of Scope
- More than a comparison by eye in the learnings; no statistics
- Requiring a variant: a release without one is complete

## Open Questions
- none
