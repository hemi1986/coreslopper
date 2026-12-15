# Providers and AI generation

coreslopper generates images and clips through a small adapter interface. fal.ai, Higgsfield, and Topview are the cloud adapters, ComfyUI renders clips locally, Tela is the second local provider (its models are in the catalog, its adapter follows), and a deterministic mock adapter powers tests and runs without an account. Songs are never generated; the user imports a finished song.

## Choose providers and models per project

A project picks a **provider and a model per group**, and may pick another model for a single operation ([ADR 0062](adr/0062-operation-model-catalog.md)). The board wizards for a music video, a series, and a meme write both; `new` and `new-series` write only the providers, and every operation then runs on its provider's default:

```yaml
providers: { image: fal, video: higgsfield, lipsync: comfyui, audio: comfyui }
model_choice:
  image: { provider: fal, model: flux-2-dev }
  video: { provider: higgsfield, model: happy-wan }
  lipsync: { provider: comfyui, model: minimax-h3-pika-lipsync }
  first_last_frame: { provider: topview, model: wan-3.0 }   # one operation on another model
```

| Group | Operations | Providers |
|---|---|---|
| `image` | `text_to_image`, `image_edit`, `character_sheet`, `background_removal` | `fal`, `higgsfield`, `topview`, `comfyui`, `tela`, `mock` |
| `video` | `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video`, `video_upscale`, `video_edit`, `video_extension`, `video_dub` | `fal`, `higgsfield`, `topview`, `comfyui`, `tela`, `vast`, `mock` |
| `lipsync` | `lipsync` | `fal`, `higgsfield`, `topview`, `comfyui`, `tela`, `vast`, `mock`; defaults to `video`, or to `fal` when `video` is `topview` ([ADR 0053](adr/0053-local-lipsync-by-default.md)) |
| `audio` | `voice`, `voice_design`, `sfx`, `music` | `comfyui`, `mock` |

A group's pick and its `providers.<group>` field name the same provider; `validate-file` refuses a mismatch and a model the catalog does not list. An episode copies its series' `model_choice`. A shot may override a group or an operation in `storyboard.yaml` with its own `model_choice` (same shape), when the user asks for another model in a shot round.

**Every operation resolves by one rule**: the shot's pick for the operation, then for its group; the project's pick for the operation, then for its group, when that model does the operation; the operation's `default: true` model at the group's provider; the local default on ComfyUI when that provider has no model for it. So FLUX.2 [dev] runs text to image and fal's default edit model the edits; a fal project's first/last-frame and reference-to-video clips run locally on MiniMax H3 + Pika Flex. `npm run cli -- models projects/<slug> [--shot <id>]` prints the result for every operation, and the wizard shows it under "Per operation".

A batch item names its generation operation and a role (`image.keyframe`, `video.image_to_video.fast`, …); the role is only a name for what the item is for, and every tier of `video.image_to_video.*` is image to video. `--provider` (and `--lipsync-provider` for lip-sync) runs a batch at another provider: a pick at that provider, else its default. Item `params` merge over the model's. `params.workflow`, `params.video_model`, and `models.<role>` in `project.yaml` are gone: a project that still has `models.<role>` gets a warning from `validate-file`, and generation ignores it. `queue add` and `patch` take no `--workflow`. The prompt form comes with the model: a MiniMax H3 + Pika model (`pika: fl2va` or `ref2va` in the catalog) takes its Flex or FL2VA prompt, start frame, canvas, and clip sound, so a ComfyUI clip from `queue add --kind clip` gets the FL2VA prompt by itself. `generate --dry-run`, `estimate`, and the budget check price the same way. A series canon batch runs on the series' choice.

Without any key, use the mock provider everywhere:

```yaml
providers:
  image: mock
  video: mock
  lipsync: mock
```

## Local clips with ComfyUI

