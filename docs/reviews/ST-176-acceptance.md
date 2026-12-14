# Acceptance – ST-176: An agent puts a report on the project's Agent tab
Date: 2026-12-14 · Tests run: `npx vitest run tests/agent-report.test.ts tests/board-agent-tab.test.ts` → 10 passed, 0 failed (2 files) · Preview: none

Traceability: `check-scenarios.ts ST-176` → 4/4 scenarios covered.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| An agent shows a QA summary with its stills | `tests/agent-report.test.ts` | Given: workspace with `demo-song` and the stills `s004`, `s019`, no report. When: the real `agentReport` (the CLI's entry function) with key, title and a surface file. Then: `review/reports/qa-summary.json` equals `{key, title, surface, shown_at}` with literals; the Agent tab is read through the board's route `/api/agent/projects/demo-song/tab`, and the page module draws the title, the text and both stills (`/files/demo-song/review/qa/s004.png`, `…/s019.png`). Fully checked. | pass |
| A report with an action that goes to the agent is refused | `tests/agent-report.test.ts` | Given: project without a report. When: surface with a Button with an event action. Then: exit code 1, stdout empty, stderr exactly `A report cannot ask: remove the action at /0/createSurface/components/3/action/event, or use ask.` (literal), no report file. Fully checked. | pass |
| Showing a report again under its key replaces it | `tests/agent-report.test.ts` | Given: the report made by a first run with two stills. When: second run, same key, a surface with one still, later clock. Then: exactly one file `qa-summary.json`, its surface is the one-still surface and `shown_at` is the later time. "It shows one still" is checked on the file's surface, not on the drawn page; the surface holds exactly one Image, so this is enough (see remark 1). | pass |
| A 21st report is refused | `tests/agent-report.test.ts` | Given: 20 reports (made by 20 runs of the command, each exit 0). When: a new key. Then: exit code 1, stdout empty, stderr exactly `This project already has 20 reports. Remove one first.`, 20 files remain, `report-21.json` does not exist. Fully checked. | pass |

Further tests in `tests/board-agent-tab.test.ts` (6) cover the Agent tab beyond the four scenarios: order, unreadable reports, empty state text, past questions (newest 20, "Show older"), sessions only for the local computer, the series tab, a non-loopback Host (403), the tab in `viewTabs` and the live channel.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size / ux-guidelines | yes (ui: true) | Reports in the full width, one card each with title and "shown <time>", empty state text as in the story, tab for project and series; the page reuses the surface renderer of ST-162 | OK |
| Lists fast with realistic data | yes | At most 20 reports, tab reads files with a size cap (512 KB per file), the surface is checked without recursion (`surfaceTooLarge`); past questions capped at 20 per page, 1000 at most | OK |
| Every command writes its journal entry | n/a | agent-report writes the report file as its record (`shown_at`); the repository has no separate journal for `ask` either (`ask.ts` has none) and conventions has no journal section | OK |
| Texts from the message catalogs | yes | Page texts through `addStrings` with `de` and `en`; CLI sentences are English like `ask` | OK |
| No personal data in logs | yes | agent-report prints one JSON line (status, key, address) and the reasons; the sessions part of the tab (they name what the user wrote) is only served to a loopback peer; test covers a foreign Host | OK |
| Security advisories | n/a | no dependency change | OK |
| Docs | yes | `docs/board.md` section "The Agent tab", command row in `workspace/AGENTS.md`, `--help` text of the command | OK |
| Events/domain model | yes | `EVT-AgentReportShown` (file written) and `EVT-AgentReportRefused` (exit 1, nothing written) both produced; limit and replace rule in `showAgentReport`, taken under the report lock together with the write | OK |

## Edge cases not covered by the story
All tried against the real `agentReport` in a scratch workspace unless noted.

| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Surface file `null`, `[]`, `{}`, `5`, `[null]`, `[1]`, `[[]]`, `[{"version":"1.0"}]`, `createSurface: null`, empty file, truncated JSON | Refused with exit 1 and a reason, no crash, nothing written (Context: "every fault of the surface") – holds | none, passes |
| Key `K1` (case), `k1\n`, `../x`, `k 1`, empty; title blank or 121 characters | Key and title rules of a board question (invariant of AGG-AgentReport) – refused with the `--key` / `--title` sentence, exit 1 | none, passes (no rule bypass by case or whitespace) |
| Image url `../../../../../etc/passwd`, `https://…`, `/etc/passwd`, `javascript:…`, a missing file, `review/.reports.lock` | "media are the project's own served files" – every one refused with its pointer; only a real file under `review/qa/` is accepted | none, passes (no injection or path escape) |
| Replacing a report while 20 exist | Replace is not a 21st report – `showAgentReport` allows an existing key at the limit | none, passes by the code (no test of this exact case; see remark 2) |
| Two agent-report runs at the same time | The count and the write run under `review/.reports.lock`, so the limit of 20 holds | none |
| A report file dropped by hand, malformed or whose still was deleted later | Not a story rule | none – shown as a card "This report cannot be shown: <reason>" after the others, documented |
| More than 20 report files placed by hand | Limit is enforced only by the command | no fix – the tab shows every file; only the command can put them there, and removal arrives with ST-177 |
| Series instead of project | Story says "project or series" | none – `projectOrSeries` and the series route are tested |
| German UI | Texts by `addStrings` in `de` | none – strings exist (Berichte, Fragen, Sitzungen, Ältere anzeigen) |

## Remarks
1. Minor – scenario "Showing a report again under its key replaces it": "it shows one still" is asserted on the stored surface, not on the page the board draws. The scenario 1 test draws the page, so the rendering path is proven; no fix – the stored file is the single source of the page.
2. Minor – no test replaces a report while the project is already at 20 reports (the limit's boundary for a known key). The logic is one condition in `showAgentReport` and is correct; no fix – outside the four scenarios.

Merge blockers: 0.

## Verdict
accepted with remarks

Findings: blocker 0, major 0, minor 2, question 0. Merge blockers: 0.
