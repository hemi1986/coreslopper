---
id: ST-228
title: The contact sheet shows a shot's blockout
type: task
ui: true
priority: could
size: null
risk: low
depends_on: [ST-224]
touches: ["packages/cli/src/board/**", "packages/cli/src/board-contact-sheet.ts", "packages/cli/src/board-http.ts", "packages/cli/src/contact-sheet.ts", "packages/core/src/board-files.ts"]
labels: [feature:blockout-control]
feature: blockout-control
status: in-progress
---

## Task
Show the blockout on the board's contact sheet (RM-ContactSheet, field Blockout), so the user sees the plan of a shot
next to its keyframe and can step in – without an approval step (ADR 0073 decision 7).

## Context
The contact sheet is the board's project tab built by `contactSheet()` (ST-058). A shot that plans a blockout shows
the label "Blockout" on its card. With a current render the card shows the preview's middle frame beside the
keyframe; a click plays the preview, and a toggle switches between preview and control video. Without a render, or
with a stale one, the card says "Blockout not rendered yet" or "Blockout changed since its render". UI words are
English like the rest of the board.

## Acceptance Criteria
- [x] A card of a shot with a current blockout render shows the label "Blockout" and the preview's middle frame; a
      click plays the preview, the toggle plays the control video of the blockout's type.
- [x] A card of a shot that plans a blockout without a render shows "Blockout not rendered yet"; with a stale render
      "Blockout changed since its render".
- [x] A shot without a blockout shows no blockout element.
- [ ] The board serves the blockout videos through its whitelist of project files and nothing else of
      `assets/blockouts/`.
- [ ] Tests for the read model (the three card states) and the whitelist; `npm test`, `npm run typecheck` and the
      gate are green.

## Out of Scope
- An approval button; editing a blockout on the board

## Open Questions
- none
