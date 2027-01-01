# Providers and AI generation

coreslopper generates images and clips through a small adapter interface. fal.ai, Higgsfield, and Topview are the cloud adapters, ComfyUI renders clips locally, and a deterministic mock adapter powers tests and runs without an account. Songs are never generated; the user imports a finished song.

## Choose providers and models per project

A project picks a **provider and a model per group**, and may pick another model for a single operation ([ADR 0062](adr/0062-operation-model-catalog.md)). The board wizards for a music video, a series, and a meme write both; `new` and `new-series` write only the providers, and every operation then runs on its provider's default:

```yaml
providers: { image: fal, video: higgsfield, lipsync: comfyui, audio: comfyui }
model_choice:
  image: { provider: fal, model: flux-2-dev }
  video: { provider: higgsfield, model: happy-wan }
  lipsync: { provider: comfyui, model: minimax-h3-max, preset: quality }
  first_last_frame: { provider: topview, model: wan-3.0 }   # one operation on another model
```

| Group | Operations | Providers |
|---|---|---|
| `image` | `text_to_image`, `image_edit`, `character_sheet`, `background_removal` | `fal`, `higgsfield`, `topview`, `comfyui`, `mock` |
| `video` | `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video`, `video_upscale` | `fal`, `higgsfield`, `topview`, `comfyui`, `vast`, `mock` |
| `lipsync` | `lipsync` | `fal`, `higgsfield`, `topview`, `comfyui`, `vast`, `mock`; defaults to `video`, or to `fal` when `video` is `topview` ([ADR 0053](adr/0053-local-lipsync-by-default.md)) |
| `audio` | `voice`, `voice_design`, `sfx`, `music` | `comfyui`, `mock` |

**Basic and hard picks.** `video` and `lipsync` are the basic picks. `video_hard` and `lipsync_hard` are optional hard picks: the clips and lip-sync clips of the shots the storyboard marks `hard: true` run on them, every other shot on the basic pick, e.g. `video: { provider: comfyui, model: minimax-h3-max }` (the default preset `pika`: ~1 MP, ~3.5 min per 5 s clip) and `video_hard: { provider: comfyui, model: minimax-h3-max, preset: quality }` (2.0 MP at full size). Without a hard pick a hard shot runs on the basic one, and a shot's own `model_choice` still wins. The wizard shows them as "Basic video" / "Hard video" and "Basic lip-sync" / "Hard lip-sync" with the catalog's `hint` (time and size); `models <project> --shot <id>` names which pick the shot runs on and why.

A group's pick and its `providers.<group>` field name the same provider; `validate-file` refuses a mismatch and a model the catalog does not list. An episode copies its series' `model_choice`. A shot may override a group or an operation in `storyboard.yaml` with its own `model_choice` (same shape), when the user asks for another model in a shot round.

**Every operation resolves by one rule**: the shot's pick for the operation, then for its group; the project's pick for the operation, then for its group, when that model does the operation; the operation's `default: true` model at the group's provider; the local default on ComfyUI when that provider has no model for it. So FLUX.2 [dev] runs text to image and fal's default edit model the edits; a fal project's first/last-frame and reference-to-video clips run locally on MiniMax H3 Max. Lip-sync without a lip-sync pick runs on the video pick when that model lip-syncs at the lip-sync provider (a Max pick: the same preset and settings as the clips); a lip-sync pick wins. `npm run cli -- models projects/<slug> [--shot <id>]` prints the result for every operation, and the wizard shows it under "Per operation".

A batch item names its generation operation and a role (`image.keyframe`, `video.image_to_video.fast`, …); the role is only a name for what the item is for, and every tier of `video.image_to_video.*` is image to video. `--provider` (and `--lipsync-provider` for lip-sync) runs a batch at another provider: a pick at that provider, else its default. Item `params` merge over the model's. `params.workflow`, `params.video_model`, and `models.<role>` in `project.yaml` are gone: a project that still has `models.<role>` gets a warning from `validate-file`, and generation ignores it. `queue add` and `patch` take no `--workflow`. The prompt form comes with the model and its speed: the Max graph takes the Flex, FL2VA and H3 forms, and while its speed is a Pika LoRA a ComfyUI clip from `queue add --kind clip` gets the FL2VA prompt by itself (a clip with guide frames or one that continues a clip keeps its plain prompt). `generate --dry-run`, `estimate`, and the budget check price the same way. A series canon batch runs on the series' choice.

Without any key, use the mock provider everywhere:

```yaml
providers:
  image: mock
  video: mock
  lipsync: mock
```

## Local clips with ComfyUI

Pick `comfyui` for a group to render on your own GPU. Each ComfyUI model of the catalog names workflows in `comfyui/workflows/`, which ship with the workspace; `doctor` reports a workflow the catalog names that is missing, and one no catalog model runs. A local generation costs $0 against the budget. Setup, title tags, params, server variables, and how to add a workflow are in [comfyui/README.md](../comfyui/README.md).

Per batch item, `params` choose how a local clip is made: `quality` (`draft` or `final`), and after a final clip the **Restore Pass** (`seedvr2`: `restore`, `upscale`, or `off`; `color_correction`: `lab` or `wavelet`), which runs on the project's `video_upscale` model. Cloud providers ignore these keys. The model itself (MiniMax H3 Max, LTX, its quality variant, Wan 2.2, plain MiniMax H3) is the video choice.

