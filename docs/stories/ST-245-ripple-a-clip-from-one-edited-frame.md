---
id: ST-245
title: Ripple a clip from one edited frame
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-RippleClip
ui: false
priority: should
size: null
risk: medium
events: [EVT-ClipRippled]
depends_on: [ST-244]
labels: [feature:ripple]
feature: ripple
status: done
touches: [packages/cli/src/**, packages/providers/src/mock.ts, tests/**]
---

## Story
As an ai-clips agent, I want to change one detail of a clip by editing one of its frames, so that a clip that is
right but for that detail needs no new generation from scratch.

## Context
Feature `ripple`, rules of CMD-RippleClip; spike results in `docs/research/ripple-spike/README.md`. `ripple [project] --clip <mp4> --at <seconds> --prompt <change>` with
`--refs <images>` (extra references for the edit), `--shot <id>` (the subject in `verdicts.jsonl`), `--attempt <n>`,
`--out <mp4>` and `--replace`, built like `patch` (`packages/cli/src/patch.ts`). It extracts the frame at the second,
edits it whole as an `editImage` item (role `image.edit`, the clip's frame as `image 1`), runs ST-244's Ripple item
through CMD-RunGenerationBatch (`{ operation: rippleVideo, video, references: [edited frame], rippleAtSeconds }`), and files the result as the next attempt: `<clip dir>/attempts/<clip
name>-a<n>.mp4`, `n` one after the subject's last reviewed attempt, else 2. It appends a record to
`assets/review/ripples.jsonl` (clip, second, change, edited frame, references, attempt, attempt file, subject, time),
which the review reads (ST-246). With `--replace` the attempt also takes the clip's place and the old clip is kept as
the previous attempt. It prints the result as JSON. The flag set and the record are delegated decisions, not reviewed
by the user.

## Acceptance Criteria

Scenario: Ripple makes the next attempt of the shot's clip
  Given the filed 5-second clip "assets/clips/shot-004.mp4" of the shot "shot-004" whose last reviewed attempt is 2
  When the agent ripples it at second 2 with the change "her raincoat is red"
  Then the frame at second 2 is edited with the change and the Ripple item runs with it at second 2
  And the result is filed as "assets/clips/attempts/shot-004-a3.mp4"
  And "assets/review/ripples.jsonl" records the clip, the second, the change, the edited frame and attempt 3

Scenario: A replaced clip keeps the old one as the previous attempt
  Given the filed 5-second clip "assets/clips/shot-004.mp4" of the shot "shot-004" whose last reviewed attempt is 2
  When the agent ripples it at second 2 with the change "her raincoat is red" and --replace
  Then "assets/clips/shot-004.mp4" is the Ripple attempt
  And the old clip is kept as "assets/clips/attempts/shot-004-a2.mp4"

Scenario: A ripple without a change is refused
  Given the filed 5-second clip "assets/clips/shot-004.mp4"
  When the agent ripples it at second 2 with an empty change
  Then it is refused before any generation with "Pass --prompt: what the edit changes in the frame."

Scenario: A second outside the clip is refused before the edit
  Given the filed 5-second clip "assets/clips/shot-004.mp4"
  When the agent ripples it at second 6 with the change "her raincoat is red"
  Then it is refused before any generation with "ripple: the edited frame at 6.0 s lies outside the 5.0 s clip"

## Out of Scope
- A board button for Ripple
- Queueing a Ripple through `queue.json`; the attempt is filed like a region patch
- Judging the attempt (ST-246)

## Open Questions
- none
