---
id: ST-137
title: Measure events are the user's tasks on the board and nothing the autopilot posts
type: task
ui: true
priority: should
size: null
risk: null
depends_on: [ST-136]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
A calendar event of the step `measure` (ST-136) is a reminder, not a post. Make the readers of the calendar treat
it so (`AGG-ReleaseCalendar` in `docs/domain/events.yaml`; user, 2026-12-06, Q11).

- **Autopilot:** `release-run` never posts a measure event and never reports it as stuck or missing access;
  `release-run --plan` does not list it; it is no blocker of an approval and does not count in "<a> posts go out by
  API, <m> stay with you".
- **Release board:** the event is a card on its platform's tab with its label, its time and the done checkbox, and
  a link that leads to the Short's post card on that tab. It has no files, texts or checklist. The project's
  progress counts it like the task `links`.
- **Release calendar view and `.ics`:** the event is listed with its label.

## Acceptance Criteria
- [ ] `release-run --plan` over a project with due measure events lists none of them, and a `release-run` round posts nothing for them and writes no autopilot log entry (test)
- [ ] An approved release with open measure events shows no blocker and no "needs you" entry because of them (test)
- [ ] The board data of a project gives a measure event a card with label, time and done state and the id of the Short's post card it links to (test)
- [ ] `calendar.ics` has one entry per measure event with its label (test)
- [ ] `docs/board.md` and `docs/publishing.md` say that measure events are the user's reminders

## Out of Scope
- Entering the numbers (ST-138, ST-139)

## Open Questions
- none
