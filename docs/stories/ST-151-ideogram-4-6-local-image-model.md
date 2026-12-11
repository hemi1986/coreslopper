---
id: ST-151
title: Ideogram 4.6 Dev as a local ComfyUI image model
type: chore
ui: false
priority: could
size: null
risk: null
depends_on: []
labels: [feature:ideogram-model]
feature: ideogram-model
status: done
---

## Context
Ideogram 4.6 Dev renders type and posters well. The user exported the two ComfyUI templates *Ideogram 4.6 · Text
to Image* and *Image Edit* with Export (API) and tagged them. A new ComfyUI workflow is its file plus its catalog
entry in one change (generation slice); no adapter code changes. The edit graph has two `cs_references` consumers
with different slot counts (`images.image1…` on Magic Prompt, `images.image0…` on `ReferenceMultiLatent`).

## Task
- Ship `comfyui/workflows/ideogram-t2i.json` and `ideogram-edit.json`.
- Catalog model `comfyui / ideogram-4.6` ("Ideogram 4.6 Dev (int8)"): `text_to_image` (2 MP, multiples of 32) and
  `image_edit`; not a default, no `character_sheet` until a multi-reference test.
- `comfyui/README.md`: shipped workflows, tagging, model files, 16 GB note, license.
- Bench targets `local-ideogram` and `local-ideogram-exact` (Magic Prompt off).

## Acceptance Criteria
- [x] `inspectWorkflow` reads `ideogram-t2i` as `generateImage` and `ideogram-edit` as `editImage`, both image, no warnings
- [x] An edit with three references links the two extra loaders into both `cs_references` nodes in the same order
- [x] `node_inputs {"6.value": false}` turns Magic Prompt off; the Magic Prompt seed stays as exported
- [x] `qwen-image` stays the default for every image operation
- [x] The catalog notes and the README carry the Ideogram 4.6 Non-Commercial license note

## Out of Scope
- `character_sheet` on Ideogram; resizing the extra edit references
- Download URLs for the weights (no download manifest exists; `doctor` checks installed files via `/object_info`)
- Changing a default after the bench

## Open Questions
- none
