# Acceptance – ST-166: The board updates live
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-live.test.ts tests/board-live-page.test.ts` → 27 passed, 0 failed; the 36 board, runtime-files and package-boundaries test files → 410 passed; `npm run typecheck` green; `lint-story ST-166` green · Preview: none

The story is a `task` (fast lane): `check-scenarios.ts` reports 0/4 titled tests as INFO only. The tests are named for the scenarios by their `describe` blocks, not as `ST-166: <title>` (see the remarks). I mapped them by reading.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A new question appears without a click | `tests/board-live-page.test.ts` › "a new question appears without a click"; server side `tests/board-live.test.ts` › "announces a new board question within 2 seconds…" | Given: a project with no question, panel and chip drawn, both asserted empty first. When: a real question file is written and the announcement goes to the real reloader. Then: card `s012-still` is in the panel and the chip reads the literal "Agent: 1 waiting". The 2 s bound is asserted on the server: file write to event under 2000 ms. The two halves are tested apart, and the glue in `app.js` is not run. | Pass |
| A view the user is typing in is not redrawn | `tests/board-live-page.test.ts` › "a view the user is typing in is not redrawn" (4 more tests for busy rules and "reloads once the user is done") | Given: "warmer light" typed into the note field and a still chosen. When: a second question is asked and the announcement arrives. Then: same card object (not redrawn), the notice "New data · Refresh" shown, and after the notice's click both questions in order, note value "warmer light", choice kept, new card empty. All Then lines asserted with literals. | Pass |
| A lost live channel is named and comes back by itself | `tests/board-live-page.test.ts` › "a lost live channel is named and comes back by itself"; server stop in `tests/board-live.test.ts` › "streams over a real server and ends the stream when the board stops" | Fake EventSource and clock. The bar text "Live updates paused · reconnecting…" is asserted while down. Reconnects at 1, 2, 4, 8, then 10 s steps, so a restart 20 s later is met within 10 s. After the return the text is gone and the reload (`back`) is called once. Not run end to end against a real restart, but each part is asserted. German text is tested too. | Pass |
| A stage finished in a terminal shows on the production view | `tests/board-live.test.ts` › "notices a change by its change time alone…" (state.json change, event under 3000 ms, `watch: false`); `tests/board-live-page.test.ts` › "a stage finished in a terminal…" | Server half: a `state.json` write is announced as `{kind:'state', project:'demo-song'}` within 3 s with the default 1 s comparison. Page half: the announcement makes the reloader reload `main` of the project's view and not another project's. "The view shows the stage as done" is not asserted, because the reload is a fake and the production view is existing code. | Pass (weakest of the four) |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size | yes (`ui: true`) | The notice bar, the panel notice and the top-bar text use existing tokens. No browser run (no preview, no e2e script). | OK, not seen in a browser |
| Lists fast with realistic data | partly | One scan per second reads the names, change times and sizes of 10 folders of every project, only while a page is open. See the question on cost. | Question |
| Command writes its journal entry | no | A read-only stream; it writes nothing. | n/a |
| Texts from the message catalogs | yes | `addStrings` in `live.js` with en and de: "Live updates paused · reconnecting…", "New data · Refresh", and the German forms. | OK |
| No personal data in logs / responses | yes | An event holds `kind` and `project` (a validated slug) only, as the story demands. Nothing is logged. | OK |
| Security of the new read | yes | The stream needs a loopback `Host` and no cross-site `Sec-Fetch-Site`, otherwise 403 without a stream (tested for `evil.example`, cross-site, and 127.0.0.1, localhost, [::1]). Only GET is routed; the slug is checked with `SLUG`. The page CSP allows `connect-src 'self'` only (tested). No input from the client reaches a query. | OK |
| Docs updated as the story lists | yes | The glossary Board entry, `docs/board.md`, both guides, `conventions.md`, the as-is note of `CMD-RefreshBoard` in `events.yaml`, G12 replacing G9 in `ux-guidelines.md`, and `.claude/rules/board.md` are changed. | OK |
| Refresh stays and does what it does today | yes | `refresh()` in `app.js` is unchanged, and the existing board tests (410) pass. | OK |
| Gate | yes | `verify.ts` passed in the recorded run. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| A live reload of the main view goes through `route()` → `loading()`. After 200 ms the spinner hides the whole old view (`#main.loading > :not(.view-spinner) { display: none }`) and `announce(1)` tells a screen reader "loading". A render or a running stage writes `state.json` and `review/progress/` often, so on a large overview or a project view a reload hiding the view repeatedly is likely, and the scroll position can be lost. `lib.js` still says "a spinner only follows something the person did" (ST-022). | Yes in spirit: G12 "nothing jumps away"; ST-022's rule in `lib.js`. | **Fix now (major).** A live reload should not call `loading()`. The old view stays until the new data replaces it, with no spinner and no announcement. Keep the spinner for the user's own Refresh and navigation. |
| Several tabs of the board each hold one stream; browsers allow 6 connections per origin over HTTP/1.1, so a 7th tab or open media streams can stall. | No rule. | Question. Recommendation: no fix – a limit of server-sent events over HTTP/1.1; add one sentence to `docs/board.md`. |
| Cost of the scan on a workspace with many projects (every 1 s, while a page is open): it stats every file in `review/notes`, `renders` and the other folders of every project. | No (the story only asks for at most 2 s). | Question. Recommendation: no fix now – fine for a personal workspace, and the interval is capped at 2 s; revisit if a workspace has hundreds of projects. |
| `tests/board-live*.test.ts` titles are not `ST-166: <scenario title>`, so `check-scenarios.ts` reports 0/4. | Not required for `type: task`. | Minor. Fix now (cheap): prefix the four scenario tests with the title, so the traceability tool and later reviewers find them. |
| `lib.js` line 147 still says "The board does not poll (ADR 0049), so a spinner only follows something the person did". The ADR is replaced by 0069 and the second half becomes wrong when the major fix is made. | – | Minor. Fix now with the major fix: reword the comment. |
| The glue in `app.js` (the notice bar, the `MutationObserver` / "done" timer, `route(false, true)` for `main`) has no test; the page tests wire their own copy of it. A fake DOM is the stated reason. | – | Minor. No fix – no DOM library is installed; the parts it calls are tested. |
| A live reload sets `kept = false`, which silently drops the "view kept" note of an earlier Refresh from the top bar. | No. | Minor. No fix – cosmetic. |
| Empty state, `localhost` and `[::1]` hosts, German UI, a series view, a project that appears or is removed, a lock or temp file, a second page, the stream ending when the board stops: all covered by tests. | – | – |

## Verdict
accepted with remarks

All four scenarios have a real, passing test, and no merge blocker was found: the stream refuses a foreign Host and a cross-site request, the event holds only a kind and a slug, and the CSP is tested. The one major point (the spinner on a live reload) does not break a scenario, but it works against G12 as the board's own comment states. It should be fixed before the user merges, together with the two cheap remarks.

Findings: blocker 0, major 1, minor 4, question 2. Merge blockers: 0.
