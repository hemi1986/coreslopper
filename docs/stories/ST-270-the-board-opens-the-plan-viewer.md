---
id: ST-270
title: The board opens Meridian's plan viewer in a sandbox
type: task
ui: true
priority: should
size: null
risk: high
depends_on: [ST-257, ST-261, ST-269]
touches: ["packages/cli/src/release-board.ts", "packages/cli/src/board-http.ts", "packages/core/src/board-files.ts", "packages/cli/src/board-contact-sheet.ts", "packages/cli/src/board/**", "packages/cli/src/board-production.ts", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md, https://www.w3.org/TR/CSP3/#directive-sandbox]
status: ready-for-human-review
---

## Context
Feature `meridian`, ADR 0075 decision 9, HS-309, rule of CMD-OpenBoardFile. The user decided (2026-12-19): the board
links a "3D world" hint to Meridian's plan – the floor plan and the frame view of each camera. The plan viewer is
one self-contained HTML file that draws with an inline script and fetches nothing (F7 in `docs/research/meridian-studio.md`); the board's file
routes send `sandbox` without scripts, so it would stay blank there. A route of its own serves exactly two file
names per project or canon – `review/worlds/plates.html` (ST-257) and `review/worlds/shots.html` (ST-261) – with
`content-security-policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:;
form-action 'none'; base-uri 'none'; sandbox allow-scripts` and `x-content-type-options: nosniff`. `sandbox`
without `allow-same-origin` gives the page an opaque origin (CSP3 §6.3.2): no cookie, no storage and no request to
the board; `default-src 'none'` forbids every fetch. What remains: a script in the page can navigate its own tab.
The file is written by Meridian from the workspace's own set worlds, and the tab is opened with
`rel="noopener noreferrer"`. Entry: the contact-sheet tab and the series view. Empty case: no file, no link.
Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Task
Add the plan viewer route and its links.

## Acceptance Criteria
- [ ] `GET` of the new route answers the two file names with the header above, for a project and for a canon; a test pins the header to the character
- [ ] The route takes a project or series id the board knows and one of the two names – no other path part reaches the disk; any other name, `..`, an encoded slash or an unknown project is 404; tests pin each
- [ ] The same file through the existing file routes still gets the policy without scripts; a test pins it
- [ ] The contact-sheet tab shows "3D world · Plan" above the cards when `review/worlds/shots.html` exists, and a project's or series' view lists its set worlds by set name with "Plan" when `review/worlds/plates.html` exists; both open a new tab; without the file there is no link
- [ ] ADR 0030's rule stays in the code's comment for every other served file
- [ ] `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Embedding the viewer in a board page
- Serving Meridian's `Studio.html` review player
- An approval of a set world

## Open Questions
- none
