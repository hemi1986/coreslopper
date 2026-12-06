---
id: ST-145
title: The user pulls the 7-day numbers of YouTube Shorts by API
type: domain
context: BC-Release
aggregate: AGG-ShortMeasurements
command: CMD-PullShortMeasurements
ui: false
priority: could
size: null
risk: null
events: [EVT-ShortMeasurementsPulled, EVT-ShortMeasurementPullRefused]
depends_on: [ST-138, ST-139, ST-144]
labels: [feature:short-hooks, auth]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user with many posted Shorts, I want one command to fetch the 7-day numbers YouTube offers by API, so that I
only type the one figure no API has.

## Context
The user asked for this story on 2026-12-06 (Q14); it is optional and comes after the hand entry. Evidence:
`docs/research/shorts-retention-analytics.md`.

- **Adopted:** the YouTube Analytics API returns `views`, `engagedViews` and `averageViewPercentage` per video (F3,
  F7), with day granularity and a delay of 48–72 h (F6); it needs `yt-analytics.readonly` (F5, HS-279, ST-144).
- **Rejected:** pulling "viewed vs. swiped away" (in no API, F2), the 48 h point (the data is late and day-granular,
  F6), the second of the steepest drop (the retention report's support for Shorts is undocumented, F4), and TikTok
  or Instagram pulls (other consents, and TikTok drafts carry no post id, F11, F12).

`npm run cli -- short-numbers pull [--project <slug>] [--mock]`, a user command, never a stage:

- It looks at every posted YouTube Short (`short:<name>:youtube` with a done mark) of the project, or of every
  publicly released project, whose post's calendar time is at least 10 days ago: 7 days plus the API's 72 hours.
  A younger post is skipped and named (`<slug>/<name>: posted <n> days ago; the 7-day numbers come after 10`).
- The video is the one of the post's live URL or of its publish or autopilot log entry. A Short without either is
  skipped and named (`<slug>/<name>: no video id; enter the live URL on the board`).
- It asks for the three metrics from the publish day to seven days after it and fills the `7d` point: only fields
  that are empty. A number the user entered stays. A point the pull creates is `by: api` with the hours of the
  post's day 7.
- A pulled measurement without a viewed percentage is incomplete: the card shows the pulled numbers and still asks
  for "Viewed", and the measure event stays open (ST-139).
- Without a YouTube token that has the analytics scope the command fails before any request:
  `YouTube is not authorized for analytics. Run: npm run cli -- publish-auth youtube`. When Google refuses a call,
  the command stops and prints Google's message.
- Every changed project's measurements are written under its release lock, and `learnings/shorts.md` is written
  again (ST-140). `--mock` uses the mock provider and no network, as `publish --mock` does.

## Acceptance Criteria

Scenario: The pull fills an open 7-day point
  Given a music video whose YouTube Short "Z1-works" was posted 12 days ago with the live URL "https://www.youtube.com/shorts/abc123XYZ_0" and has no "7d" measurement, and an API that reports 1500 views, 900 engaged views and 31.4 average percentage viewed
  When the user runs short-numbers pull
  Then the "7d" measurement of "short:Z1-works:youtube" has the views 1500, the engaged views 900 and the average percentage viewed 31.4, by the API
  And it has no viewed percentage, and the event "measure:Z1-works:7d" has no done mark

Scenario: A number the user entered stays
  Given the same Short with a "7d" measurement by the user of 1400 views, viewed 41.2 and average percentage viewed 30.0, without engaged views
  When the user runs short-numbers pull
  Then the "7d" measurement still has the views 1400 and the average percentage viewed 30.0
  And its engaged views are 900

Scenario: A post younger than ten days is skipped
  Given a music video whose YouTube Short "Z2-deploy" was posted 8 days ago
  When the user runs short-numbers pull
  Then no measurement of "Z2-deploy" is written
  And the command names "Z2-deploy" as posted 8 days ago

Scenario: Without the analytics scope the pull is refused
  Given a YouTube token that has only the upload scopes
  When the user runs short-numbers pull
  Then the command fails with "YouTube is not authorized for analytics. Run: npm run cli -- publish-auth youtube"
  And no request is sent and no measurement is written

## Out of Scope
- Running the pull from the watchdog round or the board
- TikTok, Instagram and X
- The retention curve and the steepest drop

## Open Questions
- none
