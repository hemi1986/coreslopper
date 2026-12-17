---
id: ST-224
title: A blockout is checked and rendered into its preview and control videos
type: domain
context: BC-Render
aggregate: AGG-Blockout
command: CMD-RenderBlockout
ui: false
priority: should
size: null
risk: medium
events: [EVT-BlockoutRendered, EVT-BlockoutRefused]
depends_on: [ST-222, ST-223]
touches: ["packages/core/src/blockout.ts", "packages/core/src/index.ts", "packages/remotion/src/**", "packages/cli/src/blockout.ts", "packages/cli/src/index.ts", "packages/cli/src/validate-file.ts", "workspace/.claude/hooks/**"]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/blockout-mannequins.md]
status: in-progress
---

## Story
As a stage runner, I want `blockout <project> <shot>` to check a shot's blockout and render it, so that its clip can
be steered by a control video and the art director sees the plan before a GPU runs.

## Context
Feature `blockout-control`, ADR 0073. `npm run cli -- blockout <project> <shot>` reads the validated storyboard and
`assets/blockouts/<shot>.json`, checks the invariants of AGG-Blockout, and renders the composition of ST-223 twice
into `assets/blockouts/<shot>.preview.mp4` and `<shot>.depth.mp4` (the preview is also the pose control video, ADR
0074), then writes
`<shot>.render.json` with the blockout file's hash, the shot's characters on screen, frames, width and height. Rules
of CMD-RenderBlockout: the size is the aspect of the project's first format near 0.4 MP, both sides multiples of 32,
24 fps; the length is the shot's length rounded up to 17n+5 frames. A refusal names every broken rule at once and
leaves an earlier render in place. Limits from the invariants, each refused with its numbers: at most 3 named
mannequins and 6 in all ("shot-004: a blockout has at most 6 mannequins, this one has 7"), at most 20 props,
moves of one mannequin that overlap, a key outside the length, strength outside 0 to 1.5. The shot must plan a
blockout (ST-222's field; rule of CMD-RenderBlockout). No provider is called; it runs on the mock provider too. The artifacts hook
checks `assets/blockouts/*.json` on edit with the same checks, without rendering.

## Acceptance Criteria

Scenario: A blockout is rendered into a preview and a depth video
  Given the AI clip "shot-004" of 3 seconds plans a blockout and shows "mara" and "teo"
  And its blockout has the mannequins "mara" and "teo" with the moves "walk" at 0 s and "idle" at 2 s, a box and two camera keys
  When the stage runner renders the blockout of "shot-004"
  Then the preview and the depth video of "shot-004" are written with 73 frames each
  And the render record holds the blockout file's hash and the characters "mara" and "teo"

Scenario: A character on screen without a mannequin is refused
  Given the AI clip "shot-004" shows "mara" and "teo" and its blockout has a mannequin for "mara" only
  When the stage runner renders the blockout of "shot-004"
  Then the render is refused with "shot-004: the character teo is on screen but has no mannequin"
  And the files of an earlier render of "shot-004" are unchanged

Scenario: An unknown mannequin move is refused with the known ones
  Given the blockout of "shot-004" gives "mara" the move "moonwalk"
  When the stage runner renders the blockout of "shot-004"
  Then the render is refused with "shot-004: unknown mannequin move moonwalk"
  And the message lists "walk" among the known mannequin moves

Scenario: A shot that plans no blockout is refused
  Given the AI clip "shot-005" plans no blockout and a file assets/blockouts/shot-005.json exists
  When the stage runner renders the blockout of "shot-005"
  Then the render is refused with "shot-005: the shot plans no blockout (blockout: true in the storyboard)"

## Out of Scope
- Writing the blockout: the ai-clips agent (ST-229)
- Queueing its clip (ST-226)

## Open Questions
- none
