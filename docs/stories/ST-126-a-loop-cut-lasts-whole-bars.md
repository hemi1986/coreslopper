---
id: ST-126
title: A loop cut lasts whole bars and has no fade-out
type: domain
context: BC-Render
aggregate: AGG-Short
command: CMD-CutShort
ui: false
priority: must
size: null
risk: null
events: [EVT-ShortCut, EVT-ShortRefused]
depends_on: [ST-125]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user releasing a music video, I want to cut a Short that a player can repeat without a hole in the beat, so that
a viewer who stays hears the hook line come round again instead of a faded ending.

## Context
Every Short fades out for 0.4 s today, so no Short can loop. Decided by the user on 2026-12-06 (HS-276, Q9, Q15).
The loop cut is a choice per Short, not the default: no primary source says a loop is rewarded or plays seamlessly
(F9, F10 in `docs/research/shorts-retention-analytics.md`), and replays inflate views but not engaged views (F7).

`short … --loop`:

- **Whole bars.** A hook line often begins as a pickup shortly before a downbeat. Let `d` be the first downbeat at
  or after the start, and `p = d - start`. The end moves to `e - p`, where `e` is the downbeat after `d` that lies
  nearest to the resolved `--to` (the earlier one on a tie; at least one bar). The Short then lasts the bars from `d`
  to `e`, and the beat stays in step when the player jumps back.
- The run prints `Loop: end moved from <a> s to <b> s (<n> bars).`, or `Loop: <n> bars.` when nothing moved.
- **Fades.** No fade-out; the fade-in stays 0.02 s, enough against a click. The video has no fade, so the last
  frame cuts to the first.
- The moved end obeys the 60 s limit and the song's end like any end, with the existing messages.
- A timing without downbeats (an episode) refuses `--loop`:
  `--loop needs bars, and this timing has no downbeats.` Nothing is written.
- The Short record has `loop: true` and `bars: <n>`. The bar-boundary warning of ST-125 does not apply to a loop
  cut.

## Acceptance Criteria

Scenario: A loop cut lasts whole bars from its start
  Given a music video at 30 fps whose timing has a downbeat every 2.00 s from 0 s and a line "l24" that starts at 61.50 s
  When the stage runner runs short with --from line:l24 --to 77.80 --name Z1-works --loop
  Then the Short starts at 61.50 s, ends at 77.50 s and lasts 16.00 s
  And "Loop: end moved from 77.80 s to 77.50 s (8 bars)." is printed
  And the Short record has loop true and 8 bars

Scenario: A loop cut has no fade-out
  Given the same music video
  When the stage runner runs short with --from line:l24 --to 77.80 --name Z1-works --loop
  Then the audio of the Short fades in for 0.02 s and has no fade-out

Scenario: A timing without downbeats refuses a loop cut
  Given an episode over 180 s with a 9:16 render and a timing without downbeats
  When the stage runner runs short with --from line:s2-l3 --to line:s2-l5:end --name E1-door --loop
  Then the run fails with "--loop needs bars, and this timing has no downbeats."
  And no file is written in renders/shorts/

Scenario: A moved end after the song is refused
  Given a music video with a post-credits scene whose song ends at 78.20 s, a downbeat every 2.00 s and a line "l24" that starts at 61.50 s
  When the stage runner runs short with --from line:l24 --to 79.90 --name Z1-works --loop
  Then the run fails because the Short would end at 79.50 s, after the song ends at 78.20 s
  And no file is written in renders/shorts/

## Out of Scope
- Making the loop cut the default; choosing it is the agent's call per Short (ST-131)
- A visual match of the last and the first frame
- Removing the encoder's own padding at the loop point in a platform's player

## Open Questions
- none
