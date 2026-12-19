---
feature: ripple
title: Change one detail of a clip by editing one of its frames
---

## Goal

The ai-clips agent ripples a clip that is right but for one detail: `ripple` edits the frame at a second, the MiniMax
H3 Max workflow's Ripple mode carries the change through every frame of the clip while motion, timing and sound stay,
the result is the next attempt of the clip's queue item, and the art director judges it against the edited frame.
The user sees the changed clip in the render once it replaces the old one.

Real run (ST-248, 2026-12-19, local 16 GB GPU): a 5.2 s 1080p Max clip rippled at 2 s ("her raincoat is red") in
1089 s – about 270 s for the frame's edit and 13 min for the Ripple; the change held from the first frame to the last
with motion and sound kept. Details in `docs/reviews/ST-248-acceptance.md`.

## Out of scope

- A board button for Ripple, and a Ripple requeued automatically from a verdict
- A window inside a longer clip, more than one edited frame, and clips longer than 243 frames (10.1 s)
- Ripple on `vast` or any model but the Max workflow

## Interactions

- ST-244, ST-245 · CMD-RunGenerationBatch – The Ripple item is `{ operation: rippleVideo, video, references: [edited frame], rippleAtSeconds }` as ST-245 builds it; ST-244 runs it, ST-245 tests the command's use of it.
- ST-245, ST-246 · EVT-ClipRippled – The record in `assets/review/ripples.jsonl` (clip, second, change, edited frame, attempt, attempt file) is ST-245's; ST-246 reads it in the clip review and tests it.
- ST-244, ST-247 · CMD-RunGenerationBatch – The node and LoRAs the Ripple mode loads are the ones ST-247's `doctor` asks the local ComfyUI's `/object_info` for (the Max graph has no lock entry); ST-247 tests it.

