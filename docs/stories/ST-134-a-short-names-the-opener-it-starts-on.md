---
id: ST-134
title: A Short names the Short opener it starts on
type: domain
context: BC-Render
aggregate: AGG-Short
command: CMD-CutShort
ui: false
priority: should
size: null
risk: null
events: [EVT-ShortCut, EVT-ShortRefused]
depends_on: [ST-125, ST-132]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user releasing a music video, I want a Short to say whether it starts on one of the storyboard's Short openers,
so that a Short cut somewhere else is noticed and the learnings can tell built openers from accidental ones.

## Context
Decided by the user on 2026-12-06 (HS-272); ADR 0066 (proposed). `short` reads the validated storyboard.

- When the resolved start of the Short lies within one frame of the start of a shot with `shortOpener: true`, the
  Short record gets `opener: <shot id>`.
- When the storyboard marks at least one Short opener and the start matches none, the Short is written, the record
  has no `opener`, and the run warns
  `The Short does not start on a Short opener; the storyboard marks <ids>.`
- A storyboard without Short openers (finished before the rule, or a project that needs none) gives no warning.

## Acceptance Criteria

Scenario: A Short on an opener names it
  Given a music video whose storyboard marks "shot-012" as a Short opener on line "l24" at 61.50 s
  When the stage runner runs short with --from line:l24 --to downbeat:40 --name Z1-works
  Then the Short record names the opener "shot-012"
  And no warning about Short openers is printed

Scenario: A Short beside the openers warns
  Given the same music video with the Short openers "shot-004", "shot-012" and "shot-020" and a line "l30" that starts inside "shot-015"
  When the stage runner runs short with --from line:l30 --to downbeat:52 --name Z2-deploy
  Then the Short is written and its record names no opener
  And the warning "The Short does not start on a Short opener; the storyboard marks shot-004, shot-012, shot-020." is printed

Scenario: A storyboard without openers gives no warning
  Given a music video whose storyboard marks no Short opener
  When the stage runner runs short with --from line:l24 --to downbeat:40 --name Z1-works
  Then the Short is written and its record names no opener
  And no warning about Short openers is printed

## Out of Scope
- Refusing a Short that starts off an opener (the opening check decides, ST-127)

## Open Questions
- none
