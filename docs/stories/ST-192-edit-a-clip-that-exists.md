---
id: ST-192
title: Edit a clip that exists by a prompt, inside a mask, or as a face fix
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want a defect inside an otherwise good clip to be repaired in that clip, so that a wrong hand or a
soft face does not cost a whole new generation with a new seed.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10, Q11). The **Clip Edit** is the new generation
operation `editVideo` (catalog operation `video_edit`, ST-179), on `tela/minimax-h3`. It runs on the tela provider
only; no other provider has a model for it.

- **Item.** `source` (the clip to edit), a prompt that says what the edited part shows, and `edit`:
  - `prompt` – the whole clip is partly regenerated; `strength` from 0.05 to 0.95 (default 0.6) says how far it may
    move away from the source;
  - `mask` – only the masked region is regenerated; the mask is a box (`x`, `y`, `width`, `height` as fractions of
    the frame, as a **Region Patch** names its box) or a mask file (an image or a clip, white is edited); the edge is
    feathered by 12 px; `strength` default 0.85;
  - `face_fix` – the face inside the box or mask is regenerated sharply; needs a mask; `strength` default 0.65
    (Tela's guide value, F23 in `docs/research/h3-ideogram-prompting.md`; in the spike a face fix without a strength
    also changed the picture outside the mask).
- **Source.** A clip or footage file of the same project (Q11): a path outside the project is refused. The source
  file is never changed; the result is a new clip of the source's size and length with the source's sound (F21, F12
  in `docs/research/tela-local-provider.md`). At most 27 seconds.
- **Real people.** The rule for real people holds unchanged: an edit is a generation like any other (Q11).
- **Cache.** The cache key includes the source clip's content, the mask and the edit settings.
- In the spike Tela 0.5.20 rendered a masked edit and a face fix of a 3-second clip over HTTP in 27 to 32 seconds:
  the masked region followed the prompt, the rest of the frame stayed, and the result kept the source's length and
  sound. The source went inside the request.
- Checks before the first call, uploads inside the request, GPU handover and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A masked edit regenerates only the box and keeps the sound
  Given a project clip of 3 seconds with sound and an editVideo item with edit "mask", a box and the prompt "a red scarf around her neck"
  When the generation batch runs on tela/minimax-h3
  Then Tela gets the clip, a mask that is white inside the box, and the strength 0.85
  And the filed clip has the source's size, length and soundtrack
  And the source clip's file is unchanged

Scenario: A face fix needs a mask
  Given an editVideo item with edit "face_fix" and neither a box nor a mask file
  When the generation batch runs
  Then the batch is refused with "editVideo face_fix needs a box or a mask around the face"
  And nothing is sent to Tela

Scenario: A source outside the project is refused
  Given an editVideo item of project "demo" whose source is a file in another project's folder
  When the generation batch runs
  Then the batch is refused with "editVideo edits a clip or footage of this project; the source is outside it"
  And nothing is sent to Tela

Scenario: A project without a clip-edit model names where one is
  Given a project with model_choice.video comfyui/ltx and an editVideo item
  When the generation batch runs
  Then the batch fails with a message that says comfyui has no video_edit model and names tela as the provider that offers one
  And nothing is generated

## Out of Scope
- The character swap and the keyframe-guided edit (ST-193), the clip extension (ST-194) and the clip dub (ST-195)
- Drawing masks in the board; tracking a moving subject (a moving subject needs a mask clip)
- Edits guided by edited keyframes (ST-193)

## Open Questions
- none
