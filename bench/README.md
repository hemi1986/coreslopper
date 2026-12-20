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

On a local or rented target the first result after a model change is marked `cold` in the report and stays out of the target's mean time, because loading a model takes minutes. A run in which every result failed exits 1.

A case may carry the same scene as an `h3` prompt next to its `prompt`; a target operation with `prompt: h3` sends that one (plain MiniMax H3 models on vast), every other target keeps the case's `prompt`. The `h3-prompt` set compares the old `SHOT 1:` prompt with the H3 prompt on the vast targets `vast-h3-shot-prompt` and `vast-h3-h3-prompt`.

A target can run an operation's cases as reference-to-video with `as: referenceToVideo` (see the `pika` target): the case's references become identity anchors (`<Picture 1>` first) and its `flex` prompt replaces `prompt`, so the same scene can be compared with an image-to-video model. Cases without `flex` are skipped on such a target.

## MiniMax H3 on vast

The `vast-h3*` targets run vast's MiniMax H3 workflows on the rented GPU at 0.9 MP and in Full HD (2.07 MP), each with and without the Lightning LoRA (`cs:lightning`), and lip-sync at 0.4 and 2.07 MP. A target's `model` may name a catalog model by its id (`vast-h3-fhd-lightning` runs `minimax-h3-fhd`): its params and `maxDuration` come along, and a vast case longer than that limit (10 s at 0.9 MP, 15 s for the Full HD clips) is refused before the GPU runs. Their clips cost $0; the run prints `vast rent: about … at most $…/h -> about $…` instead, estimated from ST-070's clips (about 54 s of compute per clip second at 0.9 MP and 20 steps, scaled by megapixels and steps, plus 13 minutes of boot) at `VAST_MAX_PRICE_PER_HOUR`. Run the dry run first, then `gpu up`, the run, and `gpu down`; without a ready rental the run stops before the first clip. The `model-bench` skill's `vast.md` lists the cases to make.

## Camera shots on the Pika Flex preset

The `camera-shots` set asks whether a **Camera Shot**'s prompt moves the camera on the Pika Flex LoRA as it does on plain MiniMax H3 (ADR 0072): five shots from one character sheet, on the targets `camera-h3` (the camera-shot settings) and `camera-pika` (the Max graph, `minimax-h3-max`, on its `pika` preset), with the same words and seed. A camera-shot item never changes its model: on the Max graph it runs on the pick's preset and settings (ADR 0077), so the set shows which shots need another preset on their shot.

The sheet is not shipped. Generate a character sheet of the woman the cases describe (short grey hair, green raincoat, brown leather satchel), save it as `<dir>/camera-shots/character-sheet.png`, and copy it into the cases:

```bash
npm run cli -- bench import --from <dir>
npm run cli -- bench run --targets camera-h3,camera-pika --set camera-shots
```

Both targets run on the local ComfyUI server. A crash zoom shows as rendered: the ramp `generate` runs afterwards is not applied. Watch the clips on the comparison page.

## The comparison page

`runs/<id>/index.html` shows, per case, the known good result and the inputs next to every target's result, with time, cost, size, VRAM peak, the frame strip, and the art director's rubric score. Grade each result 1-5 and add notes; the page keeps them in your browser. **Export ratings.json** and save it into the run folder so `bench report` and the agents can read your grades.
