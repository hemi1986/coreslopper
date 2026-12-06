---
id: ST-140
title: The workspace keeps one generated Short learnings file
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-129, ST-138, ST-139]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Write `learnings/shorts.md` at the workspace root: the read model `RM-ShortLearnings` in
`docs/domain/events.yaml` (user, 2026-12-06, HS-278, Q12, Q15; ADR 0066, proposed). It is generated, never edited by
hand, and the only thing the agents read about past Shorts.

- **When.** Every saved Short measurement (ST-138, ST-139) writes the file whole; `npm run cli -- short-learnings`
  writes it again by hand. The same records give the same bytes.
- **What.** Every Short of every project in `projects/` that has at least one measurement, newest post first. Per
  Short one section `## <project title> – <Short name>` with:
  - the project's slug, the post's day, the Short's length, loop cut yes or no, the Short it varies (if any), the
    Short opener it starts on or "none" (Short record);
  - the hook line's text (from the timing), the frame-0 sentence, why a stranger stops, the result it applied
    (upload data); a missing value reads "–";
  - the opening check's stopper and first line (Short record);
  - a table of its measurements, one row per platform and measurement point, with that platform's numbers and the
    hours after the post; YouTube rows show the swiped-away share (100 − viewed), and when engaged views are recorded
    they stand beside the views, because a loop cut inflates views (F7);
  - the note.
- The file starts with one paragraph: it is generated, a single result is a hint and not a rule, and numbers of a
  loop cut compare by engaged views.
- With no measured Short the file says "No measured Short yet."
- `update` leaves `learnings/` alone: it is the workspace's own, like `gpu/rentals.json`.

## Acceptance Criteria
- [ ] Saving a measurement on the board writes `learnings/shorts.md` with that Short's section, hook line text, frame-0 sentence, length and numbers (test)
- [ ] Two projects with measured Shorts are listed newest post first; a Short without a measurement is left out (test)
- [ ] `short-learnings` on unchanged records writes the same bytes (test)
- [ ] A Short without upload data or without a Short record is listed with "–" in the missing places, not skipped (test)
- [ ] `workspace/AGENTS.md` (workspace map, commands) and `docs/glossary.md` (**Short Learnings**) name the file and the command; `scripts/runtime-files.mjs` and the `update` tests show that `learnings/` is not part of the runtime

## Out of Scope
- Charts, a board view of the learnings, or an export
- Conclusions drawn by code; the agents and the user read the numbers

## Open Questions
- none
