---
id: ST-269
title: The contact sheet shows world shots and the state of their world render
type: task
ui: true
priority: should
size: null
risk: low
depends_on: [ST-261, ST-264]
touches: ["packages/cli/src/board-contact-sheet.ts", "packages/cli/src/board/contact-sheet.js", "packages/cli/src/board-shot-detail.ts", "packages/cli/src/contact-sheet.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Context
Feature `meridian`, RM-ContactSheet (field World render). The user decided (2026-12-19): the user sees world shots on
the board – on the contact sheet, with their still – and approves nothing. Entry: the contact-sheet tab of a
project's page, where every shot is a card. The card's one job for a world shot: show that this shot comes from a
set world, what it looks like, and whether what is shown is the final picture. UI words (English): the source label
"World", the chips "not rendered", "changed" and "draft". The board never refreshes by itself and never redraws
under the user's hands (G9, G12 in `docs/product/ux-guidelines.md`): the card follows the existing cards. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Give a world shot its card on the board's contact sheet and its colour on the SVG contact sheet.

## Acceptance Criteria
- [ ] A world shot's card shows the source "World" in a colour of its own (also in `contact-sheet.ts`'s legend), the set's name, and the still; without a clip the still is the pending card
- [ ] It shows the chip "not rendered", "changed" or "draft" from ST-261's function, and no chip for a current final world render
- [ ] A click on the still plays the clip of the master's orientation, as a blockout's preview plays; the shot detail shows both clips when both exist and the world direction's note
- [ ] A project without world shots shows no trace of the feature
- [ ] Tests pin the card data for the four states
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Starting a world render from the board
- The plan viewer (ST-270)

## Open Questions
- none
