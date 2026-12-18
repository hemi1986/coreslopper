---
feature: h3-max
title: MiniMax H3 Max runs the local clips, with guide frames and continued clips
---

## Goal

The local clips run on the_frizzy1's MiniMax H3 Ultimate Max workflow (ST-232). The storyboard agent gives a shot up
to three guide frames – pictures its clip passes through at a moment of the song or script – and chains shots of one
take; the queue generates each guide frame as a keyframe, the clip runs in the workflow's Multiframe mode, and a
chained clip continues its predecessor's motion and sound in the Extend mode. The user sees a shot's guide frames
beside its keyframe on the contact sheet. A spike measures whether Ripple can edit a clip of master size.

## Out of scope

- The Ripple command, its queue handling and a board trigger: a new feature after the spike (ST-240)
- One shot made of several generations; guide frames on a chained shot, a camera shot or a blockout shot
- Last frame only, frame interpolation, sparse attention and the reference sound of the workflow
- The Max workflow on `vast`; guide frames or Extend on any other model

## Interactions

- ST-234, ST-235 · AGG-Storyboard – The queue reads a shot's guide frames, in order and with their seconds after the shot's start, from the validated storyboard; ST-235 tests it.
- ST-235, ST-236 · CMD-AddQueueItem – The clip item carries `guideFrames: [{ image, atSeconds }]` as ST-235 builds it; ST-236 runs and tests it.
- ST-233, ST-236 · CMD-RunGenerationBatch – The Multiframe mode and its tags `cs:guide_<n>`, `cs:guide_at_<n>` are ST-233's; ST-236 fills them and tests it.
- ST-233, ST-237 · CMD-RunGenerationBatch – The Extend mode and its tag `cs:extend_video` are ST-233's; ST-237 fills it, cuts the 22 frames off and tests it.
- ST-235, ST-238 · RM-ContactSheet – A guide frame's image is the file ST-235 files, `assets/keyframes/<shot>.guide-<n>.png`; ST-238 shows it and tests it.
