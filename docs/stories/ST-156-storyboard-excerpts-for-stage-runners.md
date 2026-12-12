---
id: ST-156
title: A stage runner reads the storyboard in excerpts
type: task
ui: false
priority: should
size: null
risk: null
depends_on: []
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: in-progress
---

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget). One stage runner in the analysed transcripts read
a 9k-token `storyboard.yaml` five times whole (45k tokens). A runner that builds one package needs the header, the
`components` entry and a few shots. The Edit tool needs a prior Read of the file, so the excerpt gives line numbers
for a Read with offset and limit.

## Task
- `npm run cli -- storyboard projects/<slug> [--header] [--shots <a>..<b>|<id>,<id>] [--component <Name>] [--section <id>]`.
- Prints the selected YAML as it stands in the file, each block preceded by `# lines <from>-<to>`; `--header` is
  everything before `shots:` (the `components` list included); `--component` selects the shots that name it.
  Without a selection it prints an index: one line per shot (`id  lines  section  source  component`).
- Unknown shot, section or component: an error naming it; no output.

## Acceptance Criteria
- [x] `--shots shot-003..shot-005` prints exactly those three shot blocks with their line ranges in the file
- [x] `--component TowerCollapse` prints the shots that name it as component, layer or overlay
- [x] Without a selection the index lists every shot with its line range
- [x] A line range printed is the range a Read with offset and limit returns for that block

## Out of Scope
- Writing the storyboard through the command
- The skill rule that uses it (ST-157)

## Open Questions
- none
