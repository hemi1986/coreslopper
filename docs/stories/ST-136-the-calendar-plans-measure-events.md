---
id: ST-136
title: The release calendar plans two measure events per Short
type: domain
context: BC-Release
aggregate: AGG-ReleaseCalendar
command: CMD-PlanReleaseCalendar
ui: false
priority: should
size: null
risk: null
events: [EVT-ReleaseCalendarPlanned]
depends_on: []
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: in-progress
---
## Story
As a user who posts Shorts, I want my release calendar to remind me 2 and 7 days after each Short to enter its
numbers, so that the 48-hour figure is read while it still is the 48-hour figure.

## Context
The platforms show numbers "since publication"; the 48 h state cannot be read later, and no API delivers it in time
(F6 in `docs/research/shorts-retention-analytics.md`). Decided by the user on 2026-12-06 (HS-278, Q11); the event's
shape by recommendation, not reviewed by the user.

- For every Short of the calendar (an item with events of the step `short`), `buildCalendar` plans two events of the
  new step `measure`: `measure:<name>:48h` two days and `measure:<name>:7d` seven days after the Short's slot day,
  at `steps.task_time` (10:00 by default), with the Short as their item and the platform of the Short's first
  platform (`shorts` for YouTube).
- Their labels are `Enter numbers: <name> (48 h)` and `Enter numbers: <name> (7 d)`; the board's German texts say
  `Zahlen eintragen: <name> (48 h)` and `(7 Tage)`.
- A measure event whose time has passed when the calendar is planned is left out. One that is already in the
  calendar is kept with its time, like any event, while the release day stays. Skip days do not move it.
- `measure` sorts after `short` in the step order. The events appear in `calendar.ics` and `texts/release-plan.md`
  like the task `links`.
- A meme and a short episode have no Shorts and get no measure event.

## Acceptance Criteria

Scenario: A Short gets its two measure events
  Given a music video whose Short "Z1-works" has its slot on 2027-01-08, a release schedule with the task time 10:00 in Europe/Berlin, and today is 2027-01-04
  When the user plans the release calendar
  Then the calendar has the event "measure:Z1-works:48h" on 2027-01-10 at 10:00 and "measure:Z1-works:7d" on 2027-01-15 at 10:00
  And both have the step "measure" and the item "Z1-works"

Scenario: A measure time that has passed is left out
  Given the same music video whose calendar already holds the Short's events but no measure events, and today is 2027-01-12
  When the user plans the release calendar
  Then the calendar has "measure:Z1-works:7d" and no "measure:Z1-works:48h"

Scenario: A planned measure event is kept
  Given the same music video whose calendar already has "measure:Z1-works:48h" on 2027-01-10 at 09:00, moved by the user, and today is 2027-01-12
  When the user plans the release calendar
  Then the calendar still has "measure:Z1-works:48h" on 2027-01-10 at 09:00

Scenario: A meme gets no measure event
  Given a meme with its three posts on the release day
  When the user plans the release calendar
  Then the calendar has no event of the step "measure"

## Out of Scope
- What the autopilot and the board do with a measure event (ST-137)
- Measure events for the main video, a meme or a short episode
- Other measurement points than 48 h and 7 d

## Open Questions
- none
