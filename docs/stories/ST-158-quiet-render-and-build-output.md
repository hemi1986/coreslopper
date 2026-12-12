---
id: ST-158
title: render and the build commands print a summary and write the full log to a file
type: chore
ui: false
priority: could
size: null
risk: null
depends_on: []
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: in-progress
---

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget). In one analysed stage runner the output of
`render` and Remotion bundle runs took 53k tokens: progress lines and bundler output, printed into the agent's
context in full.

## Task
- `render` (also `--still`) and `contact-sheet --stills` write the renderer's progress and the bundler output to
  `renders/logs/<command>-<timestamp>.log`; the terminal gets one line per output file, warnings, and on failure the
  last 40 lines of the log plus its path.
- `--verbose` keeps today's full output.

## Acceptance Criteria
- [x] A successful `render --still 120` prints at most 5 lines
- [x] A failing render prints the error, the last 40 log lines and the log path, and exits non-zero
- [x] `--verbose` prints the full output as today

## Out of Scope
- Output of commands that are not render or bundling

## Open Questions
- none