**Settings of a pick** ([ADR 0077](adr/0077-model-settings-belong-to-the-pick.md)). A model with settings takes a `preset` and single `settings` in its pick: `video: { provider: comfyui, model: minimax-h3-max, preset: pika, settings: { megapixels: 1.5 } }`. The catalog model lists them (`settings` with their options or range, `presets` with a hint); the params of a run are the preset's, then the pick's settings. No shot type changes them: a camera shot, a blockout, guide frames and a continued clip pick a mode of the graph, never another model or speed. `validate-file` refuses an unknown preset or setting, and `models <project> [--shot <id>]` prints the preset and the settings every operation runs with.

**MiniMax H3 Max locally** (`minimax-h3-max`, "MiniMax H3 Max") is the local default for every clip: text-, image- and reference-to-video, first/last frame, lip-sync and Ripple. Its default preset `pika` is what the standalone MiniMax H3 + Pika Flex graphs rendered (they are gone, ADR 0077: the same LoRA, sampler and size, 206 s against 188 s for a 5 s clip on a 16 GB card); the ids `minimax-h3-pika`, `minimax-h3-pika-lipsync` and `minimax-h3-pika-lipsync-full` read as the presets `pika`, `pika` and `quality`. Multiframe and Extend run only on this model. It runs the_frizzy1's *MiniMax H3 Ultimate Max* graph (`comfyui/workflows/h3-max.json`, MIT), one graph for every H3 mode: the operation picks the mode, and the graph gets only the inputs that mode reads. The adapter also runs two modes by an input: **Multiframe** for an image-to-video clip with one to three **Guide Frames** (pictures it passes through at set seconds) and **Extend (continue a clip)** for a continued clip (**Frame Chaining**), which runs on from another clip's last 22 frames and their sound. `generate` runs Multiframe for a batch item with `guideFrames`: only on a Max model, with the keyframe as its one reference, every guide frame inside the clip on a frame of its own after the keyframe's frame 0, and an `h3` prompt, when it gives one, in the ref form with `<Picture 1>` (the keyframe) to `<Picture n+1>` under `pictures`; such an item continues no clip. `generate` runs Extend for an image-to-video item that chains from a clip (`chainClip`, which the queue sets for `chainFrom`): the clip is generated at the shortest 17n+5 length that holds its own length after the 22 frames, and those frames and their sound are cut off before it is filed, so the filed clip starts on the frame after its predecessor's last (it can run a few frames longer than asked). The cache key includes the content of the clip it continues. An item that asks for a clip whose length plus the 22 frames exceeds the model's `maxDuration`, one whose clip to continue has no sound track (Extend needs one; Wan 2.2 makes none), a first/last-frame item (Extend reads no end frame) and every model but a Max one start from the last frame instead, the item's first reference; the first three are logged. `generate` runs **Ripple (edit a clip)** for a `rippleVideo` item (ST-244): `video` is the clip, its one reference the edited frame and `rippleAtSeconds` that frame's second; the catalog operation `video_ripple` lives only on `minimax-h3-max` (0.52 MP, Steppe 2x: 1920x1088 at 16:9), so a video model choice without it falls back there. The adapter adds ComfyUI-WepeNerd's Ripple Clip node over the whole clip with one marker at the edited frame and loads the edited frame on the Ripple anchor; the clip keeps its length and its own sound: the node edits 17n+5 frames and rounds a clip off that grid down (a real 120-frame clip came back with 107), so `generate` fills such a clip up to the grid with its last frame and silence and cuts the result back to the clip's frames. A clip without sound works and stays silent. A clip over 243 frames (10.1 s) and a second outside the clip are refused before any call, and the cache key includes the clip's content and the second. It takes the **H3 Prompt** (the base form, the ref form for reference-to-video), renders 24 fps and 17n+5 frames of at most 10 s with the clip's sound, in the master format's aspect or the first frame's. It is one catalog model; its settings are `speed` (pi-H3 4 steps, pi-H3 2 steps, MiniMax turbo, Pika Flex, Pika Flex Turbo, None), `megapixels` (0.25–3.5), `upscale` (Off, RelayVSR 2x, Steppe 2x), `better_sound` and `weights` (int8, pruned-bf16, bf16; see the vast section), and its presets `pika` (the default: the Pika Flex LoRA in 6 steps, H3 at the full size of 0.92 MP, 1312x736 at 16:9, Better sound off, about 3.5 min per 5 s clip), `quality` (the Pika Flex LoRA, H3 at the full 2.0 MP, Better sound on), `turbo` (the MiniMax turbo LoRA, 8 steps, Steppe 2x to 2.0 MP, Better sound on), `fast` (pi-H3 in 4 steps, Steppe 2x to 2.0 MP), `draft` (pi-H3 in 4 steps, RelayVSR 2x to 0.9 MP, Better sound off) and `plain` (no speed LoRA, 20 steps, 0.9 MP). Better sound redoes the clip's sound on plain H3 after the picture and costs about 70 s more per 5 s clip. The earlier ids `minimax-h3-max-fast`, `-draft` and `-quality` read as the model on that preset. `turbo`, `fast` and `draft` generate at half size and upscale 2x, which can break eyes and mouths in medium shots; `quality` holds them and takes far longer (a 9 s clip 57–70 min on a 16 GB card). Speed `MiniMax turbo` applies only partly on the graph's int8_convrot base (`comfyui/README.md`). **Lip-sync** runs in the R2V mode: the keyframe is `<Picture 1>` (up to 4 references, 9 with `max_references`), the cut vocal is anchored as the soundtrack from frame 0, and the sound pass stays off whatever the pick says, since it would replace the vocal. It takes a Flex prompt like the Pika lip-sync graph did, or an `h3` prompt in the ref form. For a lip-sync shot whose face comes out small, pick the preset `quality` (2.0 MP) as `model_choice.lipsync` or as the hard pick. `quality`, `seedvr2` and `color_correction` do not apply. It needs three node packs and the files listed in [comfyui/README.md](../comfyui/README.md).

