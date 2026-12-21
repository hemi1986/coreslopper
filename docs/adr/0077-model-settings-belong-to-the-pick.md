---
status: accepted
date: 2026-12-20
---

# The user sets model, speed and size; no shot type changes them

Accepted – 2026-12-20 (user). Amends [ADR 0062](0062-operation-model-catalog.md); supersedes decision 4 of
[ADR 0072](0072-camera-shots-from-the-shot-library.md) and the forced step count of
[ADR 0073](0073-blockouts-steer-clips-through-a-control-video.md) decision 5 for the Max graph.

## Context

What a clip costs in time and what it looks like hangs on three things: the model, its speed LoRA or adapter, and its
size. The user could set none of the last two. The catalog listed every combination as a model of its own (four for
the MiniMax H3 Ultimate Max graph, with the same params copied into each of its operations), and the generation
path changed model and speed by shot type behind the pick: a camera shot left a Max model for plain MiniMax H3 at 20
steps and about 0.9 MP, a pose blockout forced speed None. A video then held clips of another size and look than the
user had chosen, and the user could not tell from a setting what would run.

Whether a clip is image-to-video or reference-to-video, and whether a shot needs a blockout or a camera shot, is the
agent's call. Model, speed and size are the user's.

## Decisions

1. **A pick carries the settings.** `model_choice.<group or operation>` is `{ provider, model }` and, for a model with
   settings, `preset` and `settings`: `{ provider: comfyui, model: minimax-h3-max, preset: quality, settings:
   { megapixels: 1.5 } }`. The hard picks and a shot's own pick take the same.
2. **A catalog model lists what may be set.** `settings` names each setting with its `options` or its `min`/`max`;
   `presets` are named sets of them with a label and a hint, exactly one the default. A setting is a param of the
   model's operations under the same name. The params of a run are the preset's, then the pick's settings, then
   what an operation fixes itself (a Ripple's size). `validate-file` refuses an unknown preset, an unknown setting
   and a value outside a setting.
3. **One catalog model per graph.** The Max graph is `minimax-h3-max` with the presets `pika` (the default),
   `quality`, `turbo`, `fast`, `draft` and `plain`. An earlier id of a model (`aliases`) reads as the model on one
   preset, so written picks keep working. A graph that another graph replaces by a setting leaves the catalog once a
   run on the user's GPU shows the same clip in about the same time.
4. **No shot type changes model or settings.** The operation and the shot type pick the mode of the graph. A camera
   shot on the reference route, a pose and a depth blockout and a lip-sync shot run on the Max graph in its own
   modes, on the pick's settings. A shot that needs another speed is marked `hard` and runs on the hard pick. What a
   model cannot do is refused before the first call, with the pick to change; it is never run on another model
   instead.
5. **`models` says what runs.** `models <project> [--shot <id>]` names the preset and the settings of every
   operation; the board wizard offers each preset with its hint.
6. **The standalone Pika graphs are gone.** `pika-h3-flf2va`, `pika-h3-ref2va` and `pika-h3-ref2va-lipsync` ran the
   Pika Flex LoRAs on the same model files the Max graph loads. On the user's 16 GB card (2026-12-20, one keyframe,
   one prompt, two seeds, 124 frames at 1312x736) the standalone graph took 188 s warm and the Max graph on speed
   Pika Flex, upscale Off, 0.92 MP and without the sound pass 206 s, while a preview render ran beside it; the clips
   are of one kind. The preset `pika` is that setting, and the ids `minimax-h3-pika`, `minimax-h3-pika-lipsync` and
   `minimax-h3-pika-lipsync-full` read as the Max graph on `pika`, `pika` and `quality`. The sound pass (Better
   sound) costs about 70 s more per 5 s clip and is a setting.
7. **Lip-sync is a mode of the pick.** The Max graph lip-syncs in its R2V mode: the keyframe is `<Picture 1>` and the
   adapter anchors the cut vocal as the soundtrack from frame 0 (`MiniMaxH3AddGuide` on the picture pass's guider,
   [ADR 0027](0027-pika-lipsync-audio-guide.md)); its sound pass stays off, since it would replace the vocal. Without a
   lip-sync pick, lip-sync runs on the video pick when that model lip-syncs at the lip-sync provider, so a lip-sync
   shot has the model, speed and size of the other clips.
8. **The prompt form follows the speed.** The Flex, FL2VA and H3 prompt forms are one structure; the Max graph takes
   all three. `queue add` writes the FL2VA form for a clip from its keyframe while the speed is a Pika LoRA.
9. **MiniMax runs only on the Max graph, locally and on `vast`.** The rental runs the same graph: `vast /
   minimax-h3-max` has the local model's presets and settings, and the plain H3 graphs (`minimax-h3`,
   `minimax-h3-control-depth`, `minimax-h3-control-pose`, and on `vast` `minimax-h3`, `minimax-h3-lipsync`,
   `minimax-h3-fhd`, `minimax-h3-fhd-lipsync`) leave the catalog; their ids read as the presets `plain` (0.9 MP, 20
   steps) and `quality` (the Full HD ones). A camera shot on the reference route and a blockout no longer have a
   graph of their own.
10. **The weights are a setting.** `weights` picks the H3 files the graph loads: `int8` (the default, the files the
   graph ships with), `pruned-bf16` or `bf16`; the H3 models, the text encoder, the video VAE and the ControlNet
   patch follow. A 16 GB card runs int8 only. `gpu up` downloads int8 always and the larger sets it is asked for
   (`--weights`, `VAST_H3_WEIGHTS`), and refuses a disk too small for them. Which weights and which preset are the
   default on `vast` is for the vast benchmark to show; until then both are the local ones.

## Consequences

- A camera shot on the reference route may move the camera less with a speed LoRA than the 20 steps ADR 0072
  measured. The art director judges the move; the remedy is the hard pick (`plain`, or `settings: { speed: None }`),
  set by the user.
- A depth blockout runs in the Max graph's ControlNet mode: the Fun ControlNet reads the depth video's frames, and
  the nodes that draw a pose from a video leave the graph with their models.
- The plain MiniMax H3 graphs are gone, local and on `vast` (decision 9).
- The default clip from a text prompt alone (text to video) now runs on the Pika Flex LoRA like every other clip of
  the default preset, where it ran on the MiniMax turbo LoRA at 2.0 MP before.
- The cache key holds the workflow and the params, not the catalog id: a clip made under an earlier id is still a
  cache hit under its preset.
