---
id: ST-240
title: Spike whether Ripple edits a clip of master size on the local GPU
type: spike
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-232]
touches: ["docs/research/ripple-spike/**", "docs/domain/events.yaml"]
labels: [feature:h3-max]
feature: h3-max
sources: ["https://github.com/Thefrizzy1/The_frizzy1-Workflows/tree/main/workflows/minimax/h3-ultimate-max-12gb", "https://github.com/WepeNerd/ComfyUI-WepeNerd"]
status: ready-for-human-review
---

## Question
Does the Max workflow's mode Ripple (edit a clip) – one frame of a clip is edited, and the Ripple LoRA carries the
change through the whole clip, which keeps its own sound – give a clip that can replace an attempt of a queue item
on the local 16 GB GPU? The workflow opens Ripple at 0.25 MP and up to 107 frames, about 1316x756 after Steppe 2x,
below the 1920x1088 master. It settles HS-305. The user decided on 2026-12-18 that Ripple becomes the clip's
counterpart of the region patch – a CLI command that takes a clip attempt, a second in it and a change, edits the
frame through `image_edit` and files the result as the next attempt – and that its stories are written from this
spike's result.

## Timebox
One working day, about three hours of render time; scripts and renders are throwaway under
`docs/research/ripple-spike/`, not product code. Generated media is not committed.

## Acceptance Criteria
- [ ] The `WN_RippleClip` node is read from the UI export and the ComfyUI-WepeNerd source: its inputs (clip,
      length, megapixels, the edited frames and their positions), how many edited frames it takes, and what an API
      run has to send in place of the node's Download frame and upload buttons.
- [ ] One clip of 3 s and one of 5.17 s (124 frames) at 1920x1088, made on `minimax-h3-max`, each with one frame
      edited through the local `image_edit` default – a changed colour of one object, and an object removed.
- [ ] Ripple runs on each at 0.25 MP with Steppe 2x, then at the megapixels that give 1920x1088 after Steppe 2x,
      then with Upscale Off at full size if memory allows: for every run the output size, the frame count, the time
      and the peak VRAM, and whether it ran out of memory.
- [ ] For every clip that ran: whether the change holds on the first, middle and last frame, whether everything
      else stays as in the original (by eye and as PSNR outside the changed region), whether motion and timing are
      kept, and whether the sound is the original's.
- [ ] The longest clip and the largest size Ripple holds on 16 GB, and whether a longer clip can be edited in
      parts.
- [ ] The result goes into `docs/research/ripple-spike/README.md` with a recommendation: whether Ripple suits a
      `final` clip, a draft only, or neither; the limits a command would refuse; and the stories to write. HS-305
      is resolved with it.

## Out of Scope
- The Ripple command, its queue handling and a board trigger: a new `/feature` run after this spike
- Ripple on `vast`

## Open Questions
- none
