---
id: ST-133
title: A storyboard of a project that cuts Shorts marks three Short openers
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: [ST-132]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user making a music video, I want validation to insist on three Short openers while the storyboard is being
written, so that the hook lines are chosen before money goes into keyframes, and my finished projects keep
validating.

## Context
Decided by the user on 2026-12-06 (HS-272, Q2); the exemptions by recommendation, not reviewed by the user.

- **Who needs openers.** A project that cuts Shorts and is released publicly: a music video, or an episode over
  180 s, with a 9:16 format, whose `distribution` is not `internal` and that is no demo (`releasedPublicly`). A meme,
  a short episode, an episode that posts its vertical version and a project without a 9:16 format cut no Shorts and
  need none.
- **The rule.** At least three shots with `shortOpener: true`, starting on three different lines. Two openers on one
  line count as one line.
- **Fail or warn.** While the `storyboard` stage is not `done` in `state.json` (pending, running, failed or reset),
  fewer fail validation. Once the stage is `done`, the same finding is a warning, so a storyboard finished before
  this rule keeps validating, rendering and releasing. The text is the same in both cases:
  `The storyboard marks <n> Short openers on <m> lines; a project that cuts Shorts needs 3 on 3 different lines (shortOpener: true).`
- A project that needs no opener may still mark one; ST-132 checks it.

Fixtures and the demo: the demo is exempt as a demo. Test projects with an open storyboard stage get openers or
the stage they are meant to be in.

## Acceptance Criteria

Scenario: Three openers on three lines validate
  Given a public music video with a 9:16 format whose storyboard stage is running and whose storyboard marks Short openers on the lines "l8", "l24" and "l40"
  When the stage runner validates the project
  Then the storyboard validates without a warning about Short openers

Scenario: Fewer openers fail while the storyboard is being written
  Given the same music video, but the storyboard marks Short openers on "l8" and "l24" only
  When the stage runner validates the project
  Then validation fails with "The storyboard marks 2 Short openers on 2 lines; a project that cuts Shorts needs 3 on 3 different lines (shortOpener: true)."

Scenario: A finished storyboard only warns
  Given a public music video with a 9:16 format whose storyboard stage is done and whose storyboard marks no Short opener
  When the stage runner validates the project
  Then the storyboard validates
  And the warning "The storyboard marks 0 Short openers on 0 lines; a project that cuts Shorts needs 3 on 3 different lines (shortOpener: true)." is reported

Scenario: An internal project needs no opener
  Given a music video with distribution internal whose storyboard stage is running and whose storyboard marks no Short opener
  When the stage runner validates the project
  Then the storyboard validates without a warning about Short openers

## Out of Scope
- A backfill of openers into finished storyboards
- A song too short for three Shorts of the target length (the agent marks the three best lines; the cut warns)

## Open Questions
- none
