---
id: ST-127
title: The opening check judges a Short's first two seconds
type: domain
context: BC-Render
aggregate: AGG-Short
command: CMD-CheckShortOpening
ui: false
priority: must
size: null
risk: null
events: [EVT-ShortOpeningJudged, EVT-ShortOpeningCheckRefused]
depends_on: [ST-125]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user releasing a music video, I want every Short's first two seconds judged by someone who knows nothing about
the video, so that a Short a stranger would swipe away is caught before it is posted.

## Context
"Works alone in the first second" is a sentence in the release skill today; nothing checks it. The art director
reads brief and treatment and cannot judge as a stranger. Decided by the user on 2026-12-06 (HS-273, HS-275, Q5,
Q7); ADR 0066 (proposed).

`short-opening <project> --name <short>`:

1. **Frames.** It extracts the frames at 0, 0.5, 1 and 2 s of `renders/shorts/<name>-9x16.mp4`, scaled to 360 px
   width (360x640), as `renders/shorts/<name>-opening-0000.jpg`, `-0500.jpg`, `-1000.jpg` and `-2000.jpg`. A time
   past the Short's end gives its last frame.
2. **Near-black share.** Per frame it measures the share of pixels under 10 % luma, as a number from 0 to 1 with
   two decimals. The number is reported, never a verdict by itself.
3. **Judge.** It runs the opening judge headless in its own context (`claude -p --agent opening-judge`, as
   `review-image` runs the art director) and hands it the four frame files and the four shares, and no other path
   and no word about the project.
4. **Answer.** The judge answers in lines `VERDICT: STAY|SWIPE`, `SEES:`, `STOPPER:`, `WITHOUT_SOUND: yes|no`,
   `FIRST_LINE: hook|setup|none`, `TEXT_READABLE: yes|no|no text`, `SUBJECT_HEIGHT:` (percent of the frame height),
   `EMPTY_OR_DARK:` (percent), `BOTTOM_15:` and `REASON:` (ST-128 writes the agent).
5. **Record.** The command writes `opening` into the Short record: `verdict`, `sees`, `stopper`, `without_sound`,
   `first_line`, `text_readable`, `subject_height`, `empty_or_dark`, `bottom_15`, `reason`, `near_black` (four
   numbers), `frames` (four paths) and `judged_at`. A Short without a Short record, cut before records existed, gets
   one that holds only `version`, `name` and `opening`.
6. It prints the opening check as one JSON line and ends with exit code 0 on `STAY` and 2 on `SWIPE`.

Refused, with nothing written into the record: no Short of that name
(`renders/shorts/<name>-9x16.mp4 is missing; cut it with short first.`), and an answer without `VERDICT: STAY` or
`VERDICT: SWIPE` (`No opening verdict in the judge's answer: <first 200 characters>`). Tests inject the judge; no
test starts `claude`.

## Acceptance Criteria

Scenario: A Short judged STAY keeps its opening check
  Given a music video with the Short "Z1-works" of 14.5 s and its Short record, and an opening judge that answers STAY with the stopper "a burning laptop"
  When the stage runner runs short-opening with --name Z1-works
  Then four JPEGs of 360x640 lie in renders/shorts/ as Z1-works-opening-0000.jpg, -0500.jpg, -1000.jpg and -2000.jpg
  And the judge was given those four files and their four near-black shares and no other path
  And the Short record's opening check has the verdict "STAY", the stopper "a burning laptop" and four near-black shares
  And the command ends with exit code 0

Scenario: A Short judged SWIPE ends with exit code 2
  Given the Short "Z1-intro" without a Short record and an opening judge that answers SWIPE with the reason "a calm room, nothing happens"
  When the stage runner runs short-opening with --name Z1-intro
  Then renders/shorts/Z1-intro.short.json holds the name and an opening check with the verdict "SWIPE" and that reason
  And the command ends with exit code 2

Scenario: An answer without a verdict records nothing
  Given the Short "Z1-works" with a Short record without an opening check and an opening judge that answers "Looks fine to me."
  When the stage runner runs short-opening with --name Z1-works
  Then the command fails with "No opening verdict in the judge's answer"
  And the Short record has no opening check

Scenario: A Short that does not exist is refused
  Given a music video without a Short named "Z9-none"
  When the stage runner runs short-opening with --name Z9-none
  Then the command fails with "renders/shorts/Z9-none-9x16.mp4 is missing; cut it with short first."
  And the opening judge is not started

## Out of Scope
- The judge's instructions (ST-128) and what QA makes of the verdict (ST-130)
- The opening of a meme, a short episode or a vertical version
- A threshold on the near-black share or the subject height (advice until measurements exist, HS-275)

## Open Questions
- none