**Camera shots and blockouts on MiniMax H3 Max.** A **camera-shot clip** on the reference route (a storyboard AI clip with `cameraShot` and `cameraRoute: reference`, ADR 0072) is a reference-to-video item from the shot's character state and prop references without a keyframe, or a text-to-video item without references, with the recipe's camera clause in its H3 Prompt (`ai-clips`, `h3.md`) and the library's length (124 frames or 192 frames, 5.17 s or 8 s). MiniMax H3 Max runs it in its own R2V or T2V mode on the pick's settings (ADR 0077): on a Pika speed the bench passed five shots (`crash-zoom-in`, `whip-pan`, `orbit-360`, `dutch-angle`, `aerial-pullback`), and a move the pick's speed does not make is a `hard` shot on the user's hard pick. Any other video model refuses the item. `generate` ramps a crash zoom to three frames after the render, and a shot shorter than its clip plays its best window from `clipIn`. A **blockout clip** (a storyboard AI clip with `blockout: true`, ADR 0073, feature `blockout-control`) is a reference-to-video item from the shot's character state and prop references without a keyframe, or a text-to-video item without references, carrying the rendered blockout's control video of its type (depth the depth video, pose the grey preview through SDPose), its strength (0–1.5, default 1) and the blockout's length (17n+5 frames at 24 fps). MiniMax H3 Max runs a pose and a depth blockout in the graph's own ControlNet mode on the pick's settings (ADR 0077): the pose video goes through the graph's SDPose nodes, the depth video straight into the Fun ControlNet Union 2.0 patch. Its H3 prompt describes the real scene and never names the control (`ai-clips`, `blockout.md`, `h3.md`); a prompt naming the control is refused before any call. Another video model refuses the item. A blockout whose render is missing or stale is refused by `queue add --kind clip` with `blockout <project> <shot>`. The plain MiniMax H3 graphs that ran both before are gone (ADR 0077); the ids `minimax-h3`, `minimax-h3-control-depth` and `minimax-h3-control-pose` read as the preset `plain`.

### Local images: which model for which shot

Model bench of 2026-12-12 on a 16 GB GPU: eight keyframe edits from a music video (a real person from a portrait, a fictional android face, a group at a counter, a character standing on a counter, a two-view sheet, a neon sign) and two text posters, two seeds each, scored by art-director agents against each case's rubric. The numbers are the mean weighted rubric score over the seven person cases; times are ComfyUI execution per image, median, including model swaps.

| Model (workflow) | Person cases | Pass / fail of 14 | Text (sign edit, two posters) | Time |
|---|---|---|---|---|
| `qwen-image-quality` (`qwen-edit-quality`) | 78 % | 7 / 4 | 56 % edit, 88 % posters | 42 s |
| `ideogram-4.6` (`ideogram-edit`, 12 steps, Snapback) | 62 % | 2 / 5 | 84 % edit, 96 % posters | 34 s |
| `ideogram-4.6-quality` (`ideogram-edit-quality`, 24 steps, no Snapback) | 64 % | 3 / 4 | 78 % edit, 98 % posters | 58 s |

- **Person shots** (a plate plus character refs, identity, a character sheet): `qwen-image-quality`. It was the only model that kept a real person's face and the android's face (98 % on both medium shots, 100 % on the sheet). Every Ideogram variant rendered lookalikes and either kept the plate untouched with the person pasted over it or dropped the plate and made the person too large.
- **Text** (signs, posters, lettering) and **environments**: `ideogram-4.6`. It spelled every word right; Qwen dropped a letter in the sign edit.
- **Groups** at a counter: Ideogram counted people right (95 %), Qwen doubled or dropped one (50 %).
- **Ideogram settings**: with Magic Prompt on, 24 steps and Snapback off render almost the same image as the default, so neither steps nor Snapback cause the pasted look; the model keeps the first reference as its canvas. Magic Prompt off made person shots worse (58 %). A fresh latent with every reference at 1 MP did not fix identity either (64 %) and was dropped.
- `minimax-h3-image` (MiniMax-H3-Image, ST-210) is not in this bench yet: it generates 4–20 MP stills (best at 16 MP) and edits with several references. Its licence excludes the EU, the UK, South Korea and the US (comfyui/README.md).
- The defaults stay: `ideogram-4.6` for `text_to_image` and `image_edit`, chosen for its license, Qwen for `character_sheet`. For person keyframes, pick `qwen-image-quality` as the project's image model if the Qwen Research License fits your use (comfyui/README.md).

## Tela was removed

