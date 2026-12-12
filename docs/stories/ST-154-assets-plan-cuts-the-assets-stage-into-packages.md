---
id: ST-154
title: assets-plan cuts the assets stage into asset packages and says which are done
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-153, ST-155]
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: in-progress
---

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget): the CLI derives the asset packages (glossary
**Asset Package**, read model RM-AssetPackages) from the project's files, with no state of its own, so a stopped
run resumes by itself. `/video-next` starts one stage runner per open package (ST-157).

## Task
- New command `npm run cli -- assets-plan projects/<slug> [--json] [--next]`.
- Packages, in this order:
  1. one per entry of the storyboard's `components` list (ST-153): id `component:<Name>`, the shots that name it;
  2. the AI shots (source `ai-clip` and the AI layers of `mixed` shots) in shot order, cut into batches of
     `asset_batch_size` (`project.yaml`, default 5): id `batch:<n>`, its shots. Reference images a batch needs are the
     batch runner's work, as today (`ai-clips` step 1).
- Status per package, derived:
  - component: `done` when the motion registry holds it and its latest verdict (`component:<Name>`, ST-155) passes,
    or when it has three failed verdicts (reason `accepted after 3 failed verdicts`); otherwise `open` with a reason
    (`not in the registry`, `no verdict`, `last verdict failed (n of 3)`);
  - batch: `done` when every queue item of its shots has passed or was accepted; otherwise `open` with the count of
    items missing, failed or waiting.
- Output: one line per package (`<id>  <status>  <shots>  <reason>`), then `Next: <id>` or `All asset packages done.`
  `--next` prints only the next open package id (empty output and exit 0 when all are done). `--json` prints the list.
- A project without motion components to build and without AI shots has no package: `All asset packages done.`

## Acceptance Criteria
- [ ] A storyboard with two planned components and 7 AI shots at `asset_batch_size: 5` lists `component:A`, `component:B`, `batch:1` (5 shots), `batch:2` (2 shots)
- [ ] A registered component with a passing latest verdict is done; one with a failing latest verdict is open with `last verdict failed (1 of 3)`; one with three failed verdicts is done with its reason
- [ ] A batch whose queue items have all passed or were accepted is done; one with a `needs-fix` item is open
- [ ] `--next` prints the first open package id, and nothing when all are done
- [ ] The command reads only files (storyboard, registry, `verdicts.jsonl`, `assets/queue.json`) and writes nothing

## Out of Scope
- Detecting a verdict that is outdated because the component changed after it
- Running the packages (ST-157)

## Open Questions
- none
