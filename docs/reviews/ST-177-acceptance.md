# Acceptance – ST-177: An agent report is removed
Date: 2026-12-14 · Tests run: `npx vitest run tests/agent-report.test.ts tests/board-agent-tab.test.ts` → 14 passed, 0 failed (2 files) · Preview: none

Traceability: `check-scenarios.ts ST-177` → 3/3 scenarios covered.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user removes a report on the Agent tab | `ST-177: The user removes a report on the Agent tab` (tests/agent-report.test.ts) | Given: "qa-summary" and "clip-comparison" are written with the real `agent-report` command, with stills s004 and s019 on disk. When: the tab is drawn from the board handler's real `/tab` answer, the user clicks the page's own Remove button, the confirm text is asserted as the literal `Remove the report "QA summary"?`, and the removal goes through `POST …/reports/qa-summary/remove` in the handler. A declined confirmation removes nothing. Then: only `clip-comparison.json` is left, the tab lists only `clip-comparison` and no longer shows "QA summary", both stills exist, and the tab answer lists one report. | pass |
| The agent removes its report | `ST-177: The agent removes its report` (tests/agent-report.test.ts) | Given: the report is written through `agentReport`. When: `agentReport` runs with the key and `remove: true`, which is what `--remove` sets. Then: exit code 0, stdout `{status:'removed',key:'qa-summary'}`, no report file, the still is untouched, the tab answer has `reports: []`, and the rendered tab contains the literal "No reports yet. An agent puts a summary here when it has one." The CLI wiring in `index.ts` (`--remove`, `--title` and `--surface` optional) is not reached by the test, which calls the function directly. The wiring is a few lines and the typecheck is green. | pass |
| Removing a report that does not exist is refused | `ST-177: Removing a report that does not exist is refused` (tests/agent-report.test.ts) | Given: a project with no report. When: `agentReport` runs with `remove`. Then: exit code 1, empty stdout, stderr exactly `No report "qa-summary" in this project.` The test also asserts the board's 404 with `reason: 'no-report'`, and the refusals for `--remove` combined with `--title`, and for no `--title` without `--remove`. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from message catalogs, both languages | yes | `agentTabRemove`, `agentTabConfirmRemove` and `agentTabNoReport` are in the `de` and `en` catalogs of `agent-tab.js`. The 404 carries `reason` and `names`, so the page words the refusal in its own language. | ok |
| Write guard on the new route | yes | The route is a POST under `/api/…`, so it passes `trustedWrite` (loopback Host, same-origin, JSON content type) at `release-board.ts:539`. `docs/board.md` says so. | ok |
| Key and slug validation | yes | `removeReport` first checks the key against `BOARD_QUESTION_KEY`, so `Not-A-Key` or a traversal attempt is a 404 and removes nothing (tested). The slug goes through `scopeDir`, which only accepts known projects and series. | ok |
| Journal entry per command | n/a | The report and question commands keep their state in files (`review/reports/`) and have no journal. ST-176 works the same way, so this is consistent. | ok |
| Live update (POL-AnnounceBoardChanges, EVT-AgentReportRemoved) | yes | `board-live.ts` already watches `review/reports`, and a deletion there announces. The page also redraws itself with `reload` after its own removal. | ok |
| No personal data in logs / security | yes | No logging added. Only a report file is deleted. A folder under the report's name is refused and left in place (400). | ok |
| Docs and agent docs | yes | `docs/board.md` and the `agent-report` row in `workspace/AGENTS.md` are updated, and `events.yaml` already has the command and the event. | ok |
| Usable at the design size, fast lists | yes | A project keeps at most 20 reports. The change is one extra button per card. | ok |
| Fixed clock | yes | `now` is injected (`NOW`) and `removedAt` is asserted as `NOW.toISOString()`. | ok |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Removing a key with an invalid shape (uppercase, slashes, 65 characters) | Not by a story rule. Covered by the existing key rule of the aggregate invariants. Board: 404 and nothing deleted (tested). CLI `--remove` with an invalid key: exit 1 with the key message. | no fix – already refused conservatively |
| The agent and the user remove the same report at the same time | Not by a rule. The removal runs under the report lock and re-checks inside it. The second caller gets "No report …" (the card shows it and stays, the tab redraws on the next announcement). | no fix – handled |
| An unreadable report card (broken JSON, or a folder under the name) | Not by a story rule. A broken file is removable by its key (tested). A folder is refused with a 400 and stays, and the card shows the error message. | no fix – folder case is rare; the message names the path |
| Series scope | Not in the scenarios. The route and the message cover `series` ("in this series"), and the German text is handled. | no fix – no scenario needed |
| Removing and showing again the same key | No rule. A show after a removal creates the file again, and the 20-report limit counts the remaining files. | no fix |
| Other roles | Only one user and the agent exist (local board). Nothing to check. | no fix |

## Findings
None. Blocker 0, major 0, minor 0, question 0. Merge blockers: 0.

## Verdict
accepted
