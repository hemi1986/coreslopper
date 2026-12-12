---
id: ST-155
title: review-image judges a motion component from one sheet of rendered stills
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: in-progress
---

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget). In the analysed transcripts a stage runner that
built motion components read 40 to 70 images itself (`renders/still-*.png`, sheets, plates), often the same still
three to six times. The art director already judges images headless in its own context for the queue; a motion
component gets the same, so the runner receives one verdict line instead of the pictures (CMD-GiveVerdict rule).

## Task
- `npm run cli -- review-image projects/<slug> --component <Name> [--attempt <n>] [--focus <text>]`.
- It renders, for each shot that names the component (as `motion.component`, a layer, or an overlay entry), the
  first, middle and last frame in 16:9, 9:16 and 1:1 (the project's formats only), at a reduced still scale, and puts
  them into one labelled sheet `assets/review/sheets/component-<Name>.png` (shot id, frame, format per tile). With
  more than 4 shots it takes the first, the last and two evenly spaced between them.
- The art director judges the sheet with the component's purpose from the storyboard's `components` list and the
  style bible. Blocking defects: clipped text, an element outside a format's safe area, an empty or broken frame, a
  break with the style bible. Everything else is a verdict note.
- The verdict goes to `verdicts.jsonl` with subject `component:<Name>` and prints as JSON like today; a fail exits 2.
- `npm run cli -- verdicts` lists component subjects like shots and references.
- `art-director.md` gets a review axis for a component sheet.

## Acceptance Criteria
- [ ] A component named by two shots renders 6 stills per format into one sheet with a label per tile
- [ ] The verdict is appended with subject `component:<Name>` and the attempt number, and `verdicts` lists it
- [ ] A component no shot names is refused with `No shot names motion component "<Name>".` and renders nothing
- [ ] A component that is not in the registry is refused with `"<Name>" is not in the motion registry.`
- [ ] The renderer is a seam: the tests run with a fake still renderer and a fake art director

## Out of Scope
- Judging a component's motion between frames (only stills)
- Planned components and packages (ST-153, ST-154)

## Open Questions
- none
