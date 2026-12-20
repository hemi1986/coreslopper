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
3. **One catalog model per graph.** The Max graph is `minimax-h3-max` with the presets `turbo`, `fast`, `draft`,
   `pika`, `quality` and `plain`. An earlier id of a model (`aliases`) reads as the model on one preset, so written
   picks keep working. A graph that another graph replaces by a setting leaves the catalog once a run on the user's
   GPU shows the same clip in about the same time.
4. **No shot type changes model or settings.** The operation and the shot type pick the mode of the graph. A camera
   shot on the reference route and a pose blockout run on the Max graph in its own modes, on the pick's settings. A
   shot that needs another speed is marked `hard` and runs on the hard pick. What a model cannot do is refused before
   the first call, with the pick to change; it is never run on another model instead.
5. **`models` says what runs.** `models <project> [--shot <id>]` names the preset and the settings of every
   operation; the board wizard offers each preset with its hint.

## Consequences

- A camera shot on the reference route may move the camera less with a speed LoRA than the 20 steps ADR 0072
  measured. The art director judges the move; the remedy is the hard pick (`plain`, or `settings: { speed: None }`),
  set by the user.
- Still on their own graphs, and to be folded into the Max graph: a depth blockout (the Max graph reads a pose
  only), lip-sync (the Max export has no anchored sound input yet), the Pika Flex graphs, and the `vast` template
  graphs. Until then a Pika model keeps its switch to plain H3 for a control video and an unbenched camera shot.
- The cache key holds the workflow and the params, not the catalog id: a clip made under an earlier id is still a
  cache hit under its preset.
