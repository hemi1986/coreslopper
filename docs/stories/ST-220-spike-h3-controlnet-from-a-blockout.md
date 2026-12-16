---
id: ST-220
title: Spike whether MiniMax H3 follows a control video rendered from a grey blockout
type: spike
ui: false
priority: should
size: null
risk: medium
depends_on: []
labels: [feature:blockout-control]
feature: blockout-control
sources: [docs/research/h3-controlnet-blockout.md, docs/research/blockout-mannequins.md]
status: in-progress
---

## Question
Does MiniMax H3 with the Fun ControlNet Union 2.0 patch follow a control video rendered from a grey three.js
blockout – as depth, as pose, as both – on the local GPU (16 GB) and on vast, and which mannequin moves does the free
Quaternius UAL2 tier give us? It settles HS-304 and the gaps of the two research files before ST-221 to ST-227 are
built (ADR 0073).

## Timebox
One working day, about three hours of render time; the scene and its renders are throwaway code under
`docs/research/blockout-spike/`, not product code.

## Acceptance Criteria
- [ ] The free UAL2 Standard download is opened: whether a mannequin mesh ships, the bone names, whether every move
      shares one skeleton, root motion or in place, the licence file, and the list of moves – walk, run, idle, turn,
      sit down, point, fall, punch, dance or their nearest; a missing move is looked for in UAL1 Standard.
- [ ] One hand-built scene of 5.17 s (124 frames, 24 fps, 16:9 near 0.4 MP): two mannequins walk towards each other
      and stop, a box as a table, the camera dollies in. Rendered with `@remotion/three` into a grey preview, a depth
      video (near is bright) and a pose video (OpenPose body format with its limb colours, joints from the bones).
- [ ] The clips run on the parked template export `docs/research/vast-minimax-h3/h3-fun-controlnet-union.json`
      (reference-to-video, no turbo): with its SDPose and RT-DETR subgraph bypassed, `LoadVideo` feeds
      `MiniMaxH3FunControlNetApply` directly. Four clips each on local `comfyui` and on `vast`, same reference image,
      prompt and seed, strength 1: control depth, control pose, both through two chained apply nodes, and the grey
      preview through the export unchanged (SDPose finds the mannequins' poses). If the last one follows as well as
      the drawn pose, ST-223 drops its own pose drawing.
- [ ] For each clip: whether the figures stand and move where the blockout puts them, whether the camera move
      follows, whether the first frame is followed, whether grey or skeleton shows through; judged by eye on the
      first, middle and last frame. Peak VRAM and time on the local GPU, and whether the patch fits beside the int8
      model at all (else v1 int8 is tried).
- [ ] The result goes into `docs/research/blockout-spike/README.md`: which control types the blockout offers, whether
      they combine, whether depth's polarity is right, the move list for ST-221. HS-304 is resolved with it, and every
      story of the feature that the result changes is revised before it becomes `ready`.

## Out of Scope
- Turbo with a control video (a later story if it works)
- Pika H3 Flex with a control video

## Open Questions
- none
