# Acceptance – ST-248: An edited frame ripples through a clip into the render
Date: 2026-12-19 · Checked by the implementer (delegated, not reviewed by the user)

| Scenario | Test | Result |
|---|---|---|
| An edited frame ripples through a shot's clip | `tests/ripple-feature-check.test.ts` | pass |
| The art director judges the Ripple attempt against its edited frame | `tests/ripple-feature-check.test.ts` | pass |
| A replaced Ripple clip reaches the render | `tests/ripple-feature-check.test.ts` | pass |

Verdict: accepted

The feature spec allows only Goal, Out of scope and Interactions, so the run is summed up in the spec's Goal and
recorded in full here (delegated).

## Real run on the GPU

2026-12-19, local ComfyUI (16 GB GPU), MiniMax H3 Max, done by the developer (ST-248; the builder has no GPU).

- Source: a 5.2 s text-to-video clip of the Max workflow (124 frames, 1920×1088, with sound; 287 s), a woman in a grey
  raincoat on a rainy street.
- `ripple projects/demo --clip …/shot-004.mp4 --at 2 --prompt "her raincoat is red" --shot shot-004 --replace`: 1089 s
  in all, about 270 s for the frame's edit (with the model load) and about 13 min for the Ripple.
- Result: the raincoat is red from the first frame to the last; motion, background and sound stay. 124 frames and
  5.2 s of sound, as the clip. Attempt 2 was filed, the old clip kept as attempt 1, the record written with no hand
  edit.
- Note: the Ripple returns 1912×1084 for a 1920×1088 clip (the upscale's rounding); the render fits it to the frame.
- Earlier runs (ST-244, 1280×720 test clips): an off-grid clip is filled to the 17n+5 grid and cut back; a silent clip
  comes back silent; 320–560 s per 5 s clip.
