---
id: ST-193
title: Swap the character of a clip, or carry edited keyframes through it
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-192]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want to put one of my characters into a clip of my project, or to carry a change I made in a few
frames through the whole clip, so that footage and finished clips can be reused with the project's cast and look.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10, Q11). Two more forms of the **Clip Edit**
(`editVideo`), on the catalog model `tela/viggle-remake` (model set `viggle-remake`: the swap and the edit
checkpoint of sfumato-ai/Viggle-Remake-INT4, MiniMax H3 community licence; F11, F21 in
`docs/research/tela-local-provider.md`). A project asks for it with `model_choice.video_edit`, or the item's shot
does.

- **`edit: swap`** – the motion, framing and sound of the source clip stay; the person in it becomes the character
  whose references the item lists (1 to 4 images: a character sheet or character references). The prompt names who
  replaces whom.
- **`edit: keyframes`** – the item lists 1 to 4 edited frames of the source clip, each with the second it belongs
  to; Tela carries the change through the clip. The frames are stills of the source that the user or an image edit
  changed.
- **Source.** As in ST-192: a clip or footage of the same project, never changed, at most 27 seconds; the result has
  the source's length and sound.
- **Real people** (Q11): only the project's own clips and footage are sources, and the rule for real people holds
  unchanged for the result. A swap never puts a real person's face into a clip: the references are the project's
  characters.
- The spike on Tela 0.5.20 rendered a swap over HTTP – the source clip and a character image as references on the
  swap checkpoint with the remake switch – in five and a half minutes, of which the render took two; the result kept
  the source's motion and framing. Its reference showed the same person as the clip, so a swap to another identity
  and the keyframe form are verified on a real server when this story is built.
- Checks before the first call, uploads inside the request, GPU handover and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A character replaces the person in a clip
  Given a project with model_choice.video_edit tela/viggle-remake, a footage clip of 4 seconds and an editVideo item with edit "swap" and a character sheet as reference
  When the generation batch runs
  Then Tela gets the clip and the character sheet as references on the swap checkpoint with the remake switch on
  And the filed clip has the source's length and soundtrack

Scenario: A swap without a character reference is refused
  Given an editVideo item with edit "swap" and no reference image
  When the generation batch runs
  Then the batch is refused with "editVideo swap needs 1 to 4 reference images of the character"
  And nothing is sent to Tela

Scenario: Edited keyframes are carried through the clip
  Given an editVideo item with edit "keyframes", a source clip of 8 seconds and two edited frames at 0.5 and 7.9 seconds
  When the generation batch runs on tela/viggle-remake
  Then Tela gets the clip and both frames as references on the edit checkpoint, each frame pinned to its frame number at 24 fps
  And the filed clip has the source's length

Scenario: A keyframe outside the clip is refused
  Given an editVideo item with edit "keyframes" and a frame at 9 seconds for a source clip of 8 seconds
  When the generation batch runs
  Then the batch is refused with "editVideo keyframes: 9 s is outside the 8 s source clip"
  And nothing is sent to Tela

## Out of Scope
- Swapping several people in one clip
- Sources from outside the project (stock libraries, downloads)
- Making the edited keyframes: an image edit or a region patch does that

## Open Questions
- none
