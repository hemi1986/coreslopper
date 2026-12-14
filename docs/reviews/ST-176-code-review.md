# Code review – ST-176: An agent puts a report on the project's Agent tab
Base: marathon/2026-12-13-4 · Commits: 5 · Date: 2026-12-14

Scope checked: the CLI command (`agent-report.ts`, `surface-file.ts`, its use in `ask.ts`), the core rules
(`core/agent-report.ts`, `checkKeyAndTitle`, the report fault in `surface.ts`), the tab's read model
(`board-agent-tab.ts`), its route in `release-board.ts`, and the page (`board/agent-tab.js`, tabs, nav, live).
`tests/agent-report.test.ts` and `tests/board-agent-tab.test.ts` pass (10 tests).

Bug pass, nothing found:
- **Report lock.** Every report write takes `review/.reports.lock`. `withFileLock` creates `review/` first.
- **Replace-by-key and the 21st report.** The count of existing keys is read inside the lock, so two concurrent
  `agent-report` runs cannot both write the 21st. A key that already exists replaces its report even at 20. An
  atomic write's temporary file is not counted (`<key>.json` with a valid key only).
- **Ordering.** Readable reports come first, newest `shown_at` first, then by key. A report whose surface is no
  longer valid keeps its place in that order. A file that cannot be read follows, ordered by key.
- **`ask` behaves as before.** `questionOwner`, `readSurface`, `isFile` and `fileSize` moved unchanged into
  `surface-file.ts`. `checkAskInput` returns the same key, title and wait. The message for a report Button changed
  only for the `report` kind, and no other caller uses that kind.

Security pass, nothing found:
- **Report key.** `checkKeyAndTitle` checks the key against `BOARD_QUESTION_KEY` before any path is built. The
  board reads only file names that match the same pattern.
- **Slug.** The slug goes through `scopeDir`, which checks it against `SLUG` and the list of projects or series.
  An unknown slug answers 400.
- **`?questions=`.** The value goes through `Number`, then `Number.isInteger`, then a clamp to 20–1000. Garbage,
  a negative number or a huge number never gives a 5xx.
- **Media paths.** The surface's media paths go through `checkFile` (no scheme, no `..`, no `//`, the served-file
  whitelist) on write and again on read.
- **Report content.** It is drawn by `renderSurface` and `el(..., { text })`, never as HTML. This covers the
  title, the reason for a report that cannot be shown, the answers and the first message of a session.
- **The tab route.** `GET …/tab` sits under `/api/agent/`, behind the same `trustedRead` loopback-Host guard as
  the agent panel. The sessions, which carry what the user wrote, go only to a loopback peer, like "Earlier
  sessions". The diff adds no write route.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Design | packages/cli/src/board-agent-tab.ts:108-110, 147 | The read model rebuilds the report folder, the `<key>.json` file pattern and `isFile` on its own. `agent-report.ts` already exports `reportsDir`, `reportPath` and `reportKeys`, and `surface-file.ts` exports `isFile`. So where a report lives is now written in three places (and `readReport` at line 64 builds the path a fourth time). | Duplicated Code; Shotgun Surgery (ST-177 adds removal and must touch every copy) | Have `board-agent-tab.ts` use `reportKeys`, `reportPath` and `surface-file`'s `isFile`. |
| 2 | minor | Design | packages/cli/src/agent-report.ts:68 | The board address is hard-coded as `http://127.0.0.1:4848/`. `ask.ts` already has `BOARD_URL` for the same address. | Duplicated Code | Export `BOARD_URL` (or move it into `surface-file.ts`) and build the report's address from it. |
| 3 | minor | Design | packages/cli/src/agent-report.ts:58 | How a fault is printed depends on a prefix of its message: `fault.message.startsWith(REPORT_CANNOT_ASK)`. Exporting a sentence prefix from core so the CLI can branch on it couples the two through text. | Primitive Obsession (stringly-typed control flow) | Base the decision on the fault's data, e.g. print `fault.message` alone whenever it already contains `fault.pointer`, and drop the export. Or `no fix – one caller, covered by the scenario test`. |
| 4 | minor | Test quality | tests/agent-report.test.ts:160 | Scenario "Showing a report again under its key replaces it": the Then says "it shows one still". The test checks only the stored file's surface, not what the Agent tab shows. Scenario 1 shows the tab path works, so the risk is small. | tdd: the test does not check the scenario's whole "Then" | Draw the tab as scenario 1 does and assert one `IMG` with `/files/demo-song/review/qa/s019.png`. |
| 5 | minor | Code smell | packages/cli/src/board/agent-tab.js:65 | `renderAgentTab(container, tab, now, options)` never uses `now`, but `showAgentTab` and every test pass it. | Speculative Generality | Drop the parameter, or `no fix` if another view's drawing function takes `now` by convention. |
| 6 | minor | Code smell | packages/cli/src/board/agent.js:978 | `const reasonOf = sessionEndReason;` is an alias left over from the extraction. | Middle Man | `no fix – cosmetic`; or call `sessionEndReason` directly. |
| 7 | minor | Behaviour | packages/cli/src/board-agent-tab.ts:143 | Past the 1000-question cap, "Show older" stays on screen while `questions.length < questionsTotal`, but a click no longer adds rows. | Edge case | `no fix – a project with more than 1000 answered or dismissed questions is not a realistic case`. |

Verdict: ready to merge
Most important finding: #1, the report folder and key pattern are kept in three places that ST-177's removal will have to change together.
