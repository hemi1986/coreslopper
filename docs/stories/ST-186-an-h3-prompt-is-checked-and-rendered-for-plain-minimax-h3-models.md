---
id: ST-186
title: An H3 prompt is checked and rendered for plain MiniMax H3 models
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: must
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-179]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want prompts for MiniMax H3 to be written in the form the model was trained on and checked before
they cost GPU time, so that shots, speech and references land where the storyboard wants them on Tela and on the
rented GPU alike.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q6, Q8: plain H3 models take the official H3 form on
`tela` and on `vast`; the Pika models keep their Flex and FL2VA objects). The **H3 Prompt** is a structured object
on a generation item (`h3`), next to `prompt`, `flex` and `fl2va`; an item gives exactly one of the four.
`generate` checks it and renders it into the prompt text, as it does for a Flex prompt.

- **Where.** On every catalog operation marked `h3: base` or `h3: ref` (ST-179): the tela H3 models and the vast H3
  model. On a Pika model it is refused with the hint to use `flex` or `fl2va`; on any other model with the hint to
  use `prompt`. A plain `prompt` stays allowed on every model: Tela's own guide asks for one to three plain sentences
  for a first-and-last-frame transition (F21).
- **Base form** (`h3: base`: text-to-video, image-to-video, first-and-last-frame; F1, F11–F13):
  `shots` (1 or more; each `text`, every shot after the first with `at` in seconds), `soundscape`, `music`
  (optional). Rendered as three label lines in this order: `integrated_multimodal_description: [Shot 1] …
  [Shot 2] At MM:SS.mmm, …`, `overall_soundscape: …`, `non_diegetic_music: …` (`N/A` without music).
- **Reference form** (`h3: ref`: reference-to-video, lip-sync, clip edits; F2, F14–F17): `subjects` (1 or more
  definitions, numbered in order as `<Subject N>`), `summary` (`tasks` from keyframe completion, reference
  generation, video editing, video continuation, audio reuse, audio reference; and `text`), `retention` (one entry
  per subject or audio: the label, its marker, the shots it appears in, a text), `shots` as above with an optional
  `style` sentence before the first, `soundscape`, `music`. Rendered as the six sections `subject_definitions`,
  `summary`, `retention_analysis`, `detailed_description`, `overall_soundscape`, `non_diegetic_music`.
- **Checks before any call.** Shot times rise strictly and lie inside the clip's length; the first shot has no
  time. A marker is one of `fully_preserved`, `partially_preserved`, `attribute_transfer`, `weak_reference` for a
  subject and `fully_copy`, `partially_copy`, `reference`, `weak_reference` for an audio. Every `<Subject N>` in a
  shot is defined. Every `<Picture N>`, `<Video N>` and `<Audio N>` has a reference of its kind: they are counted
  per kind in the order of the item's references (F19). A `<d>` block starts with a language tag such as
  `[German]`. A retention entry carries no speaker id.
- **Keyframes.** On `vast` an image-to-video or first-and-last-frame prompt opens with the alignment line of the
  base guide (F12), with the clip's length to two decimals. On `tela` the first and the last frame are unlabelled:
  no alignment line is written, and a base-form prompt that names `<Picture N>` is refused (F21).
- **Exact layout.** F11–F16 came through a summarising reader. The renderer's layout – blank lines, the alignment
  lines' brackets – is pinned by fixtures copied from the two official guides when this story is built (HS-300):
  `hf download MiniMaxAI/MiniMax-H3 --include "docs/VIDEO_PROMPT_WRITING_GUIDE_*_en.md"`. The fixtures hold the
  skeletons only, never the guides' text.
- The words inside the fields are the agent's work, guided by `ai-clips` (ST-203); this story checks form only.

## Acceptance Criteria

Scenario: A base-form prompt with two shots is rendered into the three fields
  Given a text-to-video item of 5 seconds on tela/minimax-h3 with an h3 prompt of two shots, the second at 2.5 seconds, a soundscape and no music
  When the generation batch runs
  Then the prompt Tela gets has the lines "integrated_multimodal_description: [Shot 1] …", "overall_soundscape: …" and "non_diegetic_music: N/A" in this order
  And its second shot reads "[Shot 2] At 00:02.500, " followed by the shot's text

Scenario: A label without a reference is refused
  Given a reference-to-video item with one image reference whose h3 prompt names <Picture 2>
  When the generation batch runs
  Then the batch is refused with "The h3 prompt names <Picture 2>, but the item has 1 image reference"
  And nothing is generated

Scenario: A shot outside the clip is refused
  Given a text-to-video item of 4 seconds whose h3 prompt has a second shot at 4.5 seconds
  When the generation batch runs
  Then the batch is refused with "h3 shot 2 starts at 4.5 s, outside the 4 s clip"
  And nothing is generated

Scenario: An h3 prompt on a Pika model is refused with the right object
  Given a reference-to-video item with an h3 prompt that resolves to a Pika Flex model
  When the generation batch runs
  Then the batch is refused with a message that names the model and says to give "flex" for it
  And nothing is generated

## Out of Scope
- Writing the prompt: the guides of ST-203 and, when the user installed it, the official `h3-prompt-writing` skill
- Sentence and word counts of the guides (1 to 4 sentences of soundscape, 350 to 500 words of description): guide
  rules, not checks
- `<scenetrans>` and `<cutoff>`: passed through as written; their syntax is not verified (F17)

## Open Questions
- none
