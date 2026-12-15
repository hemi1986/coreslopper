# Model bench

Fixed scenes from your past videos, rendered on several models or servers and compared side by side. Use it before switching a workflow (Qwen Image vs. Turbo, an int8 LTX checkpoint), a GPU server, or a paid provider. Rationale: [ADR 0020](../docs/adr/0020-model-bench.md). In Claude Code, the `model-bench` skill runs the whole comparison.

| Path | Tracked | Purpose |
|---|---|---|
| `bench.yaml` | yes | Bench budget, batch cap, default output size, set descriptions |
| `targets.yaml` | yes | Bench targets: provider, workflow or model per operation, params, server |
| `cases/<id>.yaml` | yes | Bench cases: prompt, seed, inputs, known good result, rubric. Two examples ship; the rest are yours |
| `fixtures/` | no | Case media copied by `bench import` |
| `runs/<id>/` | no | `run.json`, outputs, frame strips, `scores/`, `ratings.json`, `index.html` |
| `state.json`, `manifest.jsonl`, `timings.jsonl` | no | Bench spend, every generation call, generation times |

## Commands

```bash
npm run cli -- bench list                                    # cases, fixture status, targets
npm run cli -- bench import --from ../my-workspace           # copy fixtures from the projects there
npm run cli -- bench run --targets local,local-ltx-int8 --set smoke --dry-run
npm run cli -- bench run --targets local,local-ltx-int8 --set core --seeds 2
npm run cli -- bench report                                  # rebuild the latest run's index.html
```

`bench run` options: `--cases <ids>`, `--seeds <n>` (case seed, +101, +202, ...), `--repeat` (render the first seed twice uncached and compare bytes), `--fresh` (ignore the cache and measure time again), `--transcribe` (speech word error rate via faster-whisper), `--id <name>` (extend or resume a run).

`bench.yaml`, `targets.yaml` and `cases/` belong to the workspace: `update` adds new upstream files there but never overwrites or removes one.

## Adding a case

A case is a critical shot of one of your projects: a dance, several people, hands, lip-sync, text, an identity. Copy the shot's prompt and seed into `cases/<id>.yaml`, name the source project, and list the files it needs as fixtures, relative to `projects/`:

```yaml
id: singer-turn
title: Singer turns to the window
sets: [core]
focus: Identity from one reference while the head turns.
source: { project: my-video, shot: shot-007 }
operation: imageToVideo
role: video.image_to_video
seed: 4242
prompt: ...
fixtures:
  start: { from: my-video/assets/image/keyframe/<hash>-0.png }
  golden: { from: my-video/assets/video/clip/<hash>-0.mp4 }
inputs: { references: [start] }
golden: golden
rubric:
  - { id: identity, check: The singer keeps the face of the start frame through the turn., weight: 3 }
```

`bench import` copies the fixtures into `fixtures/<id>/`. The two `example-*` cases need no fixtures, so they run in a fresh workspace.

## Adding a target

Export the new ComfyUI workflow with **Export (API)** into `comfyui/workflows/`, tag it as described in [`comfyui/README.md`](../comfyui/README.md), and add a target that names it per operation. See the commented examples at the end of `targets.yaml`. A remote server is a target with `comfyui_url`; its results never share the cache with local ones.

A tela target (`provider: tela`) runs on the Tela server of this computer, which the bench starts and whose model files it checks; `tela_url` points a target at another server, which the bench never starts, stops or hands over from, and whose URL is part of the cache key. Between targets of the two local providers the bench frees the other one's GPU memory before the result's clock starts. A result's GPU memory comes from the health answer (every 1.5 s). The first result after a model change is marked `cold` in the report and stays out of the target's mean time, because loading a checkpoint takes minutes. `tela-h3-fl2va` and `tela-h3-fl2va-int4` run the same 25-step settings on the INT8 and on the INT4 checkpoints (`tela install minimax-h3-int4` first); on a 16 GB card both took about 620 s per clip (`docs/providers.md`). Stop ComfyUI and everything else on the GPU before a tela run: Tela plans its memory from what is free, and a second user of the card changes the time. A run in which every result failed exits 1.

A case may carry the same scene as an `h3` prompt next to its `prompt`; a target operation with `prompt: h3` sends that one (plain MiniMax H3 models on tela and vast), every other target keeps the case's `prompt`. The `h3-prompt` set compares the old `SHOT 1:` prompt with the H3 prompt on the vast targets `vast-h3-shot-prompt` and `vast-h3-h3-prompt`.

A target can run an operation's cases as reference-to-video with `as: referenceToVideo` (see the `pika` target): the case's references become identity anchors (`<Picture 1>` first) and its `flex` prompt replaces `prompt`, so the same scene can be compared with an image-to-video model. Cases without `flex` are skipped on such a target.

## MiniMax H3 on vast

The `vast-h3*` targets run vast's MiniMax H3 workflows on the rented GPU at 0.9 MP and in Full HD (2.07 MP), each with and without the Lightning LoRA (`cs:lightning`), and lip-sync at 0.4 and 2.07 MP. A target's `model` may name a catalog model by its id (`vast-h3-fhd-lightning` runs `minimax-h3-fhd`): its params and `maxDuration` come along, and a vast case longer than that limit (10 s at 0.9 MP, 15 s for the Full HD clips) is refused before the GPU runs. Their clips cost $0; the run prints `vast rent: about … at most $…/h -> about $…` instead, estimated from ST-070's clips (about 54 s of compute per clip second at 0.9 MP and 20 steps, scaled by megapixels and steps, plus 13 minutes of boot) at `VAST_MAX_PRICE_PER_HOUR`. Run the dry run first, then `gpu up`, the run, and `gpu down`; without a ready rental the run stops before the first clip. The `model-bench` skill's `vast.md` lists the cases to make.

## The comparison page

`runs/<id>/index.html` shows, per case, the known good result and the inputs next to every target's result, with time, cost, size, VRAM peak, the frame strip, and the art director's rubric score. Grade each result 1-5 and add notes; the page keeps them in your browser. **Export ratings.json** and save it into the run folder so `bench report` and the agents can read your grades.
