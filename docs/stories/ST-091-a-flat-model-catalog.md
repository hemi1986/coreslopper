---
id: ST-091
title: A flat model catalog per purpose with several models per provider
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
labels: [feature:model-catalog]
feature: model-catalog
status: in-progress
---

## Task
Feature `model-catalog` (ADR 0061). Today `modelCatalog()` offers only the models the tier roles of
`config/models.yaml` name, at most one per provider, so `pika-h3-flf2va`, `qwen-t2i-quality` and
`qwen-edit-quality` are missing in the wizard and the shot modal.

- `config/models.yaml` gets `catalog.keyframe`, `catalog.clip` and `catalog.lipsync`: lists of
  `{ provider, model, label, params, pricing, maxDuration, default? }`. Exactly one `default: true` per purpose and
  provider; `comfyui` clip default is `pika-h3-flf2va`. Slugs stay as they are (cache, manifest).
- Keyframe lists text-to-image and edit models; an edit model carries `references: true`. A keyframe item with
  references uses the chosen model only if it takes references, else the provider's default edit model.
- The Pika logic (`fl2vaFromPlain`, start frame, canvas, sound) hangs on the catalog entry, not on `--workflow`.
- Resolution: shot `model_choice` > project `model_choice` > the purpose's default for the project's provider.
- The tier roles (`video.image_to_video.*`, `image.keyframe.budget`) stay accepted as aliases of their purpose in
  existing storyboards and batches; they resolve like the purpose.
- Wizard and shot modal list the whole catalog, grouped by provider.
- Update `docs/providers.md` and the header comment of `config/models.yaml`; `npm run schema` after the schema change.

## Acceptance Criteria
- [x] A test with two clip models for one provider: both are offered, the default is preselected
- [x] A comfyui clip item without `--workflow` produces the same job (FL2VA prompt, start frame, canvas, sound) as today with `--workflow pika-h3-flf2va`
- [x] A storyboard and a batch with an old tier role still validate and resolve to the purpose's model
- [x] A model outside the catalog is refused by `validate`
- [x] Wizard and shot modal show `pika-h3-flf2va`, `qwen-t2i-quality` and `qwen-edit-quality`
- [x] typecheck and vitest green

## Out of Scope
- Changing the choice of an existing project in the board
- New models (the H3 Full HD entry is ST-096)

## Open Questions
- none
