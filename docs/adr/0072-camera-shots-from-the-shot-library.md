---
status: accepted
date: 2026-12-16
---

# Camera shots from a vendored shot library, rendered without keyframe and turbo

Accepted – 2026-12-16 (user). Proposed the same day (feature `h3-camera-shots`); the four decisions below are the user's.

MiniMax H3 documents twelve camera primitives and no named shots. loopforge's MIT-licensed
[`minimaxh3-shots-skills`](https://github.com/loopforge0/minimaxh3-shots-skills) composes 29 verified named shots
(dolly zoom, whip pan, crash zoom, orbit, crane, …) from them and measured what makes a camera move happen at all.
We vendor it as the **Shot Library** (`workspace/.claude/skills/h3-camera-shots/`, pinned in `skills-lock.json`), the
storyboard names a **Camera Shot** per AI clip, and `generate` renders it with the settings the library measured.

## Decisions

1. **No keyframe.** A camera-shot clip is reference-to-video from the shot's character and prop references, the
   environment in text, the references at full size (`ref_image_size: max`), the summary task `reference
   generation`. The library measured that a background plate halves the move, `match` pins the opening composition,
   and keyframe completion suppresses camera motion. We give up exact plate continuity for these shots; the
   background may drift. The keyframe stays for the contact sheet and the shot review.
2. **No turbo for camera shots.** They run 20 steps without the turbo LoRA (`res_multistep`/`simple`); the 4- and
   8-step LoRAs suppress camera motion almost entirely. A clip takes about four to five times as long. Every other
   clip keeps its fast workflow.
3. **Clip in-point.** A camera shot needs 124 frames (about 5.2 s), three-phase shots 192 (8 s); storyboard shots are
   often shorter. The clip is rendered at the library's length and the shot plays it from its **Clip In-Point**.
4. **All H3 workflows, Pika on probation.** Plain MiniMax H3 (local `comfyui/minimax-h3` and `vast`) renders camera
   shots. Pika H3 Flex runs a distilled LoRA with an LCM sampler; whether a camera clause works there is unmeasured,
   so a camera-shot item on a Pika model switches to plain H3 of its provider until a bench shows it works. (Superseded by ADR 0077: no shot type changes the model or its settings.)

## Consequences

- The crash zooms need a step after the render: H3 takes 1.7–2.6 s over a zoom whatever the prompt says. `generate`
  ramps the zoom to three frames (the library's `snap.py`, ported to the CLI); the clip gets shorter by the time
  saved, and no Python or ffmpeg is called by the agent.
- Lip-sync shots and first-and-last-frame clips take no camera shot.
- The library's prompts were developed on human subjects at 1344×768; animals, objects and the untested direction of
  a move are reasoned, not measured. The art director judges the first render against the recipe's "what a viewer
  sees".
