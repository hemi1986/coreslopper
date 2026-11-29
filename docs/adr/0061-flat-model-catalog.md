---
status: superseded by ADR-0062
date: 2026-11-29
---

# Flat model catalog per purpose

## Status

Accepted — 2026-11-29 (feature `model-catalog`; the user accepted it). Replaces two points of [ADR 0060](0060-model-choice-per-purpose.md):
"The catalog is `config/models.yaml`" (one model per role and provider) and the tier roles as the way to pick a
clip model. Purposes, the shape of `model_choice` and the shot override stay as decided there.

## Context

The catalog of ADR 0060 offers per purpose only the models its tier roles name, at most one per provider. Models that
really run (`pika-h3-flf2va`, `qwen-t2i-quality`, `qwen-edit-quality`) are missing in the wizard and the shot modal,
so the skills pick them with `--workflow` per batch and bypass the user's choice.

## Decision

- `config/models.yaml` gets a flat `catalog` per purpose (`keyframe`, `clip`, `lipsync`): a list of models, each with
  provider, slug, display name, params, price and `maxDuration`; any number of models per provider. Each purpose has
  one default per provider.
- Model behaviour hangs on the model, not on `--workflow`: Pika's FL2VA prompt, start frame, canvas and sound.
- Resolution is shot > project > default of the purpose's provider. Skills and the stage runner pick no models; the
  agent writes a shot override only when the user asks for one in a shot round.
- The tier roles (`video.image_to_video.quality`, …) stay valid as aliases of the clip purpose in existing storyboards
  and batches; slugs do not change, so cache and manifest stay valid.

## Consequences

- `queue add --workflow` and `patch --workflow` go away.
- A new model, e.g. an H3 Full HD variant on vast, is one catalog entry.
