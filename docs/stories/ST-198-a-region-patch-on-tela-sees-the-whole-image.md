---
id: ST-198
title: A region patch on the tela provider runs as a masked edit or a face fix
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-PatchRegion
ui: false
priority: should
size: null
risk: null
events: [EVT-RegionPatched]
depends_on: [ST-190]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want a region patch on Tela to repair the box with the whole picture in view, so that the patched
hand or face matches the light and the style around it instead of looking pasted in.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q10; CMD-PatchRegion rule on `tela`). A **Region Patch**
today crops the box, edits the crop, and pastes it back: the model never sees the rest of the image.

- **On tela.** When the project's image edit resolves to a tela model, the patch sends the whole image with a mask
  that is white inside the box (F13, F21 in `docs/research/tela-local-provider.md`), and the model regenerates only
  the masked region. `--face-fix` on the patch command asks for Tela's face fix of the box instead: for a face that
  is soft or off-model.
- **Pixels outside the box do not change.** The result is still pasted back into the original through the box with
  the soft edge of today's patch, so every pixel outside the box is the original's, whatever the model returned.
- **Model.** The still model that takes a mask: `tela/minimax-h3-image`. Ideogram 4.6 edits by instruction and takes
  no mask (F7 in `docs/research/h3-ideogram-prompting.md`); a project on `tela/ideogram-4.6` patches on
  `tela/minimax-h3-image` when its model set is installed, and otherwise as a crop edit on Ideogram, as today.
- **Strength.** 0.85 for a masked edit, 0.65 for a face fix (Tela's guide values, F23); `--strength` from 0.05 to
  0.95 overrides.
- The patched image is the next attempt of the image's queue item, as today (HS-40). On every other provider the
  patch stays the crop edit.
- Cache, manifest and budget work through `generate` as for every edit; cost 0.

## Acceptance Criteria

Scenario: A region patch on tela sends the whole image with a mask
  Given a project whose image edit resolves to tela/minimax-h3-image and a keyframe with a box around a hand
  When the user patches the region with the prompt "a relaxed hand with five fingers"
  Then Tela gets the whole keyframe, a mask that is white inside the box, and the strength 0.85
  And the patched image is the next attempt of the keyframe's queue item

Scenario: Pixels outside the box stay the original's
  Given a region patch on tela whose result differs from the original everywhere
  When the patch is pasted back
  Then every pixel outside the box and its soft edge equals the original keyframe's

Scenario: A face fix patches the box at the face-fix strength
  Given a project whose image edit resolves to tela/minimax-h3-image and a box around a face
  When the user patches the region with --face-fix
  Then Tela is asked for a face fix of the masked region with the strength 0.65

Scenario: An Ideogram project without the H3 Image set patches as a crop edit
  Given a project with model_choice.image tela/ideogram-4.6 and no installed model set "minimax-h3-image"
  When the user patches a region
  Then the box is cropped, edited on tela/ideogram-4.6 and pasted back as on every other provider

## Out of Scope
- Region patches of clips: a clip edit (ST-192)
- Free-form masks: a patch names a box
- A face-fix switch in the board's patch dialog (ST-202 lists what the board shows)

## Open Questions
- none
