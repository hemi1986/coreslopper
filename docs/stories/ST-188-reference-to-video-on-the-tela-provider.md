---
id: ST-188
title: Reference-to-video clips run on the tela provider, with reference modules for recurring subjects
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: must
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-185, ST-186, ST-187]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want a clip to be generated on Tela from my characters', sets' and style references, so that the cast
stays on model across shots without a ComfyUI reference workflow.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q10: reference-to-video on tela, reference modules
baked automatically). `referenceToVideo` on `tela/minimax-h3` (Ref2VA with the Pika Flex LoRA) and
`tela/minimax-h3-anyflow` (ST-179).

- **References.** Up to 9 images, 3 videos (2 to 15 seconds each, 15 seconds together) and 3 audio files, 12 files
  in all (F2 in `h3-ideogram-prompting.md`); more is refused before any call. They travel inside the request in
  the item's order. The prompt names them per kind in that order: `<Picture 1>`, `<Video 1>`, `<Audio 1>` (F19).
- **Reference modules.** An item may list `modules`: each names the reference images of one subject (a character,
  a character state or a set), its `subject` and an optional description. The batch bakes each module first
  (ST-187: cached, so it is baked once per set of images) and passes it to Tela by name at strength 1. A module's
  images are not sent again and take no `<Picture N>` number: the module reaches the model directly, not through the
  prompt's image slots (F25). The prompt defines the module's subject as a `<Subject N>` by its description. In the spike
  (`docs/research/tela-serve-spike/README.md`) a module passed by name put its subject into the clip with and
  without a label in the prompt, and decided who was in the clip even where the prompt described someone else.
- **Without the Tela of this machine** (a remote `TELA_URL`) no module can be baked: the module's images are sent
  as ordinary image references after the item's own, and the batch says so in its log. The 9-image limit then counts
  them.
- **Prompt.** An H3 prompt of the reference form (ST-186), or a plain prompt. A one-sentence prompt next to a video
  reference tends to copy the video (F2); that is a guide rule (ST-203), not a check.
- **Sound.** Generated with the clip unless `params.audio: none`; an audio reference gives the voice or the sound
  the prompt assigns to it.
- **Length and size** as in ST-185: 24 fps, `17k+5` frames, at most 27 seconds; references keep their own aspect.
- Checks before the first call, GPU handover, start settings and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A clip is generated from two image references and a voice reference
  Given a project with model_choice.video tela/minimax-h3 and a reference-to-video item of 5 seconds with two images, one audio file and an h3 prompt that names <Picture 1>, <Picture 2> and <Audio 1>
  When the generation batch runs
  Then Tela gets the three files inside the request in the item's order on the Ref2VA checkpoint, for 124 frames
  And the clip is filed at the item's out path at no cost

Scenario: A module is baked once and used by two clips
  Given two reference-to-video items that list the same module of three character images
  When the generation batch runs
  Then one reference module is baked and both requests name it at strength 1
  And neither request carries the three images

Scenario: More references than the model takes are refused
  Given a reference-to-video item with 10 image references on tela/minimax-h3
  When the generation batch runs
  Then the batch is refused with "tela/minimax-h3 takes at most 9 images, 3 videos, 3 audio files and 12 files in all; this item has 10 images"
  And nothing is sent to Tela

Scenario: With a remote Tela the module's images are sent as references
  Given a remote TELA_URL and a reference-to-video item with one image reference and a module of two images
  When the generation batch runs
  Then no reference module is baked
  And Tela gets three image references, the item's own first

## Out of Scope
- Modules from video or audio references, and a module strength or copy count per item
- Style and voice modules (Tela's concepts `style` and `voice`)
- Choosing modules for the user: the guide of ST-204 says when to list one

## Open Questions
- none
