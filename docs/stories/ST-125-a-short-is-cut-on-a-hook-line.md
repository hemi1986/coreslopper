---
id: ST-125
title: A Short is cut on a hook line and keeps a record of its cut
type: domain
context: BC-Render
aggregate: AGG-Short
command: CMD-CutShort
ui: false
priority: must
size: null
risk: null
events: [EVT-ShortCut, EVT-ShortRefused]
depends_on: []
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user releasing a music video, I want a Short to start on its hook line, aim at 10–20 seconds and remember how it
was cut, so that it opens on the punchline instead of the setup and later checks know what they are looking at.

## Context
Measured on a released Short (0:32): 61.1 % swiped away, the title line came at second 16. `short` aimed at 30–50 s
and at section boundaries (`SHORT_TARGET_SECONDS`, HS-149). Decided by the user on 2026-12-06 (HS-272, Q1–Q3);
ADR 0066 (proposed).

- **Short target.** `shorts.target_seconds: { min, max }` in `config/defaults.yaml`; 10 and 20 when unset. The
  defaults schema refuses `min` under 1, `max` over 60 and `min` not below `max`. A cut outside the target is written
  and warns `<d> s is outside the <min>–<max> s target.` Over 60 s stays refused.
- **Start line.** `--from line:<id>` or `--from word:<line>:<n>`, with the edge `start` and no offset, names the line
  the Short starts on. Any other time point cuts too and warns
  `The Short does not start on a line or word: "<value>" names no hook line.`
- **End.** A resolved end within one frame of a downbeat is clean. Any other end warns
  `The Short does not end on a bar boundary (<end> s); the nearest downbeats are downbeat:<i> (<t> s) and downbeat:<j> (<t> s).`
  For a timing without downbeats (an episode) the end is clean within one frame of a line end and warns
  `The Short does not end on a line end (<end> s).` otherwise.
- **Fades.** The audio fades in for 0.02 s (was 0.15 s: a longer fade eats the first syllable of the hook line) and
  out for 0.4 s. The video has no fade.
- **Short record.** `renders/shorts/<name>.short.json`, written whole in the run that writes the video:
  `version: 1`, `name`, `from` and `to` as given, `start`, `end` and `duration` in seconds, `fps`, `loop: false`,
  `start_line` (only when the start names one), `source: { file: "renders/9x16.mp4", sha256 }` and `cut_at`.
  Writing it whole drops an earlier opening check, and the run deletes that Short's `<name>-opening-*.jpg`
  (ST-127): an opening verdict belongs to one cut.
- Unchanged: the 60 s limit, the name rule, the 9:16 source, and the refusal of a window that reaches into a
  post-credits scene.

Rejected: a fixed 10–20 s rule (no primary source names a best length, F9; the measurements of ST-138 are meant to
correct the default) and refusing a cut that starts off a line (`short` also cuts teasers and tests).

## Acceptance Criteria

Scenario: A Short cut on a hook line records its cut
  Given a music video with a 9:16 render at 30 fps, a timing in which line "l24" starts at 61.50 s and downbeat 40 lies at 76.00 s, and no Short target in config/defaults.yaml
  When the stage runner runs short with --from line:l24 --to downbeat:40 --name Z1-works
  Then renders/shorts/Z1-works-9x16.mp4 lasts 14.50 s and no warning is printed
  And renders/shorts/Z1-works.short.json names the start 61.5, the end 76, the duration 14.5, the start line "l24", loop false and the sha256 of renders/9x16.mp4
  And the audio fades in for 0.02 s and out for 0.4 s

Scenario: A cut outside the Short target warns with the configured range
  Given the same music video and config/defaults.yaml with the Short target min 12 and max 18
  When the stage runner runs short with --from line:l24 --to 86.5 --name Z1-works
  Then the Short is written with a duration of 25.00 s
  And the warning "25.0 s is outside the 12–18 s target." is printed

Scenario: A start that is no line or word names no hook line
  Given the same music video with a section "chorus_1" that starts at 60.00 s
  When the stage runner runs short with --from section:chorus_1 --to downbeat:40 --name Z1-works
  Then the Short is written
  And the warning names "section:chorus_1" as naming no hook line
  And the Short record has no start line

Scenario: An end off the bar boundary warns
  Given the same music video with downbeats at 74.00 s and 76.00 s
  When the stage runner runs short with --from line:l24 --to 75.30 --name Z1-works
  Then the Short is written
  And the warning says the Short does not end on a bar boundary and names downbeat:39 and downbeat:40

## Out of Scope
- The loop cut (ST-126), the Short opener in the record (ST-134), the opening check (ST-127)
- Cutting a Short again when its 9:16 render changed (G-139 stays open; the record now names the render)
- A new cut of Shorts that are already posted

## Open Questions
- none
