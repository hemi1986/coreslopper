---
id: ST-219
title: Bench whether camera shots work on Pika H3 Flex
type: spike
ui: false
priority: could
size: null
risk: null
depends_on: [ST-215, ST-218]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
status: in-progress
---

## Question
Does a camera shot's prompt move the camera on Pika H3 Flex reference-to-video (distilled LoRA, LCM sampler) as it
does on plain MiniMax H3 without turbo? Until it is shown, a camera-shot item on Pika switches to plain H3 (ADR 0072
decision 4, ST-215).

## Timebox
One bench run on the user's GPU, about two hours of render time.

## Acceptance Criteria
- [x] A bench case set `camera-shots` with five camera shots of different primitives – `crash-zoom-in`, `whip-pan`,
      `orbit-360`, `dutch-angle`, `aerial-pullback` – each as an `h3` reference prompt from one character sheet.
- [x] Two targets: `comfyui/minimax-h3` with the camera-shot settings and Pika H3 Flex ref2va with the same prompt
      (as a Flex prompt), same seed.
- [x] The user watches both and records per shot whether it reads as the intended shot; the result, times and the
      verdict go into `docs/research/h3-camera-shots-on-pika.md`.
- [x] If Pika passes for a shot, a follow-up story lifts the switch for it; if not, the switch stays and the research
      file says why.

## Out of Scope
- Changing the Pika LoRA or its sampler

## Open Questions
- none

## Notes
- The rating was delegated: the agent judged every clip from frame sheets (`docs/research/h3-camera-shots-on-pika.md`); not reviewed by the user. Pika passed all five shots, follow-up ST-242.
