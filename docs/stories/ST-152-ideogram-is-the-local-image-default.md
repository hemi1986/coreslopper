---
id: ST-152
title: Ideogram 4.6 is the local default for text to image and image edits
type: chore
ui: false
priority: should
size: null
risk: null
depends_on: [ST-151]
labels: [feature:ideogram-model]
feature: ideogram-model
status: done
---

## Context
Qwen Image 2.1 moved from Apache 2.0 to the Qwen Research License: research and evaluation only, commercial use
only with a separate agreement with Alibaba. Ideogram 4.6 Non-Commercial allows commercial use below USD 1 million
annual revenue including affiliates. For the users coreslopper targets that is the more usable default, so the user
decided to make `ideogram-4.6` the local default for the two operations it has (ST-151), before a bench run.

## Task
- `config/models.yaml`: `default: true` moves from `qwen-image` to `ideogram-4.6` for `text_to_image` and
  `image_edit`. `character_sheet` and `background_removal` stay on `qwen-image` (Ideogram has neither yet).
- License notes on every Qwen Image 2.1 operation; `comfyui/README.md` marks the new defaults and names both licenses.
- Bench: `local` now runs Ideogram; a `local-qwen` target keeps the comparison.

## Acceptance Criteria
- [x] A comfyui project without a model choice runs keyframes on `ideogram-t2i` and edits on `ideogram-edit`
- [x] Character sheets and background removal still run on Qwen
- [x] The board preselects `ideogram-4.6` as the local image model
- [x] Every Qwen Image 2.1 catalog operation and the README carry the Qwen Research License note

## Out of Scope
- Ideogram for `character_sheet` (needs a multi-reference test) and `background_removal`
- Removing the Qwen models

## Open Questions
- none
