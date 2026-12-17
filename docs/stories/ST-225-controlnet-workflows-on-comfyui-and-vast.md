---
id: ST-225
title: MiniMax H3 workflows with the Fun ControlNet patch on the local server and on vast
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-220, ST-215]
touches: ["comfyui/**", "config/models.yaml", "packages/providers/src/**", "packages/cli/src/doctor.ts"]
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/h3-controlnet-blockout.md]
status: in-progress
---

## Task
Give plain MiniMax H3 reference-to-video and text-to-video a control video input on the local `comfyui` provider and
on `vast` (ADR 0073 decision 5), so that ST-227 can run an item with a control video on either.

## Context
F1, F2, F7, F8 in `docs/research/h3-controlnet-blockout.md`. The template export
`docs/research/vast-minimax-h3/h3-fun-controlnet-union.json` is the source. The spike (ST-220,
`docs/research/blockout-spike/README.md` §3–§5) settled the patch – Fun ControlNet Union 2.0 int8,
`minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors`, 4.53 GB, fits beside the int8 model on 16 GB
– and the graphs (ADR 0074): a depth graph where `LoadVideo` feeds `MiniMaxH3FunControlNetApply` directly, and a
pose graph that keeps the export's SDPose and RT-DETR subgraph over the grey preview. One apply node; depth and
pose are never chained. The vast template downloads none of the three files.

## Acceptance Criteria
- [x] Depth graphs `comfyui/workflows/h3-ref2va-control.json`, `h3-t2v-control.json` and pose graphs
      `h3-ref2va-control-pose.json`, `h3-t2v-control-pose.json`, and the same four under `comfyui/vast/`: the H3
      graphs of ST-215 (no turbo, 20 steps) with `ModelPatchLoader` and one `MiniMaxH3FunControlNetApply` between
      the model and the guider; tags `cs:control_video` and `cs:control_strength` besides the existing ones (README
      tag table).
- [ ] `config/models.yaml` `comfyui_locks` lists the patch file for all control graphs and the SDPose and RT-DETR
      files for the pose graphs; the adapter refuses another file.
- [ ] Local: `doctor` names each of the three files that is missing, with its download command; a missing file
      refuses a control item that needs it before any call with the same hint.
- [ ] vast: the rental gets the patch, and for a pose item SDPose and RT-DETR, before the first control item –
      downloaded at boot or on demand – and a rental without them refuses the item with a message that says how to
      get them.
- [ ] `tests/vast-workflows.test.ts` (or a sibling) checks every control graph: the tags exist; in a depth graph the
      control video reaches the apply node and no SDPose node is in it; in a pose graph the control video reaches
      SDPose and SDPose's drawn pose reaches the apply node; the files are in the locks.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Turbo with a control video, Pika with a control video

## Open Questions
- none