Pick `comfyui` for a group to render on your own GPU. Each ComfyUI model of the catalog names workflows in `comfyui/workflows/`, which ship with the workspace; `doctor` reports a workflow the catalog names that is missing, and one no catalog model runs. A local generation costs $0 against the budget. Setup, title tags, params, server variables, and how to add a workflow are in [comfyui/README.md](../comfyui/README.md).

Per batch item, `params` choose how a local clip is made: `quality` (`draft` or `final`), and after a final clip the **Restore Pass** (`seedvr2`: `restore`, `upscale`, or `off`; `color_correction`: `lab` or `wavelet`), which runs on the project's `video_upscale` model. Cloud providers ignore these keys. The model itself (LTX, its quality variant, Wan 2.2, MiniMax H3 + Pika) is the video choice.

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
- The defaults stay: `ideogram-4.6` for `text_to_image` and `image_edit`, chosen for its license, Qwen for `character_sheet`. For person keyframes, pick `qwen-image-quality` as the project's image model if the Qwen Research License fits your use (comfyui/README.md).

## Images and clips with Tela

`tela` is a second **Local Provider** next to `comfyui` ([ADR 0071](adr/0071-tela-as-a-second-local-provider.md), proposed): the Tela server runs MiniMax H3 and Ideogram 4.6 on your own GPU without ComfyUI workflows, for the groups `image`, `video` and `lipsync`. A generation costs $0 against the budget. It needs no key: it counts as set up when `TELA_URL` is set or a `tela` binary is found (on the `PATH`, or in `TELA_INSTALL_DIR`, default `~/.local`, under `bin/`). ComfyUI stays the local default: `LOCAL_PROVIDER` is `comfyui`, an operation the chosen provider has no model for falls back to `comfyui`, never to `tela`, and `tela` runs only where `providers` or `model_choice` names it. Character sheets, background removal and every audio operation have no tela model.

The catalog holds the tela models below; `npm run cli -- models <project>` shows what each operation runs on. Three **Catalog Operations** exist on `tela` only: `video_edit` (a Clip Edit), `video_extension` (a Clip Extension) and `video_dub` (a Clip Dub). A project whose video provider has no model for one of them fails with the message that names `tela`; it does not fall back to ComfyUI. Ideogram 4.6 needs Tela 0.5.21 or later (0.5.20 does not list the checkpoint); the extension and the dub are not on 0.5.20 either. The adapter and the clip operations themselves are later stories of the feature (ST-185 and following): this page lists the catalog, `tela install` and how the server starts.

| Model | Operations (default unless marked) | Model sets | Licence of its files |
|---|---|---|---|
| `minimax-h3` | `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video`, `video_edit`, `video_extension`, `video_dub`; clips up to 27 s | `minimax-h3` (`minimax-h3-controlnet` for a control video) | MiniMax H3 community licence |
| `minimax-h3-quality` | `text_to_video`, `image_to_video`, `first_last_frame` (25 steps, no LoRA), not default | `minimax-h3` | MiniMax H3 community licence |
| `minimax-h3-quality-int4` | the same operations with the INT4 checkpoint, for the bench only, not default | `minimax-h3`, `minimax-h3-int4` | MiniMax H3 community licence |
| `minimax-h3-anyflow` | `text_to_video`, `reference_to_video` (AnyFlow 2.0, 4 steps), not default | `minimax-h3`, `anyflow2` | MiniMax H3 community licence; the LoRAs Apache-2.0 |
| `viggle-remake` | `video_edit` (character swap, keyframe edit), not default | `viggle-remake` | MiniMax H3 community licence |
| `minimax-h3-lipsync` | `lipsync` | `minimax-h3` | MiniMax H3 community licence |
| `relayvsr` | `video_upscale` (x2) | `relayvsr` | Apache-2.0 |
| `seedvr2` | `video_upscale`, not default | `seedvr2` | Apache-2.0 |
| `ideogram-4.6` | `text_to_image`, `image_edit` | `ideogram-4.6` | Ideogram 4.6 Non-Commercial, gated: commercial use only below USD 1 million annual revenue including affiliates |
| `minimax-h3-image` | `text_to_image`, `image_edit`, not default | `minimax-h3-image` | MiniMax H3 Image community licence |