The `tela` provider, its commands (`tela start`, `tela stop`, `tela install`, `tela status`, `tela free`) and the clip edit, clip extension and clip dub it alone offered were removed ([ADR 0071](adr/0071-tela-as-a-second-local-provider.md), rejected). A workspace that still names `tela` – in a `project.yaml`, a `series.yaml`, a model choice, `config/models.yaml`, a bench target or a `--…-provider` option – is refused with a message that names the file and the field; choose `comfyui` (your own GPU), `vast` (a rented GPU) or a cloud provider there. `TELA_*` settings left in `.env` do nothing; `doctor` names them for deletion. The Tela program and its model folder (`~/.tela/models`) are yours to delete; coreslopper no longer reads them.

## Clips on a rented GPU (vast)

`providers.video: vast` runs a project's clips on one rented vast.ai GPU with the same MiniMax H3 Max graph as the local default, `comfyui/workflows/h3-max.json` ([ADR 0059](adr/0059-rented-gpu-on-vast.md), [ADR 0077](adr/0077-minimax-h3-max-settings.md)). Your own ComfyUI stays the `comfyui` provider for stills, audio, the restore pass, and every local workflow; the two servers coexist. `providers.lipsync: vast` puts lip-sync on the rental as well; without it lip-sync stays where `providers.lipsync` says.

A new production chooses it as "vast – MiniMax H3 on vast.ai" for video in the board wizard, or with `new --video-provider vast` and `new-series --video-provider vast`; an episode copies it from its `series.yaml`. Each writes `providers.lipsync: comfyui` unless you pick another lip-sync provider (`--lipsync-provider`). An existing project switches by editing `providers.video` in `project.yaml`.

- **Rent first.** `gpu up` (or Rent GPU in the board) rents the GPU and waits until its ComfyUI answers, 6–16 minutes with the int8 files; with `--weights` each large file comes at about 25 MB/s, so pruned-bf16 takes about an hour and all three weights more than 90 minutes (`gpu up` waits a minute per 3 GB, at least 20 minutes, before it gives up: hosts differ); `gpu down` destroys it. The rental runs vast's ComfyUI image at the version the Max graph needs (`vastai/comfy:v0.49.0`, the template's own image at a newer tag); its on-start script hands the Max graph's three node packs (ComfyUI-piFlow, ComfyUI-Steppe, ComfyUI-WepeNerd) and its model files to the image's provisioner, which downloads them in parallel. A production never rents on its own. The watchdog round destroys a rental idle for `VAST_IDLE_MINUTES` or running for `VAST_MAX_HOURS`.
- **One model.** The catalog's vast model is `minimax-h3-max`, with the same presets (`pika`, `quality`, `turbo`, `fast`, `draft`, `plain`) and settings (`speed`, `megapixels`, `upscale`, `better_sound`, `weights`) as the local one, but its default preset is `quality` (Pika Flex at 2.0 MP, the benchmark below), not `pika`. Every MiniMax H3 mode runs on it: text-, image- and reference-to-video, first/last frame, lip-sync, guide frames (Multiframe), a continued clip (Extend), a Ripple, camera shots on either route and blockouts in the ControlNet mode. The prompt rules are the local ones (`ai-clips` skill, `h3.md`). Older vast picks (`minimax-h3`, `minimax-h3-lipsync`, `minimax-h3-fhd`, `minimax-h3-fhd-lipsync`) are read as this model with preset `plain` or `quality`.
- **Weights.** The setting `weights` picks the H3 files: `int8` (pruned int8_convrot models, nvfp4 text encoder, the default and the only one a 16 GB card runs), `pruned-bf16` (40 GB per model, int8 text encoder) or `bf16` (66 GB per model, bf16 text encoder); the video VAE and the ControlNet patch follow. A rental always downloads int8; `gpu up --weights pruned-bf16,bf16` (or `VAST_H3_WEIGHTS`) adds the larger ones. `gpu up` refuses to rent when `VAST_DISK_GB` is below what the weights need (about 130 GB for int8, 250 GB with pruned-bf16, 330 GB with bf16, 435 GB with all three).
- **Cost.** A vast clip costs $0 against the project budget. The rental is billed by the hour (price × running time) and recorded per rental in `gpu/rentals.json`. A catalog operation may name its rent per clip (`rent` in `config/models.yaml`: bench time × rent rate), which the board shows as a planning figure, never billed to a project; the Max model names none yet (the stress set measured about $0.13 per 5 s clip on Pika Flex at 2.0 MP; see below).
- **Which settings on vast.** The stress set (`bench --set stress`: crash zoom, dolly zoom, 360 orbit, whip pan, FPV flight, breakdance, a chase, day to night, a band, a dinner of nine, a mosh pit, piano hands, and three lip-syncs; one seed each, scored by art-director agents) ran on an RTX PRO 6000 at $1.34–1.36 an hour on 2026-12-21. Mean weighted rubric score and time per 5 s clip at 2.0 MP, model loads included:

  | Settings | Weights | Score | Pass / weak / fail | People | Camera | Motion | Lip-sync | s per clip |
  |---|---|---|---|---|---|---|---|---|
  | Pika Flex, 6 steps | int8 | 83 % | 8 / 6 / 1 | 83 | 83 | 78 | 86 | 339 |
  | Pika Flex, 6 steps | pruned-bf16 | 83 % | 8 / 6 / 1 | 83 | 83 | 78 | 86 | 288 |
  | None (plain), 20 steps | int8 | 81 % | 9 / 5 / 1 | 79 | 87 | 81 | 74 | 1410 |
  | Pika Flex Turbo, 4 steps | int8 | 77 % | 6 / 7 / 2 | 71 | 83 | 72 | 81 | 243 |
  | pi-H3, 4 steps | int8 | 76 % | 6 / 8 / 1 | 81 | 78 | 72 | 71 | 235 |
  | MiniMax turbo, 8 steps | int8 | 72 % | 7 / 6 / 2 | 50 | 95 | 67 | 69 | 331 |
  | MiniMax turbo, 8 steps | pruned-bf16 | 72 % | 8 / 4 / 3 | 44 | 92 | 72 | 77 | 371 |
  | pi-H3, 4 steps, half size + Steppe 2x (`fast`) | int8 | 50 % | 3 / 4 / 8 | 42 | 62 | 44 | 45 | 83 |

  - **int8 is the vast default.** pruned-bf16 renders nearly frame-identical clips on the same seed and scores the same; it only adds about 40 minutes of boot. Full bf16 is not worth renting: two rentals with it were not ready after 20 and 90 minutes.
  - **Pika Flex at 2.0 MP (`quality` without Better sound) is the best setting on vast**: the best people, hands and lip-sync, about 5.5 min per clip, about $0.13 of rent. plain scores about the same at four times the time; it is only better at fast body motion (the only real windmills of the breakdance).
  - **MiniMax turbo moves the camera best** (the only full 360 orbit, the best FPV bank) but loses people: extra arms and a cross-dissolve to another pianist, a ghosted crowd. On lip-sync it, like plain, ignores the start image in a wide band shot.
  - **`fast` breaks faces and hands** at 2.0 MP (smeared faces in 8 of 15 cases); use it only for drafts.
  - No setting kept the lips closed in a sung pause or handed a bowl along a table.
