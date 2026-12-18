---
id: ST-233
title: The Max adapter runs the Extend and Multiframe modes
type: task
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-232]
touches: ["comfyui/**", "config/models.yaml", "packages/core/src/**", "packages/providers/src/comfyui*.ts", "docs/providers.md", "tests/**"]
labels: [feature:h3-max]
feature: h3-max
status: ready-for-human-review
---

## Task
Teach `comfyui/workflows/h3-max.json` and its adapter (`packages/providers/src/comfyui-h3-max.ts`, ST-232) the two
modes phase 2 of the feature `h3-max` uses: **Multiframe** for a clip with guide frames and **Extend (continue a
clip)** for a chained clip (FLOW-H3Max). The stories that decide when a mode runs are ST-236 and ST-237; this task
makes the graph and the adapter able to run them.

## Context
The API export dropped the three Guide frame loaders because the workflow opens with them bypassed, as it dropped the
other input boxes (ST-232). In the graph the guides are three chained `MiniMaxH3AddGuide` nodes (`94:92:57`, `:61`,
`:65`, and their copies in the sound pass `94:311`), each at `round(seconds × 24)` of its *Guide n at (s)* float
(`94:55`, `94:59`, `94:63`). Extend reads the Video loader (`27`), takes the clip's last 22 frames and their sound as
the guide at frame 0, and has the boolean *Extend: keep the clip's sound* (`94:85`). First-and-last-frame on vast
already anchors frames the same way: each frame is a reference image `<Picture n>` and a guide at its frame
(`h3-flf2v`, ST-208).

## Acceptance Criteria
- [ ] `h3-max.json`: the Guide frame 1 to 3 loaders are put back, wired as in the UI export and tagged `cs:guide_0`
      to `cs:guide_2`; their times are tagged `cs:guide_at_0` to `cs:guide_at_2`; the Video loader also carries
      `cs:extend_video`; *Extend: keep the clip's sound* is tagged `cs:extend_sound` and stays on.
- [ ] A generation input with `guideFrames: [{ image, atSeconds }]` (one to three) runs the mode Multiframe: the start
      image is `<Picture 1>` with a guide at frame 0, each guide frame the next picture with a guide at
      `round(atSeconds × 24)`, in the main pass and the sound pass; guide nodes and loaders the input does not use
      are removed with their links.
- [ ] A generation input with `extendVideo` runs the mode Extend (continue a clip) with that clip in the Video
      loader and no start image; every other input loader is removed.
- [ ] A graph without the tags a mode needs stops with a `ConfigError` that names the missing tag; `guideFrames`
      together with `extendVideo` or a control video is refused.
- [ ] `doctor` knows the new tags; `comfyui/README.md` (section *MiniMax H3 Ultimate Max*: modes, tags, derivation)
      and `docs/providers.md` name both modes, and the catalog notes of the three Max models list them.
- [ ] A real local run of Multiframe: a 5 s clip from a keyframe and two guide frames at 2 s and 4 s has 124
      frames, and its frames at 0 s, 2 s and 4 s show the keyframe and the two guide frames, judged by eye.
- [ ] A real local run of Extend: a 3 s continuation of a 3 s clip has 107 frames, its first 22 frames repeat the
      last 22 frames of the clip it continues, and the sound runs on, judged by eye and ear.
- [ ] `npm test`, `npm run typecheck` and the gate are green.

## Out of Scope
- Deciding when a mode runs, the cache key and cutting the overlap off (ST-236, ST-237)
- Ripple (the spike ST-240), Last frame only, frame interpolation, sparse attention, the reference sound
- The Max graph on `vast`

## Open Questions
- none
