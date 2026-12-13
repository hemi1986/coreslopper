---
id: ST-176
title: An agent puts a report on the project's Agent tab
type: domain
context: BC-Dialogue
aggregate: AGG-AgentReport
command: CMD-ShowAgentReport
ui: true
priority: could
size: null
risk: null
events: [EVT-AgentReportShown, EVT-AgentReportRefused]
depends_on: [ST-159, ST-162]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: ready-for-human-review
---
## Story
As a user, I want an agent's summary – a QA result with its stills, a comparison of clips – as a page on the board,
so that I read it with the media in place instead of as a list of paths.

## Context
ADR 0069 (proposed); user, 2026-12-13, Q1 (B: views an agent builds, later named **agent report** because a board
view is a view of the board), Q18; the limit of 20 and the texts by recommendation, not reviewed by the user
(delegated, 2026-12-13). `ui: true`; G2, G6, G13.

- **Command.** `npm run cli -- agent-report <project or series dir> --key <key> --title <title> --surface <file>`.
  Key and title follow the rules of a board question's (ST-160). The surface is checked with `validateSurface` as a
  `report` (ST-159): it has no action that goes to the agent.
- **Stored.** `review/reports/<key>.json`: key, title, surface, `shown_at`. The same key replaces the report.
- **Refused**, with exit code 1 and nothing written: every fault of the surface as `<JSON pointer>: <sentence>`; an
  action that goes to the agent as "A report cannot ask: remove the action at <JSON pointer>, or use ask."; a 21st
  report as "This project already has 20 reports. Remove one first."
- **The Agent tab** (`RM-AgentTab`), a tab of the project's and the series' views:
  - **Reports**, newest first, each in the full width with its title and "shown <time>", drawn by the renderer of
    ST-162. Empty: "No reports yet. An agent puts a summary here when it has one."
  - **Questions**: the answered and dismissed board questions, newest first, each with its answer or "Dismissed
    <time>"; the newest 20 and "Show older".
  - **Sessions**: the project's last 10 hosted sessions (ST-174), when hosted sessions exist.
- No skill shows a report in this story; the first user is a later story.

## Acceptance Criteria

Scenario: An agent shows a QA summary with its stills
  Given the project "demo-song" with the stills "review/qa/s004.png" and "review/qa/s019.png" and no agent report
  When the agent session runs agent-report with the key "qa-summary", the title "QA summary" and a surface with a text and the two stills
  Then "review/reports/qa-summary.json" holds the report with that title and surface
  And the project's Agent tab shows "QA summary" with the text and both stills

Scenario: A report with an action that goes to the agent is refused
  Given the project "demo-song" with no agent report
  When the agent session runs agent-report with a surface that has a Button with an event action
  Then agent-report ends with exit code 1 and prints "A report cannot ask: remove the action at" with the Button's JSON pointer and ", or use ask."
  And the project has no agent report

Scenario: Showing a report again under its key replaces it
  Given the agent report "qa-summary" of "demo-song" with two stills
  When the agent session runs agent-report with the key "qa-summary" and a surface with one still
  Then the project has one agent report "qa-summary", and it shows one still

Scenario: A 21st report is refused
  Given the project "demo-song" with 20 agent reports
  When the agent session runs agent-report with a new key
  Then agent-report ends with exit code 1 and prints "This project already has 20 reports. Remove one first."
  And the project has 20 agent reports

## Out of Scope
- Removing a report (ST-177)
- A skill that writes a report; charts and tables as components
- Reports of the workspace as a whole

## Open Questions
- none