- **Access.** The rental's ComfyUI sits behind the instance portal's token check; every request carries the rental's own token over the HTTPS tunnel URL, never `COMFYUI_URL`. `gpu up` writes the tunnel URL and the token to `.env` (`VAST_COMFYUI_URL`, `VAST_COMFYUI_TOKEN`) once the rental is ready; `gpu down` and the watchdog's shutdown remove them. They are never in `gpu/rentals.json`, and you do not set them by hand.
- **No rental.** Without a ready rental a batch with vast items fails before anything is queued: "No vast GPU is ready. Rent one with gpu up or Rent GPU in the board." Stills, audio, and local workflows of the same project keep running on your own ComfyUI. A clip on vast gets no restore pass.
- **Rental gone.** When the rental vanishes during a generation (the idle shutdown, `gpu down`, or a failure at vast.ai), the generation stops with the same message. In a queue run the item goes back to pending without spending an attempt, and the run stops; rent again and start the run again. `COMFYUI_RESTART_COMMAND` restarts only your own ComfyUI, never for a vast item.
- **Busy.** While a vast batch runs – in a queue, or from `generate`, `patch`, or `voice-track` – the watchdog does not shut the rental down as idle (a marker under `.cache/vast-running/`).

| Variable | Default | Meaning |
|---|---|---|
| `VAST_API_KEY` | none | vast.ai API key; `doctor` warns when a project uses `vast` without it |
| `VAST_GPU` | `RTX PRO 6000 S` | GPU names to rent, comma-separated (`RTX PRO 6000 WS` is the same 96 GB GPU) |
| `VAST_MAX_PRICE_PER_HOUR` | `1.50` | Only on-demand, verified offers at most this price |
| `VAST_DISK_GB` | `150` | Disk of the rental; `gpu up` names the size the weights need |
| `VAST_MIN_DOWNLOAD_MBPS` | `2000` | Least download bandwidth of a host `gpu up` rents; slower hosts at the same price take far longer to boot |
| `VAST_H3_WEIGHTS` | none (int8 only) | H3 Max weights a rental downloads besides int8, comma-separated (`pruned-bf16`, `bf16`); `gpu up --weights` wins |
| `VAST_IDLE_MINUTES` | `30` | The watchdog shuts down a rental no vast generation used for this long |
| `VAST_MAX_HOURS` | `8` | The watchdog shuts down a rental after this running time |
| `VAST_TEMPLATE` | `6c54167e40e8ceed220393d585126a1c` | vast's MiniMax H3 ComfyUI template: ports, portal and environment; `gpu up` replaces its image tag and its on-start script |
| `VAST_COMFYUI_URL` | written by `gpu up` | The ready rental's ComfyUI tunnel URL; removed by `gpu down` and the watchdog |
| `VAST_COMFYUI_TOKEN` | written by `gpu up` | The ready rental's access token; removed with the URL |

## Audio and episode speech

`providers.audio` selects the provider of the audio group: `comfyui` (the default) or `mock`. A song is never generated; its operations make stingers, effects, ambience, and, for episodes, speech:

- `audio.voice` speaks an episode's script line in the speaker's reference voice (`voice.ref` and `voice.transcript` in the series `characters.yaml`). `voice-track` builds these items itself.
- `audio.sfx` makes the `sfx` lines and each scene's `atmo` ambience. An effect longer than the sound model's `maxDuration` is rejected.