`config/tela-models.yaml` lists the **Model Sets**: per file its source repository, its path there, the Tela model folder it belongs in, its size, its licence with the licence page, and whether the repository is gated. A set shows every licence its files have, because a set spans repositories (the INT4 text encoder of `minimax-h3` has another licence than its INT8 checkpoints). The default set `minimax-h3` takes the INT8 checkpoints with the INT4 text encoder; the INT4 checkpoints are the set `minimax-h3-int4`, required by the bench model `minimax-h3-quality-int4` only. Tela's own presets are not used. coreslopper ships no weights: the licences are yours to check, and the model files never enter the workspace.

**INT8 or INT4 checkpoints on 16 GB (ST-205, 2026-12-15).** One bench run on an RTX 5070 Ti (16 GB, the GPU otherwise idle, 12gb budget): the `h3-prompt` set, three text-to-video clips with the H3 Prompt, 25 steps, 0.92 MP, text encoder INT4. The INT8 checkpoints (`tela-h3-fl2va`) took 620 s, 622 s and 634 s per clip, with the first clip including the cold load; the INT4 checkpoints (`tela-h3-fl2va-int4`) took 614 s and 621 s, and 823 s for the first clip, which includes loading them after the INT8 ones. The peak GPU memory was 14.0 to 14.3 GB for both. At this budget the INT4 checkpoints are no faster and no smaller in memory, so the recommendation stays: INT8 checkpoints with the INT4 text encoder, and `minimax-h3-int4` is not needed. Tela streamed part of the 50 blocks in both runs; a run next to ComfyUI on the same card took 670 s per clip, so stop ComfyUI before a measurement. The quality of the two was not compared.

### Set Tela up

1. Install Tela with its installer from the Tela repository (`sfumato-ai/tela`, `install.sh`); it puts `tela` into `~/.local/bin` and downloads no model file. coreslopper needs Tela 0.5.21 or later.
2. `npm run cli -- tela install` downloads the model sets the default tela models need (below); Ideogram 4.6 asks for its licence first.
3. `npm run cli -- tela start` starts the server; `npm run cli -- tela status` says what runs and what is missing.

`doctor` gets a Tela group when Tela is installed or a project's `providers` or `model_choice` names `tela`: the binary and its version against the minimum, the GPU memory budget a start would use (`TELA_VRAM_BUDGET`, or for `auto` three quarters of the GPU's memory, for example "GPU memory budget 12gb (auto, 16 GB GPU)"), the server, one line per model set a project's tela model needs with the `tela install` command and, for a gated set, the login hint, and the `hf` command. A too-old Tela, a missing set a project needs and a missing binary while a project uses `tela` fail; the rest informs. `tela status --json` and `tela install --list --json` give the same readings as data.

### Install the model sets

Tela downloads no model file itself. `npm run cli -- tela install` downloads the **Model Sets** into the Tela model folder (`TELA_MODELS`, default `~/.tela/models`) with the `hf` command and your own Hugging Face login; coreslopper stores no token. The agent runs it at your request.

