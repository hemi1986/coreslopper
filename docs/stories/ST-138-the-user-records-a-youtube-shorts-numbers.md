---
id: ST-138
title: The user records a YouTube Short's numbers on its post card
type: domain
context: BC-Release
aggregate: AGG-ShortMeasurements
command: CMD-RecordShortMeasurement
ui: true
priority: should
size: null
risk: null
events: [EVT-ShortMeasured, EVT-ShortMeasurementRefused]
depends_on: [ST-125]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user who posted a Short on YouTube, I want to enter its numbers on its post card 48 hours and 7 days after the
post, so that what the platform says about a hook comes back into the workspace.

## Context
Nothing comes back from the platforms today. YouTube's "viewed vs. swiped away" figure is in no API (F2), so the
entry is by hand (user, 2026-12-06, HS-278, Q10, Q11, Q13); ADR 0066 (proposed). `ui: true`; G1 (desktop), G9 (no
refresh by itself: the card shows the saved numbers as the answer to the save).

- **Entry point and job.** The post card of a Short on the YouTube Shorts tab of a project's release view, where
  the user ticks "posted" and enters the live URL. Once the post has its done mark, the card shows the block
  **Numbers** with the two measurement points **48 h** and **7 d**. Before that the block is not shown.
- **Empty.** A point without numbers reads "No numbers yet. Read them in YouTube Studio → Analytics → Engagement."
  and shows its form.
- **Fields of a point**, typed as YouTube Studio shows them: surrounding spaces and a trailing `%` are dropped, a
  comma or a point is the decimal mark, values are stored with one decimal.
  - Views: required, digits only, 0 to 999,999,999,999. "Views: a whole number from 0, e.g. 748."
  - Viewed (not swiped away): required, 0–100. "Viewed: a percentage from 0 to 100, e.g. 38.9."
  - Average percentage viewed: required, 0–1000 (loops push it over 100).
    "Average percentage viewed: a percentage from 0, e.g. 26.5."
  - Engaged views: optional, digits only, at most the views. "Engaged views: a whole number, at most the views."
  - Second of the steepest drop: optional, 0 to the Short's length.
    "Steepest drop: a second between 0 and <length>."
- **Rejected.** A save with a wrong field writes nothing; the answer names every wrong field with its text, and the
  form keeps what was typed. A save for a post without a done mark is refused with "Mark the post as posted first."
- **Saved.** `review/short-measurements.json` (written under the release lock) holds, per calendar event id
  (`short:<name>:youtube`) and point, the numbers, `entered_at`, `by: user`, and `hours_after_post`: the whole hours
  from the event's calendar time to the entry. A late entry is taken as it is. The card then shows the numbers, the
  swiped-away share (100 − viewed) and "entered after <n> h". Saving a point again replaces it.
- The board's texts exist in English and German like its other texts.

## Acceptance Criteria

Scenario: The user saves a YouTube Short's 48-hour numbers
  Given a music video whose event "short:Z1-works:youtube" is planned for 2027-01-08 at 18:00 and has its done mark, and now is 2027-01-10 at 19:10
  When the user saves the point "48h" with the views "748", viewed "38,9", average percentage viewed "26,5 %", engaged views "512" and the steepest drop "4"
  Then the Short measurements hold for "short:Z1-works:youtube" at "48h" the views 748, viewed 38.9, average percentage viewed 26.5, engaged views 512 and steepest drop 4.0
  And the measurement is by the user and 49 hours after the post

Scenario: A wrong number is named and nothing is saved
  Given the same post and no measurement
  When the user saves the point "48h" with the views "1.2k", viewed "138" and average percentage viewed "26.5"
  Then the save is refused and names "Views: a whole number from 0, e.g. 748." and "Viewed: a percentage from 0 to 100, e.g. 38.9."
  And the Short measurements are unchanged

Scenario: Numbers for a post that is not marked posted are refused
  Given a music video whose event "short:Z2-deploy:youtube" has no done mark
  When the user saves the point "48h" with the views "100", viewed "50" and average percentage viewed "40"
  Then the save is refused with "Mark the post as posted first."
  And the Short measurements are unchanged

Scenario: Saving a point again replaces it and keeps the real hours
  Given the post "short:Z1-works:youtube" planned for 2027-01-08 at 18:00 with a "7d" measurement of 900 views, and now is 2027-01-17 at 02:00
  When the user saves the point "7d" with the views "1204", viewed "41.2" and average percentage viewed "30"
  Then the "7d" measurement has the views 1204 and no engaged views
  And it is 200 hours after the post

## Out of Scope
- TikTok and Instagram numbers, the note and the measure event's done mark (ST-139)
- The Short learnings file (ST-140) and the API pull (ST-145)
- Numbers of the main video, a meme or a short episode; X

## Open Questions
- none
