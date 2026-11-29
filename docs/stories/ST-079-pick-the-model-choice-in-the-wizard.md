---
id: ST-079
title: Pick provider and model for keyframes, clips and lip-sync in the wizard
type: task
ui: true
priority: should
size: null
risk: null
depends_on: []
labels: [feature:model-choice]
feature: model-choice
status: in-progress
---

## Task
Feature `model-choice`, decided by the user on 2026-11-29 (ADR 0060 proposed). A new production names the model of
each purpose up front, so the user sees what runs and what it costs before any money is spent.

- The wizards for a music video, a series and a meme share one field group "Models" with three rows: **Keyframes**,
  **Clips**, **Lip-sync**. Each row is a provider dropdown, then a model dropdown that lists the models
  `config/models.yaml` offers for that purpose at that provider, each with its price ("Seedance 2.5 – $0.21/s",
  "Flux 2 Pro – $0.05/image", "local – free"). A provider without credentials is not offered, as today.
- Purposes and their roles (ADR 0060): Keyframes = `image.keyframe`, `image.keyframe.budget`; Clips =
  `video.image_to_video.*`; Lip-sync = `video.lipsync`. A model that several tiers name is listed once.
- Below the rows, one muted line names what follows the chosen providers without a choice: "Edits and character sheets:
  <model of image.edit at the keyframe provider>; first/last frame: <model of video.first_last_frame at the clip
  provider>".
- Defaults: the provider the wizard preselects today, and its `video.image_to_video.quality` / `image.keyframe` /
  `video.lipsync` model.
- Creating writes `providers.image` = keyframe provider, `providers.video` = clip provider, `providers.lipsync` =
  lip-sync provider, and `model_choice: { keyframe, clip, lipsync }` (each `{ provider, model }`) into `project.yaml`
  or `series.yaml`. An episode copies its series' `model_choice`, like its providers.
- The schema accepts `model_choice` in `project.yaml` and `series.yaml`; `validate-file` rejects a model the catalog
  does not list for that purpose and provider, naming the purpose, the provider and the allowed models.
- The board's API returns the catalog for the wizard (`/api/new/options`), built from `config/models.yaml`.
- `new`, `new-series` and the meme CLI are unchanged; they keep writing no `model_choice`.

## Acceptance Criteria
- [ ] The music video, series and meme wizards show the three rows; changing a row's provider refills its model list with that provider's models and prices
- [ ] A new music video's `project.yaml` has `providers.*` and `model_choice` as picked in the wizard
- [ ] A new episode of a series with a `model_choice` gets the same `model_choice`
- [ ] `validate-file` rejects `model_choice.clip: { provider: fal, model: unknown/model }` with the allowed models listed
- [ ] `npm run schema` regenerated, the wizard texts in German and English

## Out of Scope
- Changing the choice of an existing project in the board (hand edit of `project.yaml`)
- The run using the choice (ST-080) and the contact sheet showing it (ST-081)
- Free model slugs outside `config/models.yaml`

## Open Questions
- none