- `tela install` installs the sets the default tela models require; `tela install <set> …` those sets; `--all` every set; `--list` shows every set (files present and missing, size, licence, source, gated, installed) and downloads nothing; `--dry-run` prints what a run would download.
- A set is installed when every file exists in the model folder at the size `config/tela-models.yaml` names. Only missing files are downloaded, so a second run continues a partial one. No model file is deleted or overwritten: a file at another size stops the run and is named.
- Each file lands in the folder Tela reads it from. The INT4 checkpoints sit under `dit/` in their repository and end up in `diffusion_models/`. Each file is downloaded into its own subfolder of a hidden `.coreslopper-download` folder of the model folder and placed only after it arrived at its size, never over a file that is there (a folder linked to another disk gets a copy). A failed run keeps the partial download of its file, so `hf` resumes it next time; a run removes only the staging of the files it placed. One run holds the model folder at a time (`.coreslopper-install.lock`); a second one stops with an error.
- `TELA_MODELS` is an absolute path or starts with `~/` (`.env` does not expand it otherwise); a relative path or a folder inside the workspace is refused, because model files never enter the workspace.
- Before a set's download the command prints its licences with their pages and its source repositories. The licences are yours to check.
- Before the first download a run checks what would make it fail: a missing `hf` command (install hint `pip install -U huggingface_hub`), a gated repository your login may not read yet (Ideogram 4.6: accept the licence on the repository page, then `hf auth login`; checked with `hf download --dry-run`), and the free space of the model folder's disk against the missing files plus 1 GB. `--list` and `--dry-run` need none of them.
- A download that fails keeps the files that arrived and names the files of the set still missing; the set is not installed until a later run brings them.

An operation of a tela model may carry `h3: base | ref` (a plain MiniMax H3 model and the **H3 Prompt** form it takes; the `vast` models carry it too), `control: true` (it takes a **Control Video**) and `requires` (its model sets; the schema refuses a name `config/tela-models.yaml` does not list).

### Starting the Tela server

`npm run cli -- tela start [model]` starts the Tela server for the workspace and waits until its readiness check answers. It takes the checkpoint, text encoder and LoRA of a tela catalog model (default `minimax-h3`, its reference-to-video files) and starts `tela serve` on the loopback address of `TELA_URL` with a GPU memory budget, in the background; the server's log is `.cache/tela/server.log` and the server it started is recorded in `.cache/tela/server.json` (process, URL, start settings; never the API key). The first start loads the models and took 13 minutes on a 16 GB card; progress is printed while it loads. A computer whose firewall drops connections to a free port answers the start's first health check with silence instead of a refusal: the start then tries to listen on that port itself and goes on when it can, and stops with "is the server busy?" when another program holds it.

- A server that already answers at `TELA_URL` is used as it is and nothing is started twice. A `TELA_URL` on another host is your server: `tela start` never starts one there.
- Only Tela 0.5.21 or later is used (0.5.20 does not run Ideogram 4.6). An older one is refused with the installed version, the needed version and "Update Tela with its installer, then run tela start again."
- A server that is not ready within `TELA_START_TIMEOUT_MINUTES` is stopped again and the last 20 lines of its log are shown. A missing `tela` fails with the install hint.
- Tela 0.5.21 fails fast when it cannot find ffmpeg, and its search can miss `/usr/bin/ffmpeg`: set `TELA_FFMPEG=<path>` in `.env`; the server gets it. Every Tela process `tela start` runs (its version, its GPU check and the server) gets only the variables it needs and `TELA_API_KEY`, none of your other keys; `H3_CODEC_FFMPEG` is passed on too. One `tela start` runs at a time per workspace. A `TELA_URL` that coreslopper starts a server for must be a plain `http://` loopback address without user name, password or query; put a key in `TELA_API_KEY`.

| Variable | Default | Meaning |
|---|---|---|
| `TELA_URL` | `http://127.0.0.1:8765` | Where the server answers; the managed server listens on its loopback address |
| `TELA_API_KEY` | none | Sent with every request and given to the server it starts |
| `TELA_VRAM_BUDGET` | `auto` | The server's GPU memory budget: `auto` is three quarters of the GPU's total memory in whole GB (16 GB gives `12gb`; without a budget the 16 GB spike ran out of memory), or a size such as `12gb` |
| `TELA_BIN` | `tela` | The program, on the `PATH` or as a path |
| `TELA_MODELS` | `~/.tela/models` | The Tela model folder |
| `TELA_START_TIMEOUT_MINUTES` | `20` | A whole number from 1 to 120 |

