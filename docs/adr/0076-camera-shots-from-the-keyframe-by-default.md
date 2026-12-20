---
status: proposed
date: 2026-12-20
---

# Camera shots from the keyframe by default; the reference route on request

Proposed – 2026-12-20, from a production run on the MiniMax H3 Max graph. It supersedes decisions 1, 2 and 4 of
ADR 0072 for the default; they stay in force for the reference route.

ADR 0072 renders a camera-shot clip as reference-to-video without a keyframe, 20 steps without turbo, on plain
MiniMax H3. On a project whose video model is H3 Max at 2.0 MP that route gave one clip at about 1280x736, with
another look and another speed than every other shot of the video. A camera shot that stands out of the edit by its
size and look costs more than the weaker camera move ADR 0072 measured for keyframe completion.

## Decisions

1. **From the keyframe, on the shot's model.** A shot that names a `cameraShot` is built like any AI clip: its
   keyframe on the image model, then image-to-video (or first-and-last frame) on the shot's or the project's video
   model, at its catalog settings. The camera move goes into the prompt, written from the Shot Library recipe; the
   clip keeps the library's length and its Clip In-Point (ADR 0072 decision 3), and a crash zoom is still ramped.
2. **The reference route is an opt-in.** `cameraRoute: reference` on the shot keeps ADR 0072's route: reference-to-
   video from character and prop references without a keyframe, 20 steps without turbo, on plain MiniMax H3 (Pika for
   a benched shot).
3. **The review follows the route.** A clip from the keyframe is measured against the keyframe it starts from and
   judged against the recipe's effect; a reference-route clip is judged as before, with background drift allowed.

## Consequences

- The camera move may come out weaker: the library measured that keyframe completion suppresses camera motion. The
  art director judges the move against the recipe; a shot whose move does not happen gets a rewritten prompt or the
  reference route.
- Every model that takes image-to-video can render a camera shot; nothing switches models silently.
