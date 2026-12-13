# Acceptance – ST-162: The agent panel shows what waits for the user
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-agent` → 2 files, 27 passed, 0 failed · Preview: none

Type `task` (fast lane): tests are not titled `ST-162: <scenario>`, so `check-scenarios.ts` reports 0/4 as INFO only. Traceability is by content, below.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| An open question is shown as its surface | `shows an open question as a card…` (tests/board-agent-panel.test.ts), `shows an open question with its title…` (tests/board-agent.test.ts) | Yes. Server read model from files; renderer asserts the title, "asked 2 min ago · terminal session", the three image srcs, the labels, "Use this still" and "Dismiss" as literals. The button is disabled until a radio is chosen, then enabled. The renderer is driven by a fake DOM, not a browser. | OK |
| A project with nothing open says so | `says so when nothing waits`, `is not shown while nothing waits`, `shows no answered or dismissed question…` | Yes. The empty text is a literal, an answered question is excluded, and the chip returns null. | OK |
| A question the board cannot show offers only Dismiss | `shows a question it cannot show…`, `names a question file that is not valid JSON…` | Yes. The card text starts with "This question cannot be shown:" and the only button is Dismiss. | OK |
| The Agent chip counts what waits in every project | `counts what waits and lists each project…` (panel), `counts the open questions of every project and series` (server) | Yes. Total 3, per-project counts, and the links to the panel. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from the message catalogs, en and de | yes | `addStrings` in agent.js with both languages; German words are consistent with the board ("Aktualisieren", "Verwerfen") | OK |
| Docs: board.md and both guides | yes | board.md and the board-guide.de.md section are in the diff, and board-guide.md has +4 lines | OK |
| Shared page frame / design size | yes | A `.frame` with `main` and an `aside`; panel `clamp(320px, 30vw, 420px)`, so 420 px at the design size | OK |
| No new build step or CSP change | yes | Static modules (agent.js, surface.js); a test asserts DOM nodes are built and never HTML | OK |
| Safety of file paths and surfaces | yes | `validateSurface` with an `exists` check; project slug checked with `SLUG` against the listed dirs, otherwise a ValidationError (no 5xx for an unknown slug); question files over 512 KB are not read | OK |
| Journal entry for commands | no | read-only story | n/a |
| Lists fast with realistic data | yes | One readdir per project; 5-card cap with "Show all" | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| A series has no contact sheet, so a ShotRef gets no link | Story says the ShotRef links to the contact sheet; the test covers the series case (`links no shot`) | no fix – sensible |
| An unreadable file counts in the chip and is ordered by mtime | Not stated; documented in board.md | no fix – consistent with the "Dismiss only" scenario |
| Chip data is read on every nav draw, so one extra directory scan per route change | none | no fix – cheap |
| Minor: `docs/board.md` says "Answering and dismissing are not part of the board yet" | Correct for this story, but it goes stale with ST-163/164 | no fix – those stories update it |

No merge blockers found: the read routes are GET only, the slug is checked, and malformed or oversized files give an "unreadable" card, not a 5xx.

## Verdict
accepted
