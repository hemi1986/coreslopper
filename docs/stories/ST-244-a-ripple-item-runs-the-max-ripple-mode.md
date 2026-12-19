---
id: ST-244
title: A Ripple item edits a clip from one edited frame in the Max workflow
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: medium
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-240]
labels: [feature:ripple]
feature: ripple
status: in-progress
touches: [packages/providers/src/**, packages/cli/src/generate.ts, packages/core/src/**, config/models.yaml, tests/**]
---

## Story
As a queue run, I want a batch item that carries a clip, one edited frame and its second to run in the Max
workflow's Ripple mode, so that a clip changes as the edited frame shows while its motion, timing and sound stay.

## Context
Feature `ripple`, HS-305 (resolved by the ST-240 spike, `docs/research/ripple-spike/README.md`). A batch item gets the operation `rippleVideo`: `video` (the
source clip), `references` (exactly one: the edited frame) and `rippleAtSeconds` (the edited frame's second in the
clip). The catalog operation is `video_ripple`, offered only by `comfyui/minimax-h3-max` (and the mock's copy of it),
with `megapixels: 0.52` and `upscale: Steppe 2x` in the catalog entry: 1920x1088 at 16:9, about 6 minutes for 3 s on
16 GB. The comfyui adapter puts the graph in mode "Ripple (edit a clip)" (index 8), adds a `WN_RippleClip` node fed by
the uploaded clip (`duration` the clip's length on H3's 17n+5 grid at 24 fps, `window_start` 0, one marker at
`round(rippleAtSeconds × 24)` with an empty `edited`), loads the uploaded edited frame on `WN_RippleApply`'s
`edited_anchor_1`, and wires the Ripple Clip's `ripple`, `frames_to_edit` and `audio` outputs into `94:196`, `94:197`
and `94:198` – the spike's wiring (`docs/research/ripple-spike/spike.mts`). The clip keeps its length and the source's
sound: the node rounds a clip off the 17n+5 grid down (a real 120-frame clip came back with 107), so such a clip is
filled up to the grid with its last frame and the result cut back to the clip's frames. Refused before any call: a clip longer than 243 frames (10.1 s) and a second outside the clip. A video model choice
whose model has no `video_ripple` falls back to the provider's default for it, the Max workflow, as the catalog does
for any operation (ADR 0062), on a project of another provider the local one; only a forced `--provider` without it
refuses with the catalog's message. A window inside the clip and more than one edited frame are left out. The window, the
defaults and the refusals are delegated decisions, not reviewed by the user.

## Acceptance Criteria

Scenario: A Ripple item runs the Max workflow's Ripple mode
  Given a 5-second clip "assets/clips/shot-004.mp4" and an edited frame of its second 2 on the model "comfyui/minimax-h3-max"
  When the queue run generates a Ripple item of them
  Then the workflow runs in the mode "Ripple (edit a clip)" with the uploaded clip, 0.52 megapixels, "Steppe 2x" and one marker at frame 48
  And the edited frame is loaded on "edited_anchor_1"
  And the clip is filed

Scenario: A clip longer than 243 frames is refused
  Given a 12-second clip and an edited frame of its second 2 on the model "comfyui/minimax-h3-max"
  When the queue run generates a Ripple item of them
  Then the batch is refused before any call with "ripple: the clip is 12.0 s; Ripple edits at most 243 frames (10.1 s)"

Scenario: An edited frame outside the clip is refused
  Given a 5-second clip and an edited frame of its second 6 on the model "comfyui/minimax-h3-max"
  When the queue run generates a Ripple item of them
  Then the batch is refused before any call with "ripple: the edited frame at 6.0 s lies outside the 5.0 s clip"

Scenario: A Ripple item runs on the Max workflow whatever the clip model
  Given a 5-second clip and an edited frame of its second 2 whose video model is "comfyui/minimax-h3"
  When the queue run generates a Ripple item of them
  Then the item runs on "comfyui/minimax-h3-max" in the mode "Ripple (edit a clip)"

## Out of Scope
- A window inside a longer clip, and more than one edited frame
- Ripple on `vast` or any model but the Max workflow
- The `ripple` command (ST-245)

## Open Questions
- none
