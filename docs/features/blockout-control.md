---
feature: blockout-control
title: Shots planned as blockouts steer their clips through a control video
---

## Goal

The storyboard agent plans a blockout for a shot a prompt cannot place – figures moving against each other, exact
blocking, a camera path the shot library lacks. The ai-clips agent writes it as grey mannequins, solids and camera
keys, `blockout` renders a grey preview and a depth video locally – the depth video or, for pose, the preview
through SDPose is the control video – and the clip is generated on plain
MiniMax H3 with the Fun ControlNet patch, locally or on vast, following the blockout (ADR 0073, amended by ADR 0074). The user sees the
preview beside the keyframe on the contact sheet.

## Out of scope

- Turbo or Pika H3 Flex with a control video; a control video on image-to-video or first-and-last-frame clips
- Free three.js code per shot, Mixamo or paid mannequin moves, text-to-motion
- An approval step for blockouts; editing a blockout on the board

## Interactions

- ST-221, ST-223 · AGG-Blockout – The renderer plays the catalog's moves from the UAL1 and UAL2 Standard GLBs that ST-221 ships (ADR 0074); ST-221's test pins clip names and lengths.
- ST-223, ST-225 · AGG-Blockout – A pose blockout's control video is the grey preview; ST-225's pose graphs run SDPose and RT-DETR over it (ADR 0074) and test that the video reaches SDPose.
- ST-226, ST-227 · CMD-RunGenerationBatch – The control type picks the graph: depth the depth graph with `<shot>.depth.mp4`, pose the pose graph with `<shot>.preview.mp4`; ST-227 tests both.
- ST-222, ST-224 · CMD-RenderBlockout – Rendering reads the shot's `blockout: true` from the validated storyboard and refuses a shot that plans none; ST-224 tests it.
- ST-224, ST-226 · AGG-Blockout – A render is current while the blockout file's hash and the shot's characters on screen equal the render record; ST-226 refuses a clip whose blockout is not current and tests it.
- ST-226, ST-227 · CMD-RunGenerationBatch – The item carries `control: { video, type, strength }` as ST-226 builds it; ST-227 runs and tests it.
- ST-225, ST-227 · CMD-RunGenerationBatch – The control graphs and their tags `cs:control_video`, `cs:control_strength` are ST-225's; ST-227 fills them and tests it.
- ST-224, ST-228 · RM-ContactSheet – The card's three states (current, not rendered, changed) come from the render record of ST-224; ST-228 tests them.
