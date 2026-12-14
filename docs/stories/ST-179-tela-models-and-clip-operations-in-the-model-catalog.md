---
id: ST-179
title: The tela provider, its models and three clip operations enter the model catalog
type: task
ui: false
priority: must
size: null
risk: null
depends_on: [ST-178]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q3, Q10; ADR 0071 proposed). Tela becomes a provider a
model choice can name; ComfyUI stays the local default every operation falls back to. The catalog stays the one
place that says what runs where (ADR 0062): a tela model is picked like any other, per **Model Group** or per
**Catalog Operation**.

Adopted from the research: the recommended settings per model (F6 in `h3-ideogram-prompting.md`), the model files
and their sources (F10, F11 in `tela-local-provider.md`; HS-290, HS-291, HS-298), 27 seconds as the longest clip (F3).
Rejected: Tela's presets (`default` names a checkpoint without a known source, HS-290) and the INT8 text encoder as
default (more than twice the prompt-encoding time on a 16 GB card, HS-291).

## Task
1. `tela` is a provider (one entry in the provider table of ST-178): a **Local Provider**, free per generation, for
   the groups `image`, `video` and `lipsync`. It needs no key; it counts as set up when `TELA_URL` is set or a
   `tela` binary is found. `LOCAL_PROVIDER` stays `comfyui`.
2. Three **Catalog Operations** join the `video` group: `video_edit`, `video_extension`, `video_dub`. The
   generation operations `editVideo`, `extendVideo`, `dubVideo` and `bakeReference` map to them (`bakeReference` has
   no catalog operation of its own: it runs with the settings of the item's `reference_to_video` model).
3. A catalog operation may carry three new optional fields:
   - `h3: base | ref` – a plain MiniMax H3 model and which **H3 Prompt** form it takes (ST-186). The `vast` models
     get it too.
   - `control: true` – the operation takes a **Control Video** (ST-196).
   - `requires: [<model set>, …]` – the **Model Sets** it needs (ST-180).
4. `config/tela-models.yaml` lists the model sets: per set its files, each with source repository, path in the
   repository, folder in the Tela model folder, size, and the set's licence, licence page and `gated`.
   The sets: `minimax-h3` (the INT8 Ref2VA and FL2VA checkpoints, the INT4 text encoder, both VAEs, the Pika Flex
   and the turbo LoRAs), `minimax-h3-int4` (the INT4 checkpoints as a smaller alternative, required by no catalog
   model), `minimax-h3-image`, `minimax-h3-controlnet` (the ControlNet patch a **Control Video** needs), `anyflow2`,
   `viggle-remake`, `relayvsr`, `seedvr2`, `ideogram-4.6`.
5. The catalog entries of `config/models.yaml`, all at price 0:

   | Model | Operations (default unless marked) | Runs on |
   |---|---|---|
   | `tela/minimax-h3` | `text_to_video`, `image_to_video`, `first_last_frame` (FL2VA, 8-step turbo LoRA, `h3: base`), `reference_to_video` (Ref2VA, Pika Flex LoRA, 6 steps, `h3: ref`), `video_edit` (prompt, mask, face fix), `video_extension`, `video_dub`; `control: true` on the four clip operations (with the set `minimax-h3-controlnet`); `maxDuration: 27` | set `minimax-h3`, with `minimax-h3-controlnet` for a control video |
   | `tela/minimax-h3-quality` | `text_to_video`, `image_to_video`, `first_last_frame` (FL2VA, 25 steps, no LoRA), not default | set `minimax-h3` |
   | `tela/minimax-h3-anyflow` | `text_to_video`, `reference_to_video` (AnyFlow 2.0, 4 steps), not default | sets `minimax-h3`, `anyflow2` |
   | `tela/viggle-remake` | `video_edit` (character swap and keyframe edit), not default | set `viggle-remake` |
   | `tela/minimax-h3-lipsync` | `lipsync` (Ref2VA, Pika Flex LoRA, the vocal forced) | set `minimax-h3` |
   | `tela/relayvsr` | `video_upscale` | set `relayvsr` |
   | `tela/seedvr2` | `video_upscale`, not default | set `seedvr2` |
   | `tela/ideogram-4.6` | `text_to_image`, `image_edit` | set `ideogram-4.6` |
   | `tela/minimax-h3-image` | `text_to_image`, `image_edit` (mask and face fix), not default | set `minimax-h3-image` |

   `character_sheet`, `background_removal` and every audio operation have no tela model and fall back to `comfyui`.
   Each entry's notes name the licence of its files, as the ComfyUI Ideogram entries do.
6. `npm run cli -- models <project>` shows the three new operations and what each runs on; `validate-file` accepts
   `provider: tela` in `providers.image`, `.video`, `.lipsync` and in a `model_choice`, and refuses
   `providers.audio: tela`.

## Acceptance Criteria
- [ ] A project with `model_choice.video: { provider: tela, model: minimax-h3 }` resolves `image_to_video`, `reference_to_video`, `video_edit`, `video_extension` and `video_dub` to `tela/minimax-h3`, and `video_upscale` to `tela/relayvsr`
- [ ] The same project resolves `text_to_image` to its image provider's default and every audio operation to `comfyui`; a project without a model choice and with `providers.video: comfyui` resolves no operation to `tela`
- [ ] `video_edit`, `video_extension` and `video_dub` on a project whose video provider has no model for them fail with the message that names the providers offering them (`tela`), and do not fall back to `comfyui`
- [ ] The catalog schema refuses a tela model for an audio operation, a `requires` entry that `config/tela-models.yaml` does not list, and two defaults for one tela operation
- [ ] Every file of `config/tela-models.yaml` names a repository, a licence and a size; a test checks that every set a tela catalog operation requires exists
- [ ] `npm run schema` is run and `schema/` is committed; `docs/providers.md` lists the tela models with their licences
- [ ] `scripts/runtime-files.mjs` ships `config/tela-models.yaml`

## Out of Scope
- Running anything on Tela (ST-185 and later)
- A tela default for any group: the board and `init` keep preselecting what they preselect today
- Tela's dials (HS-292) and `--shots` storyboards (HS-293)

## Open Questions
- none
