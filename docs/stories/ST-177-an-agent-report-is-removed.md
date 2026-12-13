---
id: ST-177
title: An agent report is removed
type: domain
context: BC-Dialogue
aggregate: AGG-AgentReport
command: CMD-RemoveAgentReport
ui: true
priority: could
size: null
risk: null
events: [EVT-AgentReportRemoved]
depends_on: [ST-176]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: ready-for-human-review
---
## Story
As a user, I want to remove a report I no longer need, so that the project's Agent tab shows what is current.

## Context
ADR 0069 (proposed); by recommendation, not reviewed by the user (delegated, 2026-12-13). `ui: true`; G6.

- **Entry.** "Remove" on a report of the project's Agent tab, with the confirmation "Remove the report \"<title>\"?";
  or the agent's `npm run cli -- agent-report <project dir> --key <key> --remove`.
- **Removed.** `review/reports/<key>.json` is deleted and the tab no longer lists the report; the files the report
  showed are untouched.
- **Refused:** no report of that key: "No report \"<key>\" in this project." (the board: 404; the CLI: exit code 1).

## Acceptance Criteria

Scenario: The user removes a report on the Agent tab
  Given the agent reports "qa-summary" and "clip-comparison" of "demo-song"
  When the user clicks "Remove" on "qa-summary" and confirms
  Then the project has the one agent report "clip-comparison"
  And the stills "qa-summary" showed still exist

Scenario: The agent removes its report
  Given the agent report "qa-summary" of "demo-song"
  When the agent session runs agent-report with the key "qa-summary" and --remove
  Then the project has no agent report and the Agent tab reads "No reports yet. An agent puts a summary here when it has one."

Scenario: Removing a report that does not exist is refused
  Given the project "demo-song" with no agent report
  When the agent session runs agent-report with the key "qa-summary" and --remove
  Then agent-report ends with exit code 1 and prints "No report \"qa-summary\" in this project."

## Out of Scope
- A trash for removed reports

## Open Questions
- none
