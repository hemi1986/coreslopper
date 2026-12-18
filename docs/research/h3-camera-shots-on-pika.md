---
topic: h3-camera-shots-on-pika
question: "Does a camera shot's prompt move the camera on Pika H3 Flex reference-to-video (distilled LoRA, LCM sampler) as it does on plain MiniMax H3 without the turbo LoRA?"
created: 2026-12-18
retrieved: 2026-12-18
expires: 2027-12-18
stack: ["comfyui (local)", "minimax-h3 (h3-ref2va)", "minimax-h3-pika (pika-h3-ref2va)"]
---

# Research: h3-camera-shots-on-pika

## Question
Does a camera shot's prompt move the camera on Pika H3 Flex reference-to-video (distilled LoRA, LCM sampler) as it
does on plain MiniMax H3 without the turbo LoRA?

## Status

[OPEN] The bench has not run yet, so there is no result and no verdict. A camera-shot item on a Pika model keeps
switching to plain MiniMax H3 (ADR 0072 decision 4, ST-215).

## Findings

### F1 – The bench can compare both models on the same words
- **Statement:** The bench set `camera-shots` (`bench/cases/camera-*.yaml`) holds five camera shots of different
  primitives from one character sheet, seed 2190, 124 frames, each with the same words as an H3 prompt and as a Flex
  prompt. The target `camera-h3` runs `comfyui/minimax-h3` with 20 steps, no turbo LoRA, `ref_image_size: max` and
  0.9 MP; `camera-pika` runs the Pika H3 Flex graph as it ships, at 0.98 MP.
- **Source:** `bench/targets.yaml`, `bench/cases/`, `config/models.yaml`; pinned by `tests/bench-camera-shots.test.ts`
- **Retrieved:** 2026-12-18
- **Tier:** 1
- **Confidence:** high (against a stand-in ComfyUI server, not a render)
- **Domain-model impact:** none

### F2 – Lifting the switch takes more than removing it
- **Statement:** `generate` gives a camera-shot item 20 steps, `turbo: false` and `ref_image_size: max`, which are
  plain H3 settings. The agents write a camera shot's prompt as `h3`, and `generate` refuses `h3` on a Pika model,
  which takes `flex`. A follow-up story has to change both for a shot that passes.
- **Source:** `resolveItem` in `packages/cli/src/generate.ts`; `workspace/.claude/skills/ai-clips/h3.md`
- **Retrieved:** 2026-12-18
- **Tier:** 1
- **Confidence:** high (source)
- **Domain-model impact:** none

## How to run

Run from a checkout of this repository: `update` never overwrites a workspace's `bench/targets.yaml`, so an existing
workspace lacks the two targets.

1. Generate a character sheet (several views, plain studio background) of: a woman with short grey hair, a green
   raincoat and a brown leather satchel. Save it as `<dir>/camera-shots/character-sheet.png`.
2. `npm run cli -- bench import --from <dir>`
3. `npm run cli -- bench run --targets camera-h3,camera-pika --set camera-shots`
4. Watch `bench/runs/<id>/index.html` and fill in the table below.

## Result

A shot passes on Pika when its clip reads as the intended shot (the `camera-move` rubric line of its case). The first
result after each model change is marked `cold` in the report and includes loading the model. Neither target ramps the
crash zoom (`generate` does that after the render on any model), so judge `crash-zoom-in` as a zoom, not by how fast it
snaps.

| Shot | Plain H3 reads as the shot | Plain H3 time | Pika reads as the shot | Pika time | Notes |
|---|---|---|---|---|---|
| `crash-zoom-in` | [OPEN] | [OPEN] | [OPEN] | [OPEN] | |
| `whip-pan` | [OPEN] | [OPEN] | [OPEN] | [OPEN] | |
| `orbit-360` | [OPEN] | [OPEN] | [OPEN] | [OPEN] | |
| `dutch-angle` | [OPEN] | [OPEN] | [OPEN] | [OPEN] | |
| `aerial-pullback` | [OPEN] | [OPEN] | [OPEN] | [OPEN] | |

## Verdict

[OPEN] For each shot Pika passes, a follow-up story lifts the switch. For the others the switch stays, and this section
says why.

## Conflicts, caveats and gaps
- No render has run: everything about how either model moves the camera is open.
- One seed per shot, so a single failed render does not show that a model cannot do the shot.
- The two targets render at their own catalog sizes (0.9 MP and 0.98 MP).

## Open questions for the grilling
- none
