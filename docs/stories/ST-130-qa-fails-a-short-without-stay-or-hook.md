---
id: ST-130
title: QA fails a Short whose opening is SWIPE or whose hook is missing
type: task
ui: false
priority: must
size: null
risk: null
depends_on: [ST-125, ST-127, ST-129]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
`qa` checks a Short's size and length only (`checkShorts` in `packages/cli/src/qa.ts`). Add the Short checks of
`CMD-CheckRelease` in `docs/domain/events.yaml` (user, 2026-12-06, HS-272, HS-274, Q2, Q6; ADR 0066, proposed). A
Short judged `SWIPE` is never released, and a release goes on with fewer Shorts instead of stopping.

Two new rows after `Shorts`, for a project whose `Shorts` row is not N/A:

- **`Short openings`**: PASS when every Short's Short record has an opening check with `STAY`
  (`<n> Shorts, all STAY`). FAIL names each other Short: `<name>: SWIPE – <reason>` or
  `<name>: no opening check; run short-opening`.
- **`Short hooks`**: FAIL names each Short
  - whose upload entry has no `hook` (`<name>: no hook in upload.yaml`);
  - whose `hook.line` differs from its Short record's `start_line`, or whose record has none
    (`<name>: hook line <a>, but the Short starts on <b>`);
  - that is longer than the Short target's `max` without `length_reason`
    (`<name>: <d> s is over the <max> s target; give length_reason`);
  - that shares its hook line with another Short (`<a> and <b> open on the same hook line <id>`).
  PASS reads `<n> Shorts on <n> hook lines`. Without `review/upload.yaml` the row is WARN
  (`write review/upload.yaml`).
- Both rows are N/A with `no Shorts yet` when `renders/shorts/` holds no Short, and N/A with
  `the release has started; the Shorts stay as posted` once the release status has a done mark or a live URL (the
  rule of `release-records.ts`).
- **`Shorts`**: fewer than three stays WARN; with `shorts_note` in the upload data the evidence is
  `<n> of 3 in renders/shorts/: <note>` instead of `; run short`.

## Acceptance Criteria
- [ ] Three Shorts with `STAY` and three different hooks: `Short openings` and `Short hooks` are PASS (test)
- [ ] A Short with `SWIPE` and one without an opening check: `Short openings` is FAIL and names both with their texts (test)
- [ ] A Short without `hook`, one whose `hook.line` is not its record's start line, one of 25 s without `length_reason` at the default target, and two Shorts on one hook line: `Short hooks` is FAIL and names each (test)
- [ ] A project with a done mark in its release status: both rows are N/A with "the release has started; the Shorts stay as posted" (test)
- [ ] Two Shorts and `shorts_note: "no third opener in the storyboard"`: `Shorts` is WARN with "2 of 3 in renders/shorts/: no third opener in the storyboard" (test)
- [ ] A short episode and an episode that posts its vertical version keep N/A in every Short row (test)

## Out of Scope
- Short variants in these checks (ST-143) and the `hook.applies` advice (ST-141)
- `release` refusing a Short; QA is the gate, and the stage is complete without a FAIL

## Open Questions
- none
