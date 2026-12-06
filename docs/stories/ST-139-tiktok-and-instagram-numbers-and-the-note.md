---
id: ST-139
title: The user records TikTok and Instagram numbers and a note per Short
type: domain
context: BC-Release
aggregate: AGG-ShortMeasurements
command: CMD-RecordShortMeasurement
ui: true
priority: should
size: null
risk: null
events: [EVT-ShortMeasured, EVT-ShortMeasurementRefused]
depends_on: [ST-136, ST-138]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user who posts a Short on TikTok and Instagram too, I want to enter what those apps show and one note of my
own per Short, so that a hook is judged on every platform it ran on and my conclusion is kept beside the numbers.

## Context
The user asked for TikTok and Instagram in the same step (2026-12-06, Q13). Their analytics differ from YouTube's,
so each platform has its own fields instead of forced equality (F11, F12 in
`docs/research/shorts-retention-analytics.md`); which fields, by recommendation, not reviewed by the user. `ui: true`;
the block, its states and the typing rules are those of ST-138.

- **TikTok** (`short:<name>:tiktok`): views required; optional the average watch time in seconds (0–600), the
  watched-full percentage (0–100) and the second of the steepest drop (0 to the Short's length).
  "Average watch time: seconds from 0 to 600." "Watched full video: a percentage from 0 to 100."
- **Instagram** (`short:<name>:instagram`): views required; optional the average watch time in seconds (0–600) and
  the skip rate (0–100). "Skip rate: a percentage from 0 to 100."
- A post on X has no Numbers block; a save for it is refused with "X has no Short numbers."
- **Note.** Each Numbers block shows the Short's one note, "What I take from this", at most 500 characters, trimmed;
  an empty note removes it. It belongs to the Short, not to a platform or point, and is saved with the block's save.
  Over 500 characters: "Note: at most 500 characters."
- **Measure event.** When every platform the Short has a done mark on has a measurement of a point, the Short's
  event `measure:<name>:<point>` gets its done mark, by the user. A YouTube measurement without a viewed percentage
  (a pulled one, ST-145) does not count.

## Acceptance Criteria

Scenario: The user saves a TikTok Short's numbers
  Given a music video whose event "short:Z1-works:tiktok" has its done mark
  When the user saves the point "48h" with the views "2300", the average watch time "6,4" and watched full video "18 %"
  Then the Short measurements hold for "short:Z1-works:tiktok" at "48h" the views 2300, the average watch time 6.4 and watched full 18.0

Scenario: A skip rate over 100 is refused
  Given a music video whose event "short:Z1-works:instagram" has its done mark
  When the user saves the point "7d" with the views "640" and the skip rate "120"
  Then the save is refused with "Skip rate: a percentage from 0 to 100."
  And the Short measurements are unchanged

Scenario: A note belongs to the Short on every platform
  Given the Short "Z1-works" with done marks on YouTube and TikTok
  When the user saves the TikTok point "7d" with the views "2500" and the note "The fire frame holds, the calm frame does not"
  Then the Short measurements hold that note for "Z1-works"
  And the board shows it in the Numbers block of the YouTube card and of the TikTok card

Scenario: The measure event is done once every posted platform has the point
  Given the Short "Z1-works" with done marks on YouTube and TikTok and none on Instagram, a YouTube measurement at "48h", and the open event "measure:Z1-works:48h"
  When the user saves the TikTok point "48h" with the views "2300"
  Then the release status has a done mark by the user for "measure:Z1-works:48h"

## Out of Scope
- A common "stayed" figure across platforms; the learnings show each platform's own numbers (ST-140)
- X, LinkedIn and the microsite
- Pulling TikTok or Instagram numbers by API

## Open Questions
- none