`npm run cli -- tela stop` stops the server `tela start` recorded, and no other: a Tela at `TELA_URL` that this workspace did not start keeps running and is named as yours. A record whose process is gone (or runs another program now) is removed without stopping anything. When the server had generations running or waiting, the command names how many; their queue items go back to pending on the next queue run. The stop shows under Activity in the board (`tela-stopped`).

**GPU Handover.** ComfyUI and Tela both keep their models in GPU memory between generations, and on one card they do not fit together. Before an item generates on one of them (never for a cache hit), the other is asked to free its GPU memory: ComfyUI unloads its models (`POST /free`), Tela frees (`POST /free`). A server that does not answer is skipped and nothing is started; a server that is generating is not asked: the handover checks every 5 seconds and fails the item after 30 minutes. Nothing is stopped; the freed provider loads its model again with its next generation (after a Tela free, the first clip took three and a half minutes instead of half a minute). Within one batch only the first local generation and every switch of provider hand over. Each handover shows under Activity in the board (`gpu-memory-freed`). `npm run cli -- tela free` frees Tela's GPU memory on request and reports the free memory before and after.

An invalid value is a configuration error before anything starts.

### Generating on Tela

`generate` and the queue run a tela item over Tela's HTTP API ([ADR 0071](adr/0071-tela-as-a-second-local-provider.md)); every input goes inside the request as data, so a Tela on another computer works too. The media agents' rules for it are in `workspace/.claude/skills/ai-clips/tela.md`.

- **Before anything runs** the batch checks the model files of every tela item on a loopback `TELA_URL` and names a missing set with its install command, then starts the workspace's server (`tela start`) or uses the one at `TELA_URL`. Items run grouped by their start settings (checkpoint, text encoder, LoRA): the managed server is restarted between groups, which costs minutes. A server you started is never restarted, and Tela does not report its LoRA or text encoder: a batch that needs one start names its `tela serve` flags, a batch that needs several is refused before anything runs, and a request your server refuses gets the flags of that item.
- **Clips** run at 24 fps, rounded up to 17n+5 frames, at most 27 s; the size is the master format's aspect at the model's megapixels in multiples of 32. A plain MiniMax H3 model takes a plain prompt or an **H3 Prompt** (`h3`, checked and rendered by `generate`); `flex` and `fl2va` are for the Pika workflows of ComfyUI and refused here, and so is a negative prompt. Lip-sync sends the keyframe and the cut vocal segment, with the audio forced as the clip's soundtrack.
- **Reference Modules** (`modules` of a reference-to-video item, or a `bakeReference` item) are baked once by the `tela` of this computer (`tela refmod`, after the server frees its GPU memory) into `<TELA_MODELS>/refmods/`, named by the cache key, and passed by name. A Tela on another computer gets the module's images as ordinary references instead.
- **Stills** run on Ideogram 4.6 (or H3 Image): sizes in multiples of 32, 256 to 4096, aspect at most 6:1; an edit keeps the size of its first reference unless `params.snapback` is `off`, which needs `width` and `height`. No negative prompt and no `cfg` above 1.
- **Clips that exist** (tela only; a project whose model has no such operation is told where one is). The `source` is a clip or footage of the project (a path outside it is refused), is never changed, and is at most 27 s; the result is a new clip with the source's length and sound.
  - `editVideo` (`video_edit`) with `edit`: `prompt` (the whole clip partly regenerated, `strength` 0.6), `mask` (only a `box` of fractions of the frame, or a `mask` file whose white is edited; strength 0.85, edge feathered by 12 px), `face_fix` (a sharp new face in the box or mask; strength 0.65; needs one), `swap` (the person becomes the character of 1 to 4 `references`) and `keyframes` (1 to 4 edited `frames`, each with its second, carried through the clip). `swap` and `keyframes` run on `tela/viggle-remake`; the others on `tela/minimax-h3`. `strength` is 0.05 to 0.95.
  - `extendVideo` (`video_extension`) continues the clip by `durationSeconds` (1 to 27) from its last 39 frames; `dubVideo` (`video_dub`) gives it a new soundtrack and leaves every frame (not for a lip-sync shot). Tela's server documents no field for either on 0.5.20: the request goes over HTTP first, and a server that refuses it hands the work to `tela render` of this computer after it freed its GPU memory; a remote `TELA_URL` fails the item with that reason.
