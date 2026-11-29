---
id: ST-080
title: Generation runs on the project's model choice, a shot may override it
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-079]
labels: [feature:model-choice]
feature: model-choice
status: in-progress
---

## Story
As a user, I want every keyframe, clip and lip-sync of my production to run on the model I chose, unless a shot
visibly says otherwise, so that I know what is generated and what it costs.

## Context
Feature `model-choice`, decided by the user on 2026-11-29 (ADR 0060 proposed; CMD-RunGenerationBatch and
AGG-ModelRoles rules of the same date).

- **Order.** For an item of a covered role (`image.keyframe*`, `video.image_to_video.*`, `video.lipsync`): the batch's
  `--provider` (provider only; the model is that provider's entry of the role, as today), else the shot's
  `model_choice.<purpose>` in `storyboard.yaml`, else the project's `model_choice.<purpose>`, else the role as today.
  The shot is the queue item's shot.
- **What is taken from the choice.** The model slug and the params and price of the catalog entry that lists that
  model at that provider; `params` of the item still win over the entry's params, as today.
- **Estimate.** `generate --dry-run`, `estimate` and the batch's budget check price with the same resolution.
- **Shot override.** `ShotSchema` gets an optional `model_choice` with the same shape; `validate` rejects a model the
  catalog does not list for the purpose and provider.
- **Skills.** `ai-clips` (workspace payload): with a project clip choice, the tier the item names no longer picks the
  model; a shot that needs another model gets `model_choice` on the shot, never `--provider`. `storyboard` documents
  the shot field. Load `writing-for-agents` before editing them.
- The manifest records the provider and model that really ran, as today.

## Acceptance Criteria
Scenario: A clip runs on the project's clip choice whatever tier it names
  Given a project with model_choice.clip provider "fal" and model "bytedance/seedance-2.5/us/image-to-video"
  And a clip item of role "video.image_to_video.fast"
  When the generation batch runs
  Then the clip is generated with model "bytedance/seedance-2.5/us/image-to-video" on "fal"
  And the planned cost uses that model's price

Scenario: A shot's model choice overrides the project's
  Given a project with model_choice.clip provider "comfyui" and model "ltx-i2v"
  And shot "shot-004" with model_choice.clip provider "fal" and model "kling/v4/image-to-video"
  When the generation batch runs a clip item of "shot-004"
  Then the clip is generated with model "kling/v4/image-to-video" on "fal"

Scenario: A project without a model choice resolves as before
  Given a project without model_choice and providers.video "higgsfield"
  And a clip item of role "video.image_to_video.quality"
  When the generation batch runs
  Then the clip is generated with model "kling-video/v3.0/std/image-to-video" on "higgsfield"

Scenario: A shot override with a model outside the catalog is refused
  Given shot "shot-004" with model_choice.clip provider "fal" and model "unknown/model"
  When the storyboard is validated
  Then validation fails with "shot-004: model_choice.clip: fal has no clip model \"unknown/model\""
  And no generation runs

## Out of Scope
- Changing a shot's override in the board (feature `shot-workbench`)
- Roles outside the three purposes

## Open Questions
- none
