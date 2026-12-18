---
topic: h3-camera-shots-on-pika
question: "Does a camera shot's prompt move the camera on Pika H3 Flex reference-to-video (distilled LoRA, LCM sampler) as it does on plain MiniMax H3 without the turbo LoRA?"
created: 2026-12-18
stack: ["comfyui (local)", "minimax-h3 (h3-ref2va)", "minimax-h3-pika (pika-h3-ref2va)"]
---

# Research: h3-camera-shots-on-pika

## Status

[OPEN] The bench has not run yet, so there is no result and no verdict. A camera-shot item on a Pika model keeps
switching to plain MiniMax H3 (ADR 0072 decision 4, ST-215).

## What is compared

The bench set `camera-shots` (`bench/cases/camera-*.yaml`, ST-219): five camera shots of different primitives from one
character sheet, seed 2190, 124 frames. Both targets get the same words, as an H3 prompt and as a Flex prompt.

| Target | Model | Settings |
|---|---|---|
| `camera-h3` | `comfyui/minimax-h3` | 20 steps, no turbo LoRA, `ref_image_size: max`, 0.9 MP |
| `camera-pika` | `comfyui/minimax-h3-pika` | the Flex graph as it ships, 0.98 MP |

Neither target ramps the crash zoom: `generate` does that after the render on any model. Judge `crash-zoom-in` as a
zoom, not by how fast it snaps.

## How to run

Run from a checkout of this repository: `update` never overwrites a workspace's `bench/targets.yaml`, so an existing
workspace lacks the two targets.

1. Generate a character sheet (several views, plain studio background) of: a woman with short grey hair, a green
   raincoat and a brown leather satchel. Save it as `<dir>/camera-shots/character-sheet.png`.
2. `npm run cli -- bench import --from <dir>`
3. `npm run cli -- bench run --targets camera-h3,camera-pika --set camera-shots`
4. Watch `bench/runs/<id>/index.html` and fill in the tables below.

## Result

A shot passes on Pika when its clip reads as the intended shot (the `camera-move` rubric line of its case). The first
result after each model change is marked `cold` in the report and includes loading the model.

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

## What lifting the switch takes

- A camera-shot item gets 20 steps, `turbo: false` and `ref_image_size: max` in `generate`. These are plain H3 settings;
  a Pika graph keeps its own sampler and sigmas.
- The agents write a camera shot's prompt as `h3`, and `generate` refuses `h3` on a Pika model, which takes `flex`.