Speech has no cloud adapter yet ([ADR 0016](adr/0016-episode-projects.md) describes the intended `fal` path). Without a local GPU, record the lines and register them with `import-takes`. The mock provider writes silent takes whose length follows the text, so episodes run end to end in CI.

## Credentials

Put keys in the workspace `.env` (gitignored), never in a file that is committed.

```bash
# fal.ai
FAL_KEY=...

# Higgsfield: either the complete credential from open.higgsfield.ai ...
HIGGSFIELD_API_KEY=key_id:key_secret

# ... or the split values. HF_API_KEY, HF_KEY, and HF_CREDENTIALS are also accepted.
HF_API_KEY_ID=...
HF_API_KEY_SECRET=...

# Topview: platform API key from https://platform.topview.ai/api-keys
# (TOPVIEW_API_KEY is accepted as an alias)
TOPVIEW_API_PLATFORM_KEY=...

# Topview lip-sync (Avatar 4) only: the OpenAPI uid and key from
# topview.ai > API Settings, separate from the platform key
TOPVIEW_UID=...
TOPVIEW_OPENAPI_KEY=...

# vast.ai (providers.video: vast): the API key from cloud.vast.ai > Keys
VAST_API_KEY=...
```

Publishing to YouTube and TikTok uses separate OAuth credentials (`YOUTUBE_CLIENT_ID`, `TIKTOK_CLIENT_KEY`, ...) and its own publish adapters, not these providers; see [publishing.md](publishing.md).

## Openverse

[Openverse](https://api.openverse.org/v1/) is a search over openly licensed images and audio. It is not a
generation provider: nothing is billed, and no project budget is touched. The agent may search and fetch on its own
during the pipeline (`style-bible`, `footage`, `new-meme`).

```bash
npm run cli -- openverse search "neon city" --type image --limit 10 --aspect wide
npm run cli -- openverse fetch projects/<slug> <id> --type image --as neon-sky
npm run cli -- openverse fetch projects/<slug> <id> --type audio --as whoosh-sting --use-when "a fast reveal"
```

- **Licence filter.** Every search asks for `cc0, pdm, by, by-sa` only, so nothing NC or ND comes back; a result
  outside the filter is dropped all the same, and `fetch` refuses one, naming its licence.
- **search** prints one JSON line per result: `id`, `title`, `creator`, `licence` (`CC BY 2.0`), `licence_code`,
  `licence_url`, `landing_url`, `url`, `width` and `height` (images) or `duration` in seconds (audio), and
  `attribution`, Openverse's credit text. `--aspect` (`wide`, `tall`, `square`) applies to images.
- **fetch an image** writes `projects/<slug>/assets/openverse/<name>.<ext>` (JPEG, PNG or WebP only) and the
  provenance sidecar `<name>.source.yaml`: `source: openverse`, `id`, `landing_url`, `creator`, `licence`,
  `licence_url`, `credit` (the attribution text without `<` and `>`), and `retrieved`. The file gets its name only
  after the sidecar is written, so a failure leaves neither. The hook validates the sidecar.
- **Downloads** go over https only, also after a redirect, need a `content-type` of the fetch's type (`image/*`,
  `audio/*`), and stop at 50 MB while the body streams; anything else is refused and nothing is written.
- **fetch audio** downloads the file and adds it to the sound library under the id `<name>` with `sound add`:
  `licence`, `source` (the landing page), and `credit` are filled in, `--use-when` is required, and the title is
  Openverse's unless `--title` names one ([sound library](sound-library.md)).
- A name that exists (an image file or sidecar, or a library id) is refused before anything is downloaded.
- **Credits.** The release's platform texts carry the `credit` of every Openverse image the storyboard uses – a
  shot's or layer's `asset`, or a motion component's `motion.props.src` – beside the library sound credits (a meme's
  sounds, and every sound a shot's sound cue plays from `library/sounds/`): in every post that shows the video – the
  main video's YouTube description, the cut Shorts and the vertical version on YouTube, TikTok and Instagram, the
  Instagram feed post, and every caption of a meme or a short episode – one paragraph per credit before the
  hashtags. An image that is only a look reference is not credited; its sidecar keeps the record. A used image
  whose licence asks for attribution and whose sidecar has no `credit`, and a used file in `assets/openverse/`
  without its sidecar, are release TODOs, like a library sound with an unknown licence. A sidecar licence the fetch
  filter would refuse (NC, ND, unknown) fails the release check, and `publish` uploads nothing.
- **Credentials and rate limit.** Without credentials the anonymous rate limit applies. With
  `OPENVERSE_CLIENT_ID` and `OPENVERSE_CLIENT_SECRET` in `.env` (register an application with the Openverse API) the
  command takes a token first and gets the higher limit. A rate-limit answer is reported with the wait time and never
  retried.

## The adapter interface

```ts
generateImage(input): Promise<ImageResult>;
editImage(input): Promise<ImageResult>;
textToVideo(input): Promise<VideoResult>;
imageToVideo(input): Promise<VideoResult>;           // references[0] = start frame
firstLastFrameToVideo(input): Promise<VideoResult>;  // references = [start, end]
referenceToVideo?(input): Promise<VideoResult>;      // references = identity anchors, <Picture 1> first (ComfyUI, vast, Higgsfield)
lipSync(input): Promise<VideoResult>;
```

