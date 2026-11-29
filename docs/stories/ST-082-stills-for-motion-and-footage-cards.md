---
id: ST-082
title: The contact sheet shows a still for motion and footage shots
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
labels: [feature:shot-workbench]
feature: shot-workbench
status: in-progress
---

## Task
Feature `shot-workbench`, decided by the user on 2026-11-29. Every card of the contact sheet shows a picture, not only
the AI shots.

- A motion or mixed shot gets a still of its middle frame, rendered with Remotion's `renderStill` from the project's
  composition (as `thumbnail` and `qa` do). A footage shot gets its middle frame with `clipFrame`.
- Stills are written to `review/stills/<shot>.png`, never to `assets/keyframes/` (that is the generation's input).
- The contact sheet tab gets a button "Render stills" that renders the missing and outdated stills in the background
  and streams progress like the GPU rent; the user refreshes to see them (ADR 0049). A still is outdated when the
  storyboard or the shot's asset is newer than it.
- A card without a keyframe shows its still, marked with a small "Still" chip; without either it shows the placeholder
  as today. An AI shot with a keyframe shows the keyframe as today.
- CLI: `contact-sheet <project> --stills` does the same.

## Acceptance Criteria
- [ ] After "Render stills", a motion card and a footage card show a picture with the "Still" chip
- [ ] `assets/keyframes/` is unchanged after a stills run
- [ ] A second run renders only stills older than the storyboard or the shot's asset
- [ ] A failing still (e.g. an unknown component) shows its error on the card and the run goes on with the next shot
- [ ] Texts in German and English

## Out of Scope
- Stills for every frame or an animated preview
- Rendering stills automatically on every storyboard change

## Open Questions
- none
