---
id: ST-209
title: Plain MiniMax H3 runs on the local ComfyUI server
type: chore
ui: false
priority: should
size: null
risk: null
depends_on: [ST-208]
labels: [feature:vast-gpu]
feature: vast-gpu
sources: [docs/research/vast-gpu-rental.md]
status: done
---

## Context
On 2026-12-16 the user said the MiniMax H3 exports of ST-208 were meant for the local ComfyUI server, not only for
the vast rental. Plain MiniMax H3 ran only on `vast` (`plainH3` in the provider table); locally only the Pika H3 Flex
graphs ran. The user's local server already loads the H3 models and the 32B text encoder for Pika.

## Task
Let `comfyui` run plain MiniMax H3: ship vast's text-, image-, reference-to-video and first/last-frame graphs in
`comfyui/workflows/`, add the local catalog model `minimax-h3`, and apply the plain-H3 rules of `generate` by the
catalog model instead of by the `vast` provider.

## Acceptance Criteria
- [x] `comfyui` is a plain-H3 provider; `comfyui/minimax-h3` ("MiniMax H3 (local)") offers `text_to_video`,
      `image_to_video` (`h3: base`), `first_last_frame` and `reference_to_video` (`h3: ref`) and is no default
- [x] `comfyui/workflows/h3-{t2v,i2v,flf2v,ref2va}.json` equal the files in `comfyui/vast/`, checked by a test
- [x] An item on a plain H3 model – on `vast` or local – refuses a Flex or FL2VA prompt, needs `durationSeconds`,
      keeps the model's `maxDuration`, gets the H3 alignment line and skips the local clip options (draft/final,
      SeedVR2)
- [x] `h3.md`, the `ai-clips` and `model-bench` skills, the glossary, `docs/providers.md` and `comfyui/README.md`
      name the local model; `npm test`, `npm run typecheck` and the gate are green

## Out of Scope
- Plain H3 lip-sync locally (Pika lip-sync stays the local lip-sync model)
- A bench of the local model
- MiniMax H3 Image and the Fun ControlNet graph

## Open Questions
- none
