---
status: accepted
date: 2026-11-29
---

# One model catalog by operation, the user picks provider and model

## Status

Accepted — 2026-11-29 (the user asked for it and accepted it). Supersedes [ADR 0060](0060-model-choice-per-purpose.md)
and [ADR 0061](0061-flat-model-catalog.md).

## Context

ADR 0060 and 0061 let the user pick a model for three purposes – keyframe, clip, lip-sync – while every other
generation kept its model role with a base provider, `alternatives.<provider>`, tier names, `params.workflow`, and
`models.<role>` overrides. So a pick covered only part of a production: an edit, a character sheet, a cutout, a
first/last-frame or text-to-video clip, the restore pass, speech, sound, and music still ran on whatever their role
named, the LTX lip-sync workflow was reachable only through `params.workflow` (which ST-092 took from the agents), the
MiniMax H3 image-to-video workflow was listed as "Pika", and the local workflows were the user's own files that the
repository did not ship. The user wants to pick a provider and a model and rely on every operation working.

## Decision

1. **The catalog is by operation.** `config/models.yaml` lists catalog models: a provider, an id, a label, and per
   operation the slug or workflow it sends with its params, price, and length limit. The operations are
   `text_to_image`, `image_edit`, `character_sheet`, `background_removal` (group `image`); `text_to_video`,
   `image_to_video`, `first_last_frame`, `reference_to_video`, `video_upscale` (`video`); `lipsync`; `voice`,
   `voice_design`, `sfx`, `music` (`audio`). Exactly one model per provider and operation is the default. Model
   roles, alternatives, and tiers are gone from the file.
2. **The user picks per group, and may pick per operation.** `model_choice` holds a pick per group (`image`, `video`,
   `lipsync`, `audio`) and optionally one per operation. The board wizard shows the four groups and, under "Per
   operation", what each operation runs on, each changeable. A shot may override a group or an operation.
3. **One resolution rule.** An operation runs on the shot's pick for it, then the shot's group pick, then the
   project's operation pick, then the project's group pick when that model does it; else on the operation's default at
   the group's provider; else on the local default (ComfyUI). A batch provider override keeps a pick at that provider
   and else takes its default. `resolveOperation` in `packages/core/src/models.ts` is the only implementation; the
   board script mirrors it for display and the server checks every choice.
4. **Nothing else picks a model.** A batch item's role is only a name for what it is for. `params.workflow`,
   `params.video_model`, `queue add --workflow`, and `patch --workflow` are refused with a hint to `model_choice`;
   `models.<role>` in `project.yaml` is ignored with a warning. The bench alone may pin a slug or workflow for its own
   runs (`BatchConfig.pin`), because comparing a model before it enters the catalog is its job.
5. **The workflows ship.** The 23 ComfyUI workflows go into `comfyui/workflows/` and every workspace gets them. A new
   workflow is its file plus a catalog entry in the same change. A test checks that every ComfyUI and vast entry's
   workflow exists and fits its operation, that every shipped workflow is in the catalog, and that every provider and
   operation resolves; `doctor` reports the same mismatches in a workspace; `models <project>` prints the resolution.
6. **Old choices still read.** `keyframe` and `clip` keys read as `image` and `video`, and a pick that names a slug
   instead of an id finds the catalog model that sends it. Slugs stay the cache's and the manifest's names, so nothing
   generated so far is invalidated.

## Consequences

- A model a provider lacks for an operation runs locally and the wizard says so; a project without a local ComfyUI has
  to pick a cloud model for such an operation, or the generation stops with the providers that offer it.
- With one image model per project, the edit and character-sheet models follow it; a quality text-to-image model gets
  its quality edit model, and a model without an edit hands edits to its provider's default.
- Shipping the workflows means `update` brings them into a workspace that has its own copies: identical files pass
  unchanged, the five with neutralised sample text arrive as conflict copies the user may take or drop (the tagged
  inputs are overwritten at run time, so both behave the same).
- ST-091–ST-093's tests and docs move to groups and operations; the story ids stay in the test titles.