fal.ai, Higgsfield, and Topview implement every required operation, and Higgsfield also `referenceToVideo`; ComfyUI implements the video operations and lip-sync. For `firstLastFrameToVideo` in the cloud, set the adapter-only `end_reference_field` param to the model's end-frame field. The mock adapter returns deterministic SVG placeholders. Model IDs, provider-specific slugs, defaults, and prices live in [`config/models.yaml`](../config/models.yaml), not in code. A change of model is a configuration change.

Higgsfield submissions are asynchronous: the adapter uploads local references through the presigned-upload endpoint, polls the request, and downloads the result before it is cached. Its model schemas are strict, so provider-specific params stay in `config/models.yaml`. Three adapter-only options are stripped before the request is sent: `send_seed: true` for models that accept a seed, `send_negative_prompt: true` for models that accept a negative prompt, and `reference_field: <field>` when an edit model uses a name other than `image_urls` (for example `image_reference_url`). `referenceToVideo` uploads every reference and sends the list in `reference_field` (default `image_urls`); an MP4 among the references is a motion reference and goes into `video_urls`. `aspect_ratio: master` sends the listed ratio (21:9, 16:9, 4:3, 1:1, 3:4, 9:16) nearest to the request size, which is the master format unless the item sets its own size.

Happy Wan (`happy-wan`, 1080p; `happy-wan-720p`) is the Higgsfield default for text-to-video, image-to-video, first/last frame, and reference-to-video. Its image-to-video route requires `end_image_url`: the catalog sends an empty string for a clip without an end frame and the end frame there for first/last frame. It takes no seed. Its reference-to-video route also takes motion references: MP4 files among an item's `references` (at most 45 seconds together), which steer motion and camera, are no `<Picture k>` in the prompt, and are billed by the second on top of the clip. The probed request schema and the prices are in the comment above its catalog entry.

## Topview

Topview serves many third-party models behind one API: `POST /api/v1/models/<model>/predictions`, then `GET /api/v1/predictions/<id>` until the task is `completed`. The `model` in `config/models.yaml` is the path between `models/` and `/predictions`, for example `kling/kling-4.0/image-to-video`. The adapter sends an `Idempotency-Key`, uploads local references as multipart to `/media/files`, and passes the returned signed URL (valid for an hour; Topview keeps the file for 60 days).

Topview models do not share one request shape. `request_format` picks it:

- `flat` (default): `prompt` plus named fields. Edit references go to `images` (or `reference_field`); a video start frame goes to `image` (or `reference_field`), an end frame to `end_reference_field` (Kling 4.0: `last_image`).
- `content`: a `content[]` list with a text item and `image_url` items with the roles `first_frame` and `last_frame` (Topview T1, Seedance, MiniMax H3).
- `wan`: Alibaba's native shape for Wan 3.0, `{ input: { prompt, media: [{ type: first_frame|last_frame, url }] }, parameters: { ... } }`. Every model param (`resolution`, `ratio`, `audio`, `prompt_extend`, `watermark`) goes into `parameters`, and `send_seed: true` sets `parameters.seed`. Wan rejects start frames with a PNG alpha channel.

The formats apply to the video operations; image models all use `flat`.

