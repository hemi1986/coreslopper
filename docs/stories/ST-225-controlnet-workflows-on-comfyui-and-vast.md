---
id: ST-225
title: MiniMax H3 workflows with the Fun ControlNet patch on the local server and on vast
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-220, ST-215]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/h3-controlnet-blockout.md]
status: ready-for-human-review
---

## Task
Give plain MiniMax H3 reference-to-video and text-to-video a control video input on the local `comfyui` provider and
on `vast` (ADR 0073 decision 5), so that ST-227 can run an item with a control video on either.

## Context
F1, F2, F7, F8 in `docs/research/h3-controlnet-blockout.md`. The template export
`docs/research/vast-minimax-h3/h3-fun-controlnet-union.json` is the source; its SDPose and RT-DETR subgraph is left
out, `LoadVideo` feeds `MiniMaxH3FunControlNetApply` directly. Which patch version and whether two chained apply
nodes are needed come from the spike (ST-220).

## Acceptance Criteria
- [ ] `comfyui/workflows/h3-ref2va-control.json`, `h3-t2v-control.json` and the same two under `comfyui/vast/`:
      the H3 graphs of ST-215 (no turbo, 20 steps) with `ModelPatchLoader` and `MiniMaxH3FunControlNetApply` between
      the model and the guider; tags `cs:control_video` and `cs:control_strength` besides the existing ones
      (README tag table).
- [ ] `config/models.yaml` `comfyui_locks` lists the patch file for the new graphs; the adapter refuses another file.
- [ ] Local: `doctor` names the patch file when it is missing, with the download command; a missing file refuses a
      control item before any call with the same hint.
- [ ] vast: the rental gets the patch before the first control item – downloaded at boot or on demand – and a rental
      without it refuses the item with a message that says how to get it.
- [ ] `tests/vast-workflows.test.ts` (or a sibling) checks both graph pairs: the tags exist, the control video reaches
      the apply node, no SDPose node is in them, the patch is in the locks.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Turbo with a control video, Pika with a control video

## Open Questions
- none
