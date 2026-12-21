# Model bench

Fixed scenes from your past videos, rendered on several models or servers and compared side by side. Use it before switching a workflow (Qwen Image vs. Turbo, an int8 LTX checkpoint), a GPU server, or a paid provider. Rationale: [ADR 0020](../docs/adr/0020-model-bench.md). In Claude Code, the `model-bench` skill runs the whole comparison.

| Path | Tracked | Purpose |
|---|---|---|
| `bench.yaml` | yes | Bench budget, batch cap, default output size, set descriptions |
| `targets.yaml` | yes | Bench targets: provider, workflow or model per operation, params, server |
| `cases/<id>.yaml` | yes | Bench cases: prompt, seed, inputs, known good result, rubric. The `stress`, `camera-shots` and `h3-prompt` sets and two examples ship; the rest are yours |
| `fixtures/` | no | Case media copied by `bench import` |
| `runs/<id>/` | no | `run.json`, outputs, frame strips, `scores/`, `ratings.json`, `index.html` |
| `state.json`, `manifest.jsonl`, `timings.jsonl` | no | Bench spend, every generation call, generation times |

## Commands

```bash
npm run cli -- bench list                                    # cases, fixture status, targets
npm run cli -- bench import --from ../my-workspace           # copy fixtures from the projects there, generate the generated ones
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

A fixture can also be **generated**, so a case needs no source project: `generate` names the operation (`generateImage`, `editImage`, `generateAudio`), its role, prompt and seed, and for an edit the case's other fixtures it edits. `bench import` generates the missing ones on the local defaults of `config/models.yaml` (`--provider` for another provider), an edited one after the fixtures it edits, against the bench budget; `--dry-run` lists them, `--set <set>` limits the import to one set:

```yaml
fixtures:
  start:
    generate: { operation: generateImage, role: image.text_to_image, seed: 7114, width: 1920, height: 1080, prompt: 'A street corner café by day …' }
  end:
    generate: { operation: editImage, role: image.edit, seed: 7114, references: [start], prompt: 'The same café at night …' }
  voice:
    generate: { operation: generateAudio, role: audio.voice_design, seed: 7111, prompt: '(soft, warm female voice)I kept the lights on …' }
```

## Adding a target

Export the new ComfyUI workflow with **Export (API)** into `comfyui/workflows/`, tag it as described in [`comfyui/README.md`](../comfyui/README.md), and add a target that names it per operation. See the commented examples at the end of `targets.yaml`. A remote server is a target with `comfyui_url`; its results never share the cache with local ones.

On a local or rented target the first result after a model change is marked `cold` in the report and stays out of the target's mean time, because loading a model takes minutes. A run in which every result failed exits 1.

A case may carry the same scene in the prompt forms of the MiniMax H3 Max graph next to its `prompt`: `h3` (the H3 Prompt), `fl2va` (image-to-video and first/last frame on a Pika speed) and `flex` (reference-to-video and lip-sync). A Max target sends the form of the speed it resolves to, as `ai-clips` writes it: Flex or FL2VA on a Pika speed, `h3` on any other, and `h3` for text-to-video on every speed; a case without that form sends its `prompt`. A target operation with `prompt: h3` always sends the `h3` prompt, `prompt: case` always the case's own `prompt`. The `h3-prompt` set compares the old `SHOT 1:` prompt with the H3 prompt on the vast targets `vast-max-shot-prompt` and `vast-max-h3-prompt`. `bench run --dry-run` names the form of every clip.

A target can run an operation's cases as reference-to-video with `as: referenceToVideo` (see the `pika` target): the case's references become identity anchors (`<Picture 1>` first) and its `flex` prompt replaces `prompt`, so the same scene can be compared with an image-to-video model. Cases without `flex` are skipped on such a target.

## The stress set

Fifteen hard scenes for MiniMax H3 Max, locally and on vast: camera moves (orbit, FPV, crash zoom, dolly zoom, whip pans), fast motion (breakdance, chase), many people (crowd, a five-piece band, a dinner of eight), lip-sync (close-up, rap speed, a small face in a wide band shot), hands on a piano, and a first/last frame from day to night. Every fixture is generated, so the set runs in a fresh workspace:

```bash
npm run cli -- bench import --set stress            # keyframes, a character sheet, voices on the local defaults
npm run cli -- bench run --targets local-max-pika,local-max-fast,local-max-plain --set stress --dry-run
```

The targets `local-max-pika`, `local-max-fast` and `local-max-plain` run the local presets. On vast the targets form a matrix of speed, size and weights: Full HD (2.0 MP) at full size on int8 for each speed (`vast-max-pika-fhd`, `vast-max-pika-turbo-fhd`, `vast-max-pih3-fhd`, `vast-max-plain-fhd`), the `fast` preset's half size with Steppe 2x (`vast-max-pih3-upscale`), and the larger weights (`vast-max-pika-fhd-pruned-bf16`, `vast-max-pika-fhd-bf16`, `vast-max-turbo-fhd-bf16`, `vast-max-plain-fhd-bf16`). The skill `model-bench` (`vast.md`) runs the comparison and writes the verdict.

## MiniMax H3 on vast

The `vast-max*` targets run the MiniMax H3 Max graph on the rented GPU, as locally (ADR 0077): `vast-max` on its default preset, `vast-max-quality` at the quality preset's settings, and the `stress` targets above. A target with `weights: pruned-bf16` or `bf16` needs a rental with those weights: `gpu up --weights pruned-bf16,bf16` (and the disk for them, `VAST_DISK_GB`). A vast case longer than the catalog's `maxDuration` is refused before the GPU runs. Their clips cost $0; the run prints `vast rent: about … at most $…/h -> about $…` instead, estimated from ST-070's clips (about 54 s of compute per clip second at 0.9 MP and 20 steps, scaled by megapixels and the speed's steps, a quarter of the megapixels with a 2x upscale, plus 16 minutes of boot) at `VAST_MAX_PRICE_PER_HOUR`. Run the dry run first, then `gpu up`, the run, and `gpu down`; without a ready rental the run stops before the first clip.

## Camera shots on the Pika Flex preset

The `camera-shots` set asks whether a **Camera Shot**'s prompt moves the camera on the Pika Flex LoRA (ADR 0072): five shots from one character sheet, on the target `camera-pika` (the Max graph, `minimax-h3-max`, on its `pika` preset). A camera-shot item never changes its model: on the Max graph it runs on the pick's preset and settings (ADR 0077), so the set shows which shots need another preset on their shot.

The sheet is not shipped. Generate a character sheet of the woman the cases describe (short grey hair, green raincoat, brown leather satchel), save it as `<dir>/camera-shots/character-sheet.png`, and copy it into the cases:

```bash
npm run cli -- bench import --from <dir>
npm run cli -- bench run --targets camera-pika --set camera-shots
```

The target runs on the local ComfyUI server. A crash zoom shows as rendered: the ramp `generate` runs afterwards is not applied. Watch the clips on the comparison page.

## The comparison page

`runs/<id>/index.html` shows, per case, the known good result and the inputs next to every target's result, with time, cost, size, VRAM peak, the frame strip, and the art director's rubric score. Grade each result 1-5 and add notes; the page keeps them in your browser. **Export ratings.json** and save it into the run folder so `bench report` and the agents can read your grades.
