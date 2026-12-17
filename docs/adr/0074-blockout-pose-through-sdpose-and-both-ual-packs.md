---
status: accepted
date: 2026-12-17
---

# Blockout pose control reads the grey preview through SDPose, and both free UAL packs ship

Accepted – 2026-12-17 (user). Amends decisions 2 and 3 of ADR 0073 with the result of the blockout spike (ST-220,
`docs/research/blockout-spike/README.md`, HS-304); the other decisions of ADR 0073 hold.

The spike rendered one grey three.js blockout and generated it with MiniMax H3 and the Fun ControlNet Union 2.0 int8
patch on a 16 GB local GPU and on vast. Depth (near bright), a drawn OpenPose pose, both chained, and the grey preview
through the template export's SDPose and RT-DETR subgraph all followed the blockout. The grey preview through SDPose
followed as well as the drawn pose; both chained at strength 1 turned the clip very dark. UAL2 Standard alone has no
neutral walk, run, sit down, point, fall, punch or dance; UAL1 Standard has them on the same 65-joint CC0 rig.

## Decisions

1. **Pose comes from the grey preview, through SDPose.** Replaces the pose half of ADR 0073 decision 2. The renderer
   writes the preview and the depth video only; a blockout with control type pose sends its grey preview, and the
   pose graphs keep the export's SDPose and RT-DETR subgraph, which finds the mannequins' poses. One render pass and
   the hand-made OpenPose drawing go away; a pose clip takes about 1.5 to 2 minutes longer. Depth still comes from the
   scene, near bright, linear and normalised over the whole blockout.
2. **One control type per blockout: depth or pose.** Both chained stays a measured capability, not an offered type,
   until a strength is found at which the clip keeps its colours.
3. **Both free Standard packs of Quaternius' Universal Animation Library ship.** Replaces the pack named in ADR 0073
   decision 3: UAL1 Standard and UAL2 Standard, both CC0 and on the same rig, their in-place GLBs and the female
   mannequin (about 16.8 MB); the root-motion GLBs stay out, a blockout moves a mannequin along its path. No free
   pack has a turn; a turn is a change of facing in the blockout.

## Consequences

- The local server and vast need `sdpose_wholebody_fp16.safetensors` and `rt_detr_v4-x-hgnet_fp16.safetensors`
  besides the patch; the vast template ships none of the three (ST-225).
- The control video of a pose item is `assets/blockouts/<shot>.preview.mp4`; the item names its type, and the run
  picks the pose graph by it (ST-226, ST-227).
- The spike ran no clip without control; what the control adds beyond the prompt is the exact placement, the table's
  outline and the timing across the frames (README §4 caveat).
