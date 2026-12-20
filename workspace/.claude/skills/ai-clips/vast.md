# Clips on the vast GPU (MiniMax H3 Max)

A project with `providers.video: vast` (and lip-sync with `providers.lipsync: vast`) generates its clips on a rented
vast.ai GPU. The rental runs the same MiniMax H3 Max graph as the local default (`comfyui/workflows/h3-max.json`,
ADR 0077): the catalog model `vast / minimax-h3-max` has the same presets and settings as `comfyui /
minimax-h3-max`, so a clip, a lip-sync shot, a camera shot, a blockout, guide frames, a continued clip and a Ripple
run there exactly as they run locally, and the prompt follows the same rules (`SKILL.md`, [`h3.md`](h3.md)). A clip
costs $0 against the project budget; the rental bills by the hour. The user rents the GPU (`gpu up` or Rent GPU in
the board) – a stage never does; without a ready rental the batch stops with that hint.

## What is different on the rental

- **Weights.** A pick may set `weights`: `int8` (the default, the files the local graph loads), `pruned-bf16` or
  `bf16` (larger H3 models and text encoder, for the 96 GB card). The rental has int8 always and the larger ones
  only when it was rented with them (`gpu up --weights bf16`, or `VAST_H3_WEIGHTS` in `.env`); a clip on weights the
  rental lacks is refused before it runs, naming the missing file. Never change a project's weights yourself: the user picks them.
- Stills, the restore pass, and audio stay on the local `comfyui` provider.
