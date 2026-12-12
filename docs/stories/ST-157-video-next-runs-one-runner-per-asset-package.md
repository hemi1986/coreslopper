---
id: ST-157
title: /video-next runs one stage runner per asset package
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-153, ST-154, ST-155, ST-156]
labels: [feature:stage-context-budget]
feature: stage-context-budget
status: done
---

## Context
Decided by the user on 2026-12-12 (feature stage-context-budget; POL-RunNextAssetPackage, FLOW-AssetPackages).
The main session already split large assets stages into "part 1 of 4" by hand; this makes the cut the workflow's.
Workspace payload only: commands, agents and skills; ADR 0003 ("one fresh context per stage") gets a note that the
assets stage is one context per asset package. Load `writing-for-agents` before editing.

## Task
- `workspace/.claude/commands/video-next.md`, stage loop: for `assets`, after `stage-start`, loop
  `npm run cli -- assets-plan projects/<slug> --next` and dispatch one `stage-runner` per package with the package id,
  its shots, and the skill (`remotion-motion` for `component:*`, `ai-clips` for `batch:*`); `stage-done` only when
  `assets-plan` prints `All asset packages done.` A package still open after its runner returns is dispatched once
  more; open again → `stage-fail` with its reason.
- `stage-runner.md`: a runner of an asset package does only that package; rule 7 (all batches in one runner) goes.
  New context rules: read `storyboard.yaml` only through `npm run cli -- storyboard` excerpts and Read with
  offset/limit; read no rendered still or generated image with Read, except at most one sheet per package; judge a
  component with `review-image --component`.
- `storyboard` skill: write the `components` list for every component the motion shots need that the registry does
  not hold, instead of a free-text header note.
- `remotion-motion` skill, step 5: verify with `review-image --component <Name>` instead of looking at stills; after
  three failed verdicts stop and note the last issues in the summary.
- `ai-clips` skill: a runner does one batch (`batch:<n>`) and the reference images its shots need.
- ADR 0003: an "Amended 2026-12-12" note (accepted ADRs are guarded: ask the user before editing it). Done as ADR 0068 (`proposed`), since the guard allows no amendment of an accepted ADR.

## Acceptance Criteria
- [x] `/video-next` in the sandbox runs a project with one planned component and 7 AI shots as three runners and completes the stage (2026-12-12: the user accepted the `assets-plan` unit tests – one component package plus `batch:1` and `batch:2` at size 5 – as the evidence; the live run comes with the next production)
- [x] No text in the workspace payload still tells a runner to process every batch of the stage
- [x] The runner's context rules name the excerpt command, the one-sheet limit and `review-image --component`
- [x] `tests/runtime-files.test.ts` and the workspace hook tests stay green

## Out of Scope
- A hook that blocks repeated reads
- The board's production view showing packages

## Open Questions
- none
