---
id: ST-238
title: The contact sheet shows a shot's guide frames
type: task
ui: true
priority: could
size: null
risk: low
depends_on: [ST-235]
touches: ["packages/cli/src/board/**", "packages/cli/src/board-contact-sheet.ts", "packages/cli/src/board-http.ts", "packages/cli/src/contact-sheet.ts", "packages/core/src/board-files.ts", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Task
Show a shot's guide frames on the board's contact sheet (RM-ContactSheet, field Guide frames), so the user sees
beside the keyframe which pictures the clip passes through and when. Read only: no approval step and no editing
(user, 2026-12-18).

## Context
The contact sheet is the board's project tab built by `contactSheet()` (ST-058); ST-228 added the blockout to a
card the same way. A guide frame's image is the file ST-235 files, `assets/keyframes/<shot>.guide-<n>.png`. A card of
a shot with guide frames shows the label "Guide frames" and, in the storyboard's order, each guide frame's image
with its seconds after the shot's start ("2.0 s"). A guide frame whose image is not filed yet shows "Guide frame
<n> not generated yet" with its seconds. UI words are English like the rest of the board.

## Acceptance Criteria
- [ ] A card of a shot with two filed guide frames shows the label "Guide frames" and both images after the
      keyframe, in order, each with its seconds after the shot's start with one decimal.
- [ ] A guide frame without a filed image shows "Guide frame <n> not generated yet" and its seconds.
- [ ] A shot without guide frames shows no guide frame element.
- [ ] The board serves the guide frame images through its whitelist of project files.
- [ ] Tests for the read model (filed, not generated, none) and the whitelist; `npm test`, `npm run typecheck` and
      the gate are green.

## Out of Scope
- Changing a guide frame or its moment on the board; a Ripple trigger on the board

## Open Questions
- none
