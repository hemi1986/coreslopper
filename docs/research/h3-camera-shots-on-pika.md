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

Answered. Bench run `camera-shots-2026-12-18` on the local GPU (ComfyUI): Pika H3 Flex reads as the
intended shot for all five shots, plain MiniMax H3 for four of five, and Pika takes about a third of the time. Follow-up
ST-242 lifts the switch for the five benched shots. Judged by the agent from frame sheets of every clip, delegated by
the user and not reviewed by them; the report `bench/runs/camera-shots-2026-12-18/index.html` in a checkout holds the
clips for a second look.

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
| `crash-zoom-in` | yes | 1915 s | yes | 593 s | H3 pushes in over the whole clip, faster towards the end. Pika holds the wide view for 4 s, then zooms to the close-up within about 15 frames (frames 96–111), the harbour enlarging and blurring behind her, and holds. |
| `whip-pan` | yes | 1496 s | yes | 598 s | Both tear sideways off her through horizontal blur and land on the fisherman. H3 turns at about frame 48, Pika at about frame 72. |
| `orbit-360` | yes | 1717 s | yes | 591 s | Both circle her completely: face, profile, back with the harbour, profile, face. |
| `dutch-angle` | no | 1870 s | yes | 599 s | H3 starts slightly canted (a few degrees) and only pushes in; it never rolls. Pika rolls the frame until crane and horizon are clearly canted, still drifting a little at the end. |
| `aerial-pullback` | yes | 2194 s (cold) | yes | 572 s (cold) | Both retreat and climb until she is a small figure on the quay with the harbour open around her. |

Plain H3 ran 20 steps without turbo at 0.9 MP (1280×736), Pika its shipped graph at 0.98 MP (1344×768); both 124
frames, seed 2190. Times include the model load of the first clip of each target (`cold`).

## Verdict

Pika passes all five benched shots. ST-242 lets a camera-shot item for these five shots run on Pika as its graph
ships, so the switch to plain H3 stays only for the shots no bench has covered on Pika. Plain H3's miss on
`dutch-angle` is one seed and changes nothing for H3: it stays the model of the shot library. Pika's lead in time
(about 600 s against 1500–2200 s per 5-s clip) makes it the cheaper choice for these shots.

## Conflicts, caveats and gaps
- The rating is the agent's, from frame sheets, not the user's.
- One seed per shot, so a single failed render does not show that a model cannot do the shot.
- The two targets render at their own catalog sizes (0.9 MP and 0.98 MP).

## Open questions for the grilling
- none