- **A Control Video** (`control: { video, type: "pose" | "depth" | "canny", strength? }` on a text-, image-, first-last-frame- or reference-to-video item whose model says `control: true`) steers a clip's motion or layout. It needs the model set `minimax-h3-controlnet`, must cover at least half of the clip, and the prompt describes the scene and never names the skeleton or the guide. `npm run cli -- pose-control <project> <id>` renders a **Pose Track** as such a clip.
- **A Region Patch** (`patch`) on a project whose image edit runs on tela sends the whole image with a mask that is white inside the box to MiniMax H3 Image (`/v1/images/edits`, strength 0.85; `--face-fix` asks for Tela's face fix at 0.65; `--strength` 0.05 to 0.95). A project on Ideogram 4.6 patches that way when the `minimax-h3-image` set is installed, and otherwise as a crop edit on Ideogram. The box of the result is pasted back, so every pixel outside it stays the original's.
- **The restore pass** runs only on request (`params.restore: "upscale"`): the clip renders at half the master size and RelayVSR (model set `relayvsr`) scales it by 2 into `<clip>_upscaled.mp4` with the clip's sound. A server started with a LoRA cannot upscale; then it frees its GPU memory and `tela render` upscales on this computer.
- A clip the server has not finished after 90 minutes is cancelled and deleted from the server; for a still the adapter stops waiting after 30 minutes.
- **In a queue run** a failed tela item (the server failed the job, or it ended without a clip) is tried once more after Tela freed its GPU memory; the second failure is the item's error with the server's message. `COMFYUI_RESTART_COMMAND` is never run for a tela item. When no Tela can be used (a remote `TELA_URL` that does not answer, no `tela` binary, a start that failed) the item goes back to pending without spending an attempt and the run stops with "Tela does not answer at <TELA_URL>. Run: npm run cli -- tela start" and the reason; a Tela below the minimum version stops it with the update hint, a missing model set with its install command. A tela item counts as hung after 100 minutes, not 25: its job is then deleted on the server, and the run waits for an idle server before it goes on. A run stopped with Ctrl+C (or a kill) does the same with its running tela job and leaves the item pending; a batch's first tela job also waits until the server shows no job of anyone else, such as one left by a killed run.

The prompt craft for MiniMax H3 and Ideogram 4.6 is in `workspace/.claude/skills/ai-clips/h3.md` and `ideogram.md`, our own summary with links to the official guides. MiniMax publishes an `h3-prompt-writing` skill in the `skills/` folder of [MiniMax-AI/MiniMax-H3](https://github.com/MiniMax-AI/MiniMax-H3); its text is under MiniMax's licence and is not shipped. You may install it next to the workspace's skills; `ai-clips` then follows it for the words and keeps the `h3` object for the form.

## Clips on a rented GPU (vast)

`providers.video: vast` runs a project's clips on one rented vast.ai GPU with vast's own MiniMax H3 ComfyUI template: plain MiniMax H3, no Pika LoRA ([ADR 0059](adr/0059-rented-gpu-on-vast.md)). Your own ComfyUI stays the `comfyui` provider for stills, audio, the restore pass, and every local workflow; the two servers coexist. `providers.lipsync: vast` puts lip-sync on the rental as well; without it lip-sync stays where `providers.lipsync` says.

A new production chooses it as "vast – MiniMax H3 on vast.ai" for video in the board wizard, or with `new --video-provider vast` and `new-series --video-provider vast`; an episode copies it from its `series.yaml`. Each writes `providers.lipsync: comfyui` unless you pick another lip-sync provider (`--lipsync-provider`). An existing project switches by editing `providers.video` in `project.yaml`.

- **Rent first.** `gpu up` (or Rent GPU in the board) rents the GPU and waits until its ComfyUI answers, about 12 minutes; `gpu down` destroys it. A production never rents on its own. The watchdog round destroys a rental idle for `VAST_IDLE_MINUTES` or running for `VAST_MAX_HOURS`.
- **Workflows.** The catalog's vast models name tagged exports in `comfyui/vast/`: `h3-t2v`, `h3-i2v`, `h3-flf2v`, `h3-ref2va`, and `h3-ref2va-lipsync`. They ship with the workspace; see [comfyui/README.md](../comfyui/README.md#vasts-minimax-h3-workflows).
- **Two sizes.** The vast default is `minimax-h3` at 0.9 MP, clips up to 10 s. `minimax-h3-fhd` ("H3 Full HD") renders image-to-video and first/last frame at 2.07 MP (1920x1080, 1080x1920 for 9:16) with the Lightning LoRA, up to 15 s; `minimax-h3-fhd-lipsync` lip-syncs at 2.07 MP, up to 10 s. Pick them per project or shot in the model choice; text- and reference-to-video stay on the 0.9 MP model. A vast clip longer than its model's `maxDuration` is refused before it runs. A 15 s Full HD clip takes about half an hour of compute (bench ST-095).
- **Prompts.** An **H3 Prompt** (`h3`) or a plain one, as on tela; Flex and FL2VA prompts are for the Pika workflows. For an `h3` prompt of image-to-video and first-and-last frame `generate` adds the line that aligns the keyframes to the clip's seconds. The `ai-clips` skill's `h3.md` and `vast.md` have the form and a lip-sync example.
- **Cost.** A vast clip costs $0 against the project budget. The rental is billed by the hour (price × running time) and recorded per rental in `gpu/rentals.json`. The board shows each vast model's rent per clip (`rent` in `config/models.yaml`: bench time × rent rate, e.g. $0.10 per 5 s clip at 0.9 MP, $0.14 in Full HD): a planning figure, never billed to a project.
- **Access.** The rental's ComfyUI sits behind the instance portal's token check; every request carries the rental's own token over the HTTPS tunnel URL, never `COMFYUI_URL`. `gpu up` writes the tunnel URL and the token to `.env` (`VAST_COMFYUI_URL`, `VAST_COMFYUI_TOKEN`) once the rental is ready; `gpu down` and the watchdog's shutdown remove them. They are never in `gpu/rentals.json`, and you do not set them by hand.
- **No rental.** Without a ready rental a batch with vast items fails before anything is queued: "No vast GPU is ready. Rent one with gpu up or Rent GPU in the board." Stills, audio, and local workflows of the same project keep running on your own ComfyUI. A clip on vast gets no restore pass.
- **Rental gone.** When the rental vanishes during a generation (the idle shutdown, `gpu down`, or a failure at vast.ai), the generation stops with the same message. In a queue run the item goes back to pending without spending an attempt, and the run stops; rent again and start the run again. `COMFYUI_RESTART_COMMAND` restarts only your own ComfyUI, never for a vast item.
- **Busy.** While a vast batch runs – in a queue, or from `generate`, `patch`, or `voice-track` – the watchdog does not shut the rental down as idle (a marker under `.cache/vast-running/`).

| Variable | Default | Meaning |
|---|---|---|
| `VAST_API_KEY` | none | vast.ai API key; `doctor` warns when a project uses `vast` without it |
| `VAST_GPU` | `RTX PRO 6000 S` | GPU names to rent, comma-separated (`RTX PRO 6000 WS` is the same 96 GB GPU) |
| `VAST_MAX_PRICE_PER_HOUR` | `1.50` | Only on-demand, verified offers at most this price |
| `VAST_DISK_GB` | `150` | Disk of the rental (the template needs at least 65 GB) |
| `VAST_IDLE_MINUTES` | `30` | The watchdog shuts down a rental no vast generation used for this long |
| `VAST_MAX_HOURS` | `8` | The watchdog shuts down a rental after this running time |
| `VAST_TEMPLATE` | `6c54167e40e8ceed220393d585126a1c` | vast's MiniMax H3 ComfyUI template |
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

Higgsfield submissions are asynchronous: the adapter uploads local references through the presigned-upload endpoint, polls the request, and downloads the result before it is cached. Its model schemas are strict, so provider-specific params stay in `config/models.yaml`. Three adapter-only options are stripped before the request is sent: `send_seed: true` for models that accept a seed, `send_negative_prompt: true` for models that accept a negative prompt, and `reference_field: <field>` when an edit model uses a name other than `image_urls` (for example `image_reference_url`). `referenceToVideo` uploads every reference and sends the list in `reference_field` (default `image_urls`). `aspect_ratio: master` sends the listed ratio (21:9, 16:9, 4:3, 1:1, 3:4, 9:16) nearest to the request size, which is the master format unless the item sets its own size.

Happy Wan (`happy-wan`, 1080p; `happy-wan-720p`) is the Higgsfield default for text-to-video, image-to-video, first/last frame, and reference-to-video. Its image-to-video route requires `end_image_url`: the catalog sends an empty string for a clip without an end frame and the end frame there for first/last frame. It takes no seed. The probed request schema and the prices are in the comment above its catalog entry.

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
| `comfyui` | MiniMax H3 + Pika Flex lip-sync (`pika-h3-ref2va-lipsync`) | a cut segment, or the stem with `audioStartSeconds` | $0, up to 10 s; length from the audio, rounded up to 17n+5 frames | The vocal is anchored as the soundtrack from frame 0; Flex prompt, 1–4 references. The local default. |
| `comfyui` | LTX 2.5 lip-sync, draft or quality (`ltx25-lipsync-flf2v`, `-quality`) | the stem with `audioStartSeconds` | $0, up to 10 s; 8n+1 frames rounded down | Start frame and optional end frame, plain prompt. |
| `vast` | `h3-ref2va-lipsync` at 0.9 MP (`minimax-h3-lipsync`) or 2.07 MP (`minimax-h3-fhd-lipsync`) | a cut segment, or the stem with `audioStartSeconds` | $0 per clip (the rental bills by the hour; rent ≈ $0.13 per 5 s, $0.58 per 6.7 s in Full HD), up to 10 s; length from the audio, rounded up to 17n+5 frames | Plain MiniMax H3 on the rented GPU: the vocal anchored from frame 0, the keyframe as `<Picture 1>`, a plain prompt naming the words and their timing. |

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
    id: minimax-h3-pika
    label: MiniMax H3 + Pika Flex
    operations:
      image_to_video: { model: pika-h3-flf2va, params: { fps: 24 }, maxDuration: 10, pika: fl2va, default: true }
      first_last_frame: { model: pika-h3-flf2va, params: { fps: 24 }, maxDuration: 10, pika: fl2va, default: true }
      reference_to_video: { model: pika-h3-ref2va, params: { megapixels: 0.98 }, pika: ref2va, default: true }
```

Exactly one model per provider and operation is `default: true`, and a provider lists an id once; the schema refuses anything else. Slugs are the cache's and the manifest's model names, so a slug that changes regenerates. A model choice written before ADR 0062 (`keyframe`, `clip`, a slug instead of an id) still reads. The mock offers the fal and the ComfyUI models and runs them offline. A test checks that every ComfyUI model's workflow ships in `comfyui/workflows/` (vast: `comfyui/vast/`) and fits its operation, and that every provider and operation resolves to a model.

A tela entry sends a checkpoint file instead of a workflow; its params are Tela's settings, and `requires` names the model sets it needs. A new model is one catalog entry; a new ComfyUI workflow is its file in `comfyui/workflows/` plus that entry ([comfyui/README.md](../comfyui/README.md#adding-a-workflow)). To compare one before it goes into the catalog, pin it in a bench target.