`send_seed` and `send_negative_prompt` work as for Higgsfield. Most Topview models reject both, so they are off by default; Wan 3.0 accepts a seed. A task in `payment_required` stops the batch: top up the Topview workspace, and the task settles without a new submission. The manifest records the planned price; Topview's actual charge is in the task's `charged_usd` (kept in the adapter's raw result). Models with token-based prices (Seedance) need a per-second planning estimate before they can be used as a role.

## Lip-sync

A lip-sync item animates a face (`references[0]`) with a cut vocal segment (`audio`). The segment is lead-only: `audio-segment` mutes the parenthesized backing words of the timing and every `--mute` span with short fades, and cuts from `audio/stems/lead.wav` when it exists (see [scripts/audio-analysis/README.md](../scripts/audio-analysis/README.md)).

| Provider | Model | Audio | Length and billing | Notes |
|---|---|---|---|---|
| `fal` | OmniHuman 1.5 | MP3 or WAV | per second of audio, up to 30 s | Head and body motion; the default. |
| `higgsfield` | Speak v2 (`higgsfield-ai/speak`) | WAV only (`audio-segment --format wav`) | 5, 10, or 15 s per generation; a 3 s segment bills one 5 s generation ($1.125 at high quality, measured 2026-11-18) | Clip follows the audio length; 1280x704 at 16 fps. |
| `topview` | Avatar 4 (`avatar4`, `avatar4Fast`, `avatar2`) | MP3, WAV, or M4A | plan credits per generated second (avatar4 0.1 credits/s) | Topview OpenAPI on `api.topview.ai`; needs `TOPVIEW_UID` and `TOPVIEW_OPENAPI_KEY`. |
| `comfyui` | MiniMax H3 Max (`h3-max`, R2V mode) | a cut segment, or the stem with `audioStartSeconds` | $0, up to 10 s; length from the audio, rounded up to 17n+5 frames | The vocal is anchored as the soundtrack from frame 0; Flex prompt, 1–4 references. The local default. |
| `comfyui` | LTX 2.5 lip-sync, draft or quality (`ltx25-lipsync-flf2v`, `-quality`) | the stem with `audioStartSeconds` | $0, up to 10 s; 8n+1 frames rounded down | Start frame and optional end frame, plain prompt. |
| `vast` | MiniMax H3 Max (`h3-max`, R2V mode) on the rented GPU | a cut segment, or the stem with `audioStartSeconds` | $0 per clip (the rental bills by the hour), up to 10 s; length from the audio, rounded up to 17n+5 frames | The same graph and prompt as the local default, on the pick's preset, settings and weights. |

Higgsfield's Speak v2 is a model route of the current API: the adapter uploads face and audio, posts `{ image_url, audio_url, prompt, duration, seed, quality }`, and polls the request like any other model. `duration` is the audio length rounded up to `durations` (Speak cuts longer audio). Because `quality` is the local draft/final option in a batch item, Speak's own quality is set as `model_quality` (`high` or `mid`). The legacy routes `v1/speak/<model>` (Kling Avatar: `v1/speak/kling`, `mode: std|pro`) take `request_format: job_set`: the body is `{ params: { input_image, input_audio, prompt, ... } }` and the adapter polls `/v1/job-sets/<id>`. Audio-driven Wan (`wan/v2.6/image-to-video`, `wan/v2.7/image-to-video`, field `audio_url`) uses the flat format; `audio_field` names another audio field. To use one, add it as a catalog model with a `lipsync` operation. InfiniteTalk and a separate Wan 2.5 Speak route are not exposed on the Higgsfield API.

Topview's Avatar 4 is not on the platform API. It runs on the Topview OpenAPI (`api.topview.ai`) with the `Topview-Uid` header and its own key: the adapter gets an upload credential per file (`GET /v1/upload/credential?format=<ext>`), PUTs the file to the signed URL, checks it (`/v1/upload/check`), submits `POST /v1/photo_avatar/task/submit` with `templateImageFileId`, `scriptMode: audio`, `audioFileId`, `mode`, and the prompt as `customMotion`, then polls `GET /v1/photo_avatar/task/query` until `success` and downloads `finishedVideoUrl`. Other params (`offPeak: true` halves the credits) are sent as they are. The submission is not retried, because the OpenAPI has no idempotency key. Credits are a Topview plan balance, not the platform USD balance, so the USD price in `config/models.yaml` is a planning estimate.

## Generation batches

The `assets` stage writes batches itself. To run one by hand, write a JSON array:

```json
[
  {
    "operation": "editImage",
    "role": "image.edit",
    "prompt": "Nova stands in neon rain, cinematic close-up",
    "references": ["characters/nova/sheet.png"],
    "seed": 1234
  },
  {
    "operation": "imageToVideo",
    "role": "video.image_to_video.quality",
    "prompt": "slow push in, rain streaks, neon reflections",
    "references": ["assets/keyframes/shot-004.png"],
    "durationSeconds": 5,
    "seed": 1234
  }
]
```

Estimate, then run:

```bash
npm run cli -- estimate --role image.keyframe --units 8 --project projects/my-video
npm run cli -- generate projects/my-video --batch assets/batches/scene-01.json
```

`estimate --role` takes a role or an operation and resolves it as the batch would. Add `--provider higgsfield` (or `fal`, `topview`) to compare providers without changing the project, and `--lipsync-provider <p>` for the lip-sync items.

Every call is cached by a SHA-256 hash of the canonical request and recorded in `assets/manifest.jsonl` with provider, model, prompt, seed, references, cost, and cache status. A cache hit costs nothing.

## Budget

- `project.yaml` requires `budget_usd`. `batch_cap_usd` defaults to 30 % of the remaining budget.
- Every paid batch is estimated first; unknown pricing is a hard error.
- `state.json` records the spend of every stage.

## Comparing models before a switch

To decide between workflows, checkpoints, servers, or providers, run the model bench instead of a project: `bench/targets.yaml` names each variant per operation, and `npm run cli -- bench run` renders fixed scenes from past projects on them, with its own budget in `bench/bench.yaml`. See [`bench/README.md`](../bench/README.md) and [ADR 0020](adr/0020-model-bench.md). Change `config/models.yaml` once a bench shows the switch is worth it.

## Model catalog

`catalog:` in `config/models.yaml` lists every model coreslopper runs. A model is a provider, an id, the label the board shows, and per operation the slug or workflow it sends, its params, price, and `maxDuration`:

```yaml
catalog:
  - provider: comfyui
    id: ltx-2.5
    label: LTX 2.5 (draft)
    operations:
      image_to_video: { model: ltx-i2v, params: { fps: 24 }, maxDuration: 10 }
      first_last_frame: { model: ltx-flf2v, params: { fps: 24 }, maxDuration: 10 }
```

Exactly one model per provider and operation is `default: true`, and a provider lists an id once; the schema refuses anything else. Slugs are the cache's and the manifest's model names, so a slug that changes regenerates. A model choice written before ADR 0062 (`keyframe`, `clip`, a slug instead of an id) still reads. The mock offers the fal and the ComfyUI models and runs them offline. A test checks that every ComfyUI model's workflow ships in `comfyui/workflows/` (vast: `comfyui/vast/`) and fits its operation, and that every provider and operation resolves to a model.

A new model is one catalog entry; a new ComfyUI workflow is its file in `comfyui/workflows/` plus that entry ([comfyui/README.md](../comfyui/README.md#adding-a-workflow)). To compare one before it goes into the catalog, pin it in a bench target.
