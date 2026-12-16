---
id: ST-210
title: MiniMax H3 Image runs on the local ComfyUI server
type: chore
ui: false
priority: should
size: null
risk: null
depends_on: [ST-209]
labels: [feature:vast-gpu]
feature: vast-gpu
sources: [docs/research/vast-gpu-rental.md]
status: done
---

## Context
The user exported the MiniMax H3 Image templates (text-to-image and edit) on 2026-12-16 and asked for them on the
local ComfyUI server. The MiniMax-H3-Image licence excludes the EU, the UK, South Korea and the US; the user has
asked MiniMax for a licence and decided to build it anyway. The research notes had the MiniMax H3 territory clause
the wrong way round.

## Task
Tag both exports for the adapter, ship them in `comfyui/workflows/`, add the local catalog model `minimax-h3-image`
with its licence, and correct the licence statements in the research notes.

## Acceptance Criteria
- [x] `h3-image-t2i.json` fits `generateImage` and `h3-image-edit.json` fits `editImage`, both without warnings:
      prompt, seed, output, the t2i size (`cs_resolution`) and the edit's image and extra references (both image
      consumers) are tagged; the enhancer switch is node 61 in both files
- [x] `comfyui/minimax-h3-image` offers `text_to_image` (4 MP, multiples of 32) and `image_edit`, is no default, and
      its notes carry the licence terms
- [x] `comfyui/README.md` and `docs/providers.md` describe the model and its licence; the research notes state the
      territory clause correctly; `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- A model bench against Ideogram and Qwen
- MiniMax H3 Image as a default, or for `character_sheet` and `background_removal`

## Open Questions
- none
