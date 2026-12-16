---
id: ST-205
title: Bench targets for the tela provider and a bench case for the H3 prompt on the rented GPU
type: task
context: BC-Bench
ui: false
priority: could
size: null
risk: null
depends_on: [ST-185, ST-186, ST-188, ST-189, ST-190]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: done
---

## Task
Let the bench compare Tela with ComfyUI on the user's GPU, so that defaults are chosen by measurement (user,
2026-12-14, Q3: defaults later by bench; CMD-RunBench rule on `tela`), and check the new H3 prompt form on the
rented GPU (Q8: a bench case on vast as a non-blocking safeguard).

## Acceptance Criteria
- [x] `bench/targets.yaml` gets tela targets for the operations the bench has cases for: `tela-h3-ref2va`
      (reference-to-video), `tela-h3-fl2va` (image-to-video, first and last frame), `tela-h3-anyflow`,
      `tela-h3-lipsync`, `tela-ideogram-4.6` and `tela-h3-image` (stills). A target may name `tela_url` for another
      server, as a ComfyUI target names `comfyui_url`; its URL is part of the cache key.
- [x] A bench run with a tela target samples GPU memory from the Tela server's health answer every 1.5 s (free and
      total memory) and keeps it only for a fresh result, as it does with ComfyUI's system stats.
- [x] Between targets of different local providers the bench does the GPU handover of ST-184; a result's time never
      includes the other provider's unload. The first result after a model change is marked `cold` in the report,
      because loading a checkpoint takes minutes (spike: seven and a half minutes for the first still after a clip
      model) and is not the model's speed.
- [x] `bench/cases/` gets the H3-prompt variants of the existing clip cases: the same scene as an `h3` prompt
      (ST-186) next to the case's Flex or plain prompt, so a target on a plain H3 model takes the `h3` variant and a
      Pika target keeps its own.
- [x] One case set `h3-prompt` for the vast H3 target: the same three scenes with the old `SHOT 1:` prompt and with
      the `h3` prompt. It is run once on the rented GPU when one is rented anyway; its result is recorded in
      `docs/research/vast-minimax-h3/README.md`. It does not block this feature.
- [x] `workspace/.claude/skills/model-bench/SKILL.md` names the tela targets and the cold mark (load
      `writing-for-agents` first).
- [x] The weight-set recommendation for 16 GB – INT8 checkpoints with the INT4 text encoder (HS-291) – is checked
      by one bench run on a 16 GB card against the INT4 checkpoints (model set `minimax-h3-int4`), and the result
      with its times goes into `docs/providers.md`.
- [x] Tests with the mock provider and a fake Tela server: a tela target plans and runs; the memory samples come
      from the health answer; a handover happens between a comfyui and a tela target.

## Delivery note
- Built: the targets (`tela-ideogram-46` – a target name takes no dot), `tela_url`, the memory samples, the handover before the clock, the `cold` mark, the `h3` prompt in a case, and the `h3-prompt` set with its two vast targets. The repository ships no clip cases besides the two examples, so there are no variants to add; a workspace adds `h3:` to its own cases.
- Open, because they need hardware: the `h3-prompt` run on a rented GPU (result into `docs/research/vast-minimax-h3/README.md`), and the INT4 run on a 16 GB card – no catalog model requires `minimax-h3-int4` yet, so a model entry comes first.
- Measured 2026-12-15 on a 16 GB card: INT8 and INT4 checkpoints took the same time (about 620 s per 25-step clip) and the same GPU memory (`docs/providers.md`). Open: the `h3-prompt` run on the rented GPU (`vast-h3-shot-prompt` against `vast-h3-h3-prompt`); the story is `done` after it.
- Closed 2026-12-16 (user): the tela provider is removed by ST-207, and with it the tela targets, `tela_url`, the
  memory samples from Tela's health answer and the handover between targets. The `h3-prompt` case set and its two
  `vast` targets stay; their run on a rented GPU is no longer part of this story – it is done when a GPU is rented
  anyway, and its result goes into `docs/research/vast-minimax-h3/README.md`.
