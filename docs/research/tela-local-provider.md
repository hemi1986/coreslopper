---
topic: tela-local-provider
question: "How can a Node/TypeScript CLI drive Tela (sfumato-ai/tela), which runs models on the local GPU, as a provider next to ComfyUI – which interfaces, models and operations does it offer, and under which constraints?"
created: 2026-12-14
retrieved: 2026-12-14
expires: 2027-12-14
stack: ["tela@0.5.20 (abi v5)", "node@22"]
---

# Research: tela-local-provider

> Historical: the tela provider was removed by ST-207 (ADR 0071 rejected, 2026-12-16).

## Question
How can a Node/TypeScript CLI drive Tela (sfumato-ai/tela), which runs models on the local GPU, as a provider next
to ComfyUI: which interfaces does it offer (CLI `tela render`, HTTP `tela serve`), which models and operations does
it support (MiniMax H3 video, Ideogram 4.6 image), and what are the constraints (licence, hardware, concurrency,
outputs)?

Method note (researcher): the target machine runs `sfumato tela 0.5.20 (abi v5)`. All docs below were read from
`main`, not a 0.5.20 tag; whether a tag exists was not checked. The version gap applies to every finding. GitHub
pages were read through a summarising fetcher, not raw: treat exact field names as medium confidence until checked
against `docs/cli.md` or the source. The last ~18k characters of cli.md and the last ~6.6k of the README were not
read. Nothing was read under `skills/tela/tasks/` except `serve.md`.

## Findings

### F1 – `tela serve` is a persistent HTTP server with an OpenAI-style `/v1/*` API: images are synchronous, videos are async with polling
- **Statement:**
  - Flags: `--port` (default 8765, binds 127.0.0.1) or `--listen host:port`, `--device`, `--work-dir`, `--job-ttl-s` (3600), `--max-work-mb`, `--max-body-mb` (256), `--max-queue` (64; full queue returns 503), `--log-format text|json`, `--allow-local-paths`, `--allow-legacy-render`, `--api-key` or `--api-key-file`, `--cors-origin`, `--crf`, `--pix-fmt`.
  - Endpoints:
    - `GET /health` (JSON: version, GPU, VRAM, queue counts), `/livez`, `/readyz` (503 with Retry-After while loading), `/metrics` (Prometheus). These four need no auth.
    - `POST /free` (unloads VRAM, process stays alive).
    - `GET /v1/models` and `/v1/models/{id}`.
    - `POST /v1/images/generations` (sync; `b64_json` default or `url`, fetched via `GET /v1/images/{id}/content`).
    - `POST /v1/images/edits` (multipart or JSON).
    - `POST /v1/videos` (async, 202 with `{"id":"vid_…","status":"queued"}`).
    - `GET /v1/videos/{id}` (`queued|in_progress|completed|failed`, `progress` 0..100, elapsed time, error).
    - `GET /v1/videos/{id}/content` (streams `video/mp4`).
    - `DELETE /v1/videos/{id}` (removes the job and its MP4).
    - Deprecated `POST /render`, only with `--allow-legacy-render`.
  - Auth: `Authorization: Bearer <key>` or `x-api-key`. Failure returns 401 with `WWW-Authenticate` and an `authentication_error` body. `TELA_API_KEY` is the env fallback.
  - Request body, `POST /v1/videos`: `prompt`, `refs`, `images`, `videos`, `audios`, `frames`, `size` ("WxH" or "0.92mp"), `seed` (-1 = random), `audio` (`forced`, `forced:<start>-<end>`, `generate`, `none`), `sampler`, `steps`, `cfg`, `quant`, `crf`, `pix_fmt`, `window_*`, `first_frame`, `last_frame`, `remake`, `pins`, `keyframe_until`, `mask`, and `options: ["key=value"]`. `model` is documented for images and probably applies to videos too (not confirmed).
  - Request body, `POST /v1/images/generations`: `prompt`, `model`, `size`, `seed`, `response_format`, `output_format` (png|jpeg|webp), `refs|image|images`, `options`.
  - Input passing: refs/images/videos/audios accept base64, `data:` URIs, or multipart file parts (`image`, `video`, `audio`, `ref`). Server-side local paths work only with `--allow-local-paths`. serve.md says paths can carry modifiers such as `:size` or `:w<spec>`.
  - Outputs: images as base64 or a URL; videos as an MP4 stream from `/content`.
  - Limits and constraints:
    - Content-Length is required on POST (chunked is rejected).
    - Max body is 64 MiB in `tasks/serve.md`; cli.md says `--max-body-mb` default 256. This is a conflict.
    - Per-request `options` may not set `reset`, `device`, `models`, `spill_dir`, `ram_budget`.
    - Weights stay warm between renders; `/free` unloads them (~0.5 s restore, per serve.md).
    - Per-request state resets to startup defaults.
  - Not documented in what was read: cancel of an in-flight job (DELETE only removes the job entry), whether the queue runs jobs one at a time, a full image response schema, and error shapes other than 401.
- **Source:** docs/cli.md (Serve flags, Serve endpoints, Env vars) – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md ; skills/tela/tasks/serve.md – https://github.com/sfumato-ai/tela/blob/main/skills/tela/tasks/serve.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F2 – `tela render` CLI contract: flags, `--from` replay, no general `--json`, exit codes undocumented
- **Statement:**
  - Request mapping: flags as listed in `tela --help`; `--shots @file.json` for multi-shot; `--from <file>` replays a render whose RenderSpec is embedded in the output (explicit flags override it).
  - Metadata: `--metadata embed|sidecar|none`. `embed` (default) writes the RenderSpec JSON into a PNG tEXt chunk, an MP4 comment tag, or safetensors metadata. `sidecar` writes `<out>.json`.
  - Machine-readable output: JSON is mentioned only for `tela doctor --json`, `--log-format json` (serve), and the HTTP API. No `render --json` was found. Exit codes were not found in the portions read.
  - Output naming: `-o`/`--name`; the default template is `%date:yyyy-MM-dd%_%counter%_%guide%_%prompt%_s%seed%` with tokens such as `%seed%`, `%model%`, `%w%`, `%h%`. `TELA_OUTPUT_DIR` defaults to `~/tela-output/`. Existing files are never overwritten: an explicit `-o name.png` becomes `name_00001.png` unless `TELA_OVERWRITE=1`.
  - Constraints: an image extension forces a single frame with no audio. `--frames` is rounded up to the 17k+5 pattern (20 becomes 22). Explicit sizes must be positive multiples of 32 (SKILL.md). `--steps` and `--knots` are mutually exclusive. `--seed -1` means random.
  - `tela render --request req.safetensors -o latent.safetensors` is a sampling-only path; the docs say no CLI flag currently packs a request.
  - Determinism: only `--seed` is documented. No determinism guarantee was found.
- **Source:** docs/cli.md (Subcommands, Render flags, Output naming and metadata) – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md ; SKILL.md (Core rules) – https://github.com/sfumato-ai/tela/blob/main/skills/tela/SKILL.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F3 – Models and operations
- **Statement:**
  - Families: MiniMax-H3 (Ref2VA, FL2VA, H3-Image, FastH3 Omni, pi-H3 1.5, Viggle Remake), Ideogram 4.6 dev, upscalers RelayVSR and SeedVR2 (2D/3D), Qwen3-VL text encoders. AnyFlow 2.0 appears as a distiller and preset (`anyflow2-ref2va`, `anyflow2-t2va`). No LTX was found.
  - Presets: `default.txt` is auto-loaded when neither `--checkpoint` nor `--preset` is given (Singularity INT8, Pika 6-step LoRA, Spark on). Others: `anyflow2-ref2va`, `anyflow2-t2va` (needs `--checkpoint`), `viggle-remake`, `ideogram4.6`.
  - Per operation (minimax-h3.md, serve.md):
    - Text-to-image: H3-Image (native 16.82 MP; 8 MP and above needs `--spark on`) and Ideogram 4.6.
    - Image edit / reference edit: Ideogram 4.6 (single-ref edit with "snapback", multi-ref fusion, chained edits); H3-Image i2i, canvas/mask inpaint, `--facefix`.
    - Image-to-video: FL2VA with first/last-frame keyframes (`--first-frame`, `--last-frame`).
    - Reference-to-video: Ref2VA (character swap, multi-ref, multi-video, voice cloning; `<Picture K>`, `<Video K>`, `<Audio K>`).
    - Text-to-video (with audio): supported (T2VA); full six-section prompts for speech.
    - Audio: `--audio generate` (with `<d>[Language]` dialogue tags), `forced`, `none`.
    - Multi-shot / long video: `--shots @storyboard.json`, `||` windows, `--window-*`.
    - Upscaling: RelayVSR, SeedVR2 via `--upscaler`.
    - Video-to-video edit / dub: `v2v-edit` playbook; `--dub <video>` adds audio without re-encoding the video.
  - Lip-sync: the docs never use the term. `--audio <file>[:start-end]` locks that audio window exactly and regenerates the rest. Whether a given audio file drives the mouth motion of a generated clip is not stated in what was read; `tasks/minimax-h3/` (v2v-edit, ref2v) was not read.
  - Limits: video is 24 fps (inputs resample to 24 fps). Frame counts follow 17k+5 (5, 22, 39, 56, 73, 90, 107, 124, 141, 192, 243, 362, up to 651, about 27.1 s). The default is 73 frames without video input. A maximum video resolution was not found.
  - Ideogram 4.6 limits: sides 256–8192, multiples of 16 (32 recommended), max 4096x4096, max aspect 6:1, refs share a 20,480-token budget, text capped at 2048 tokens.
- **Source:** skills/tela/models/minimax-h3.md – https://github.com/sfumato-ai/tela/blob/main/skills/tela/models/minimax-h3.md ; skills/tela/models/ideogram-4.6.md – https://github.com/sfumato-ai/tela/blob/main/skills/tela/models/ideogram-4.6.md ; README – https://github.com/sfumato-ai/tela
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. The lip-sync operation's mapping to `--audio <path>` is unconfirmed (confidence low).

### F4 – Model selection and Ideogram 4.6 invocation
- **Statement:**
  - Selection: `--checkpoint <file>` auto-detects the family. Weights resolve from `--models`, then `$TELA_MODELS` (default `~/.tela/models`), then a read-only `$COMFYUI_MODELS` fallback (`off` disables it). Explicit paths also work. Tela never auto-downloads weights.
  - Ideogram: `--checkpoint ideogram_4.6_int8_convrot.safetensors` (or BF16) finds the Qwen3-VL-8B encoder, Flux.2 VAE and tokenizer. `--preset ideogram4.6` sets 12 steps, euler, 1024x1024, INT8. The model is CFG-free: `--cfg` above 1 and `--prompt-neg` are rejected, and only `euler` works. `--snapback on|off` (default on), `--ref` for edits, `--lora`.
  - "Plato key" (`--plato-key`) swaps in smaller text encoders (README, cli.md). `--dwd-adapter` is listed in cli.md. The Ideogram guide mentions neither. No description of what `--dwd-adapter` does was found.
  - The H3-Image checkpoint is `minimax-h3-image-int4`. The checkpoint files on the target machine (`minimax_h3_fl2va_pruned_int8_convrot`, `minimax_h3_image_pruned_int8_convrot`) are not specifically described in what was read.
- **Source:** docs/cli.md (Env vars, Render flags) – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md ; ideogram-4.6.md – https://github.com/sfumato-ai/tela/blob/main/skills/tela/models/ideogram-4.6.md ; SKILL.md – https://github.com/sfumato-ai/tela/blob/main/skills/tela/SKILL.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F5 – Hardware and performance
- **Statement:**
  - GPUs: NVIDIA RTX 20/30/40/50, RTX PRO 6000 and DGX Spark. Turing (sm_75) needs a source build, but the v0.5.20 release notes list Turing support (apparent conflict). A100 (sm_80) is not supported. The installer builds target sm_86/89/120.
  - OS: Linux x86_64 and Windows prebuilt. macOS and WSL2 are not mentioned in what was read.
  - CUDA: v0.5.20 recommends the cu134 build (driver CUDA 13.0+, R580+). The cu128 build is the fallback (R570+). The skill says CUDA 12.8+ and ffmpeg/ffprobe are required.
  - VRAM: streaming mode runs the full stack in about 3 GB VRAM and 8 GiB host RAM (`--vram-budget`, `--ram-budget`). Per-model VRAM requirements are not stated.
  - Quantization: INT8 (default), INT4/W4A8, NVFP4 (Blackwell only). Disk sizes: Ref2VA INT4 ~11.8 GB, INT8 ~21 GB; Qwen3-VL-32B INT4 ~14.7 GB, INT8 ~27.1 GB; Ideogram INT8 DiT 9.0 GB, text encoder 8.8 GB.
  - Timing: the only figure is about 2.2 s of DiT time for Ideogram 1024x1024 on an RTX 4090. Video timings were not found.
- **Source:** README – https://github.com/sfumato-ai/tela ; releases page – https://github.com/sfumato-ai/tela/releases ; model guides under https://github.com/sfumato-ai/tela/tree/main/skills/tela/models
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F6 – Licences
- **Statement:**
  - Tela: BUSL-1.1 (Licensor: ScrapeGraphAI Inc. d/b/a Sfumato AI). The Additional Use Grant allows production use for individuals (personal or non-commercial use), accredited academic or non-profit institutions, and sole proprietors or entities with "Total Finances" under USD 1M (highest of revenue, cumulative external funding, or annual operating budget, consolidated across affiliates). There is a 60-day grace period after reaching 1M. Excluded: production use for third parties at or above 1M, white-label or managed hosting, and a competing general-purpose hosted inference API. Embedding it as an internal component of your own end-user product is permitted under the eligibility terms. Change Date is 2030-12-07 and the Change License is Apache-2.0. Third-party model weights are excluded and keep their own licences. The licence changed to BSL-1.1 with a CLA gate in v0.5.2.
  - Ideogram 4.6 dev weights (HF `ideogram-ai/Ideogram-4.6-dev-Comfy`, gated): "Ideogram 4.6 Non-Commercial" licence (`ideogram-4-6-non-commercial`). Non-commercial use is allowed; commercial use only if total annual revenue including affiliates is under USD 1M; offering it as an API or hosting service needs a separate agreement. Accepting the licence on Hugging Face and logging in is required to download.
  - MiniMax H3 weights: the official model card and licence text were not read. Only third-party and mirror sources were found. They report a "MiniMax H3 Community License", with a territory clause about the EU, UK, South Korea and US. Correction 2026-12-16 (ST-210): the licence text (huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/LICENSE, read that day) grants use worldwide *excluding* the EU, the UK, South Korea and the US ("Excluded Territories"); there a licence is on request. A formal licence can reportedly be applied for from a QA document in the official repo `MiniMaxAI/MiniMax-H3`. This part is Tier 3 and unverified. The Tela-linked Comfy-Org repo card was not confirmed.
  - AnyFlow 2.0 weights are described as Apache-2.0.
  - Redistributing presets: no statement found.
- **Source:** LICENSE – https://github.com/sfumato-ai/tela/blob/main/LICENSE ; https://huggingface.co/ideogram-ai/Ideogram-4.6-dev-Comfy ; Tier 3: https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/QA-about-License.md and https://rits.shanghai.nyu.edu/ai/minimax-ships-h3-weights-with-the-us-and-eu-excluded/
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. Confidence is high for Tela and Ideogram (tier 1/2) and low for MiniMax (tier 3).

### F7 – The agent skill `skills/tela/SKILL.md`
- **Statement:**
  - Files seen: `SKILL.md`, `models/` (`minimax-h3.md`, `ideogram-4.6.md`), `tasks/` (`image-edit.md`, `upscale.md`, `low-vram-ram.md`, `serve.md`, `quantize.md`, `minimax-h3/` with t2i, i2i, t2v, i2v, ref2v, v2v-edit, long-video, refmod). It also mentions `presets/default.txt` and `tools/calibrate_plato_key.py`. The directory listing may be incomplete.
  - Rules: read the model guide and the task playbook before composing a command or prompt. Run `tela doctor` first on an unfamiliar machine. Keep the terminal HUD and preview on. Default to INT8; use 4-bit only on request. Match LoRA mode to checkpoint precision. Sizes are positive multiples of 32. Image extensions force a single frame with no audio. Existing outputs auto-increment. `--steps` and `--knots` are mutually exclusive. No auto-download of weights. Verify the install with `tela --version` and `tela doctor --json`.
  - The skill states no licence of its own, and no guidance on installing it into `.claude/skills/` was found. The repo has `AGENTS.md` and an agent-skill concept.
- **Source:** https://github.com/sfumato-ai/tela/blob/main/skills/tela/SKILL.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F8 – Stability signals
- **Statement:**
  - The README calls the project beta, "workable" but not stable until v1.0.0.
  - Releases (all 2026): v0.5.2 (7 Dec, licence change to BSL-1.1 with CLA), v0.5.16–0.5.20 (8–12 Dec). That is roughly 10+ tags in a week, a very fast cadence.
  - v0.5.20 renamed the C++ namespace `h3::` to `tela::` (`include/h3` to `include/tela`). It is not labelled breaking.
  - v0.5.19 redesigned LoRA handling and added `--api-key` on serve routes. v0.5.17 moved files.
  - "abi v5" is not explained in any page read. It may refer to a plugin/native ABI (the C++ ABI or the ComfyUI node ABI), but this is a guess and is unconfirmed.
  - Open issues were not checked.
- **Source:** https://github.com/sfumato-ai/tela/releases ; README – https://github.com/sfumato-ai/tela
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F9 – Overlap and coexistence with ComfyUI
- **Statement:**
  - Tela reads `$COMFYUI_MODELS` as a read-only fallback model root.
  - The repo ships thin ComfyUI nodes (`TelaImageRender`, `TelaVideoRender`, Python stdlib only) that call `tela serve`. A native `ComfyUI-Tela` loader is listed as "Coming soon."
  - Running both on one GPU: not documented. Tela's `--vram-budget` and streaming (about 3 GB) and `POST /free` exist, but no statement about sharing a GPU with ComfyUI was found.
- **Source:** README – https://github.com/sfumato-ai/tela ; docs/cli.md (Env vars) – https://github.com/sfumato-ai/tela/blob/main/docs/cli.md ; https://github.com/sfumato-ai/tela/blob/main/comfyui/README.md (referenced, not read)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

Method note for F10–F17 (second run, 2026-12-14): the fetcher is a summarising one, not byte-exact. Treat exact flag
and field strings as medium confidence unless a second source agrees. `docs/cli.md` is ~109k characters; the fetcher
covered 0–100000 in detail and the tail once. The README is 158k characters; both halves were read through the
summariser. Hugging Face file lists come from `huggingface.co/api/models/...` (exact).

### F10 – Weights are never downloaded by tela; install is manual `huggingface-cli download ... --local-dir "$TELA_MODELS"`
- **Statement:**
  - SKILL.md: "`tela` never auto-downloads weights". `install.sh` fetches only `tela-linux-x86_64-<variant>.tar.gz` and runs `tela doctor`; it does not fetch weights.
  - Installer flags: `--cuda cu134|cu128`, env `TELA_CUDA`, `TELA_VERSION` (default `latest`), `TELA_INSTALL_DIR` (default `~/.local`). Subcommands: `render`, `refmod`, `serve`, `doctor`, `quantize`. No download/install/models subcommand.
  - Folder setup (README): `export TELA_MODELS="${TELA_MODELS:-$HOME/.tela/models}"; mkdir -p "$TELA_MODELS"/{diffusion_models,text_encoders,vae,loras,refmods}`.
  - Folders SKILL.md names: `diffusion_models/`, `text_encoders/`, `vae/`, `loras/`, `model_patches/` (controlnet), `refmods/`, `plato_keys/`. cli.md also names `dials/` (dials) and upscale.md names `latent_upscale_models/`. **There is no `upscale_models/` folder**: upscaler checkpoints and VAEs are "auto-discovered" in `$TELA_MODELS`/`$COMFYUI_MODELS` (VAEs under `vae/`).
  - README INT8 default set (verbatim shape):
    `huggingface-cli download Comfy-Org/MiniMax-H3 text_encoders/qwen3vl_32b_minimax_h3_int8_convrot.safetensors vae/minimax_h3_video_vae_int8_convrot.safetensors vae/minimax_h3_audio_vae_fp32.safetensors diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors loras/minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors --local-dir "$TELA_MODELS"`
    then `huggingface-cli download Comfy-Org/MiniMax-H3-Image diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors --local-dir "$TELA_MODELS"` and `huggingface-cli download ostris/ostris_h3_image_vae ostris_h3_image_vae_fp16.safetensors --local-dir "$TELA_MODELS/vae"`.
  - Optional universal 4-bit: `huggingface-cli download sfumato-ai/MiniMax-H3-INT4 text_encoders/qwen3vl_32b_minimax_h3_int4.safetensors dit/minimax-h3-ref2va-int4.safetensors dit/minimax-h3-fl2va-int4.safetensors dit/minimax-h3-image-int4.safetensors --local-dir /tmp/h3-int4`, then `mv` `text_encoders/*` to `$TELA_MODELS/text_encoders/` and `dit/*` to `$TELA_MODELS/diffusion_models/` (INT4 files sit in a `dit/` folder in the repo, so the `mv` step is required). Blackwell NVFP4 equivalent: repo `sfumato-ai/MiniMax-H3-NVFP4`, files `dit/minimax-h3-{ref2va,fl2va,image}-nvfp4.safetensors`, plus encoder `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` from `Comfy-Org/MiniMax-H3`.
  - Ideogram (gated): `huggingface-cli login`, accept the licence, then `huggingface-cli download ideogram-ai/Ideogram-4.6-dev-Comfy diffusion_models/ideogram_4.6_int8_convrot.safetensors text_encoders/qwen3vl_8b_int8_convrot.safetensors vae/flux2-vae.safetensors --local-dir "$TELA_MODELS"`; BF16 DiT is `diffusion_models/ideogram_4.6_bf16.safetensors`. HF API: `gated:"auto"`, licence `ideogram-4-6-non-commercial`, total 56.2 GB. The repo also holds `loras/qwen3vl_8b_ideogram_4.6_magic_prompt_lora_bf16.safetensors`, which no tela doc read mentions.
  - Resolution: bare filenames resolve through `--models` (strict single root, no ComfyUI fallback), then `$TELA_MODELS` (only write target), then read-only `$COMFYUI_MODELS` (`off`/`none` disables), or explicit paths. Presets are `key=value` files (`checkpoint=`, `lora=`, `knots=`, `spark=`, or CLI-style lines); they reference weights by bare name.
  - Preset location: the README, `install.sh` and cli.md say nothing. The source files are at `native/presets/<name>.txt` on GitHub (confirmed by raw fetch of `default.txt`, `ideogram4.6.txt`). The root `presets/` path 404s. Where presets sit after install is not documented.
  - `tela doctor`: "Inspect GPU, `sm_arch`, 6 to 24 GB residency plan, model paths, cache, and `ffmpeg`"; `--json`, `--device N`, `--models dir`. Verified existence of `spill.dir`, `spill.writable`, `spill.free_bytes` and a `codec_gazer=ok` line. The string `missing_components` appears nowhere in the README, cli.md, SKILL.md or install.sh text read.
- **Source:** README (Quick install / Models) – https://raw.githubusercontent.com/sfumato-ai/tela/main/README.md ; skills/tela/SKILL.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/SKILL.md ; skills/tela/models/ideogram-4.6.md ; install.sh – https://raw.githubusercontent.com/sfumato-ai/tela/main/install.sh ; HF API – https://huggingface.co/api/models/ideogram-ai/Ideogram-4.6-dev-Comfy ; https://huggingface.co/api/models/sfumato-ai/MiniMax-H3-INT4 ; native/presets/default.txt
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. The HF file lists are tier 1 and high confidence.

### F11 – Recommended set: playbooks name INT4 `sfumato-ai` files, the README default is INT8 `Comfy-Org` files; no 16 GB tier is documented
- **Statement:**
  - README default set is INT8 (F10). Default preset (`native/presets/default.txt`): `checkpoint=Minimax-h3_Singularity_ref2va_Pruned_v1.3_int8.safetensors`, `lora=pika_h3_flex_ref2va_v1_bf16.safetensors:1`, `knots=1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0`, `spark=on`. Singularity v1.3 is 21.0 GB (README). No repo id for it was found in the README; where to fetch it is a gap.
  - minimax-h3.md: universal 11.8 GB INT4/W4A8 set (sm_86/89/120/121) covers Ref2VA, FL2VA, H3-Image and both Viggle Remake variants; 12.83 GB NVFP4 (Blackwell only); 21 GB INT8 "oracle". Encoder 14.73 GB INT4 / 15.69 GB NVFP4-AWQ / 27.14 GB INT8. ControlNet 4.3 GB INT8 in `model_patches/`.
  - Per task (playbook-named files):
    - T2I: `minimax-h3-image-int4.safetensors` (native 16.82 MP), or Ref2VA INT4 + Pika LoRA for a 2 MP draft; image VAE `ostris_h3_image_vae_fp16.safetensors` (fallback `minimax_h3_image_vae_fp16.safetensors` from `Comfy-Org/MiniMax-H3-Image` `vae/`). Alt: Ideogram 4.6 INT8.
    - Image edit: Ideogram `ideogram_4.6_int8_convrot.safetensors` with `--quant dit=int8 --quant text=int8`; mask inpaint/facefix via H3 Ref2VA + Pika LoRA.
    - T2V: `minimax-h3-fl2va-int4.safetensors` (25-step euler) or 8-step LightX2V LoRA on INT8 FL2VA, or `--preset anyflow2-t2va`, or FastH3 Omni `fasth3_omniref_8step_pruned_int8_convrot.safetensors`.
    - I2V/FL2V: `minimax_h3_fl2va_pruned_int8_convrot.safetensors` (21 GB) or `minimax-h3-fl2va-int4.safetensors` (11.8 GB) + LightX2V 8-step LoRA.
    - Ref2V: `minimax-h3-ref2va-int4.safetensors` + `pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch` (or `--preset anyflow2-ref2va`, 4-step).
    - V2V remake: `viggle-remake-swap-int4.safetensors` / `viggle-remake-edit-int4.safetensors` (repo `sfumato-ai/Viggle-Remake-INT4`, 23.6 GB total, licence `minimax-h3-community-license`, not gated; calibration files also in repo).
    - Long video: INT8 FL2VA + turbo LoRA `:fold` for `--extend`; INT4 FL2VA/Ref2VA for windows.
    - Upscale: `relayvsr` (default fast pick) = `relayvsr_x2_lightx2v_int8_convrot.safetensors` + `relayvsr_flash_vae_x2_fp32.safetensors` (repo `Comfy-Org/RelayVSR`, Apache-2.0, not gated, 10.58 GB for x2+x4; x4 files `relayvsr_x4_int8_convrot.safetensors`, `relayvsr_flash_vae_x4_fp32.safetensors`). SeedVR2: `seedvr2_3b_int8_convrot.safetensors` / `seedvr2_7b_sharp_fp16.safetensors` + `seedvr2_ema_vae_fp16.safetensors`; the tela docs give no repo id; `Comfy-Org/SeedVR2` (`diffusion_models/`, `vae/`) is the Tier 3 hit and was not verified.
  - 16 GB: `low-vram-ram.md` has tiers 3 GB/8 GiB, 6 GB/12 GiB and 24 GB reference; for 16 GB it only lists `--vram-budget 16gb` as a valid value, "Not specified" for checkpoint, and has no 48 GB RAM row. Ampere/Ada quant advice: `dit=w4a8` or `int8`; INT4 text encoder is faster and writes ~10 GB less to NVMe. The README's only 16 GB mention is a ControlNet case with `--vram-budget 13.5gb`. There is no documented answer to "what should a 16 GB card install", so none is stated here. INT8 DiT is ~21 GB and per low-vram-ram.md streams non-resident blocks on 24 GB cards.
  - Licences: Comfy-Org/MiniMax-H3 `minimax-h3-community-license-agreement`, not gated; sfumato-ai INT4 `minimax-h3-and-h3-image-community-licenses`, not gated; Comfy-Org/MiniMax-H3-Image `minimax-h3-image-community-license-agreement`; AnyFlow2 Apache-2.0; Ideogram non-commercial, gated.
- **Source:** minimax-h3.md, low-vram-ram.md, upscale.md, tasks/minimax-h3/*.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/ ; HF API pages of the repos named in the statement
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. Fact: the target machine's default preset names Singularity and `pika_h3_flex_ref2va_v1_bf16.safetensors`, neither installed.

### F12 – Audio-driven lip-sync: documented via `--audio forced` + Ref2VA, with a prompt form; not as a standalone feature
- **Statement:**
  - `--audio <forced|generate|none|path>[:<start>-<end>]`, e.g. `voice.wav:400ms-2800ms`; the locked range is "kept sample-exact", the rest (ambience/SFX) is regenerated. `generate` is the default without guide audio; "defaults to `generate` on FL2VA".
  - minimax-h3.md (decisive): "With `--audio forced`, don't write (S1) or `<d>` tags. Say that the subject lip-syncs `<Audio 1>`." (paraphrase by the fetcher; wording to be confirmed in the raw file). For generated speech: exact words in `<d>[Language] ...</d>` with a speaker ID like (S1), ~2-3 words/s.
  - ref2v.md: `--ref /abs/voice.wav` or `--audio /abs/voice.wav` supplies an external voice; "high-res swaps up to 1+ MP with tight close-up lip-sync" is a Ref2VA use case. `forced` "copies guide audio verbatim", fails fast on silent guides. Multi-speaker mode takes up to 16 discrete voice tracks bound as `<Audio 1..N>`; multi-video fusion switches to `generate`.
  - No documented command shape for "image + speech file -> mouth follows file" exists as a recipe. i2v.md has the talking head only with `--audio generate` (Ref2VA + face ref). The README never uses "lip-sync" and has no voice-cloning section.
  - `--dub <video|off>`: new soundtrack for an existing video, `-c:v copy`, video latents locked, defaults to `--audio generate`; rejects `--canvas`, `--mask`, `--facefix`, `--denoise<1`, `--extend`, full `--audio forced`; partial `--audio <path>:START-END` allowed. `--extend <clip>[:<frames>][:at=<idx>][:no-audio][:soft]` continues video and audio. `--canvas` clip audio is preserved automatically; "explicit `--audio <file>` on a silent video fails fast".
  - Over HTTP: `audio` field takes `forced`, `forced:<start>-<end>`, `generate`, `none`; `audios` array carries audio files (serve.md). Whether a path-valued `audio` works over HTTP is not stated.
  - Checkpoint: audio needs an audio-capable checkpoint (Ref2VA/FL2VA) plus `minimax_h3_audio_vae_fp32.safetensors` (present on the target).
- **Source:** minimax-h3.md; tasks/minimax-h3/ref2v.md, v2v-edit.md, i2v.md, long-video.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/ ; docs/cli.md (`--audio`, `--dub`, `--extend`) – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none. Resolves F3's open point: the lip-sync phrase is documented, tied to `<Audio N>` and `--audio forced` / audio refs. Confidence is low for the exact lip-sync wording (relayed by a summariser). Behaviour on the installed checkpoints is untested.

### F13 – Playbooks (all in `skills/tela/tasks/`)
- **Statement:** Folder holds `image-edit.md`, `upscale.md`, `low-vram-ram.md`, `serve.md`, `quantize.md`, `minimax-h3/{t2i,i2i,t2v,i2v,ref2v,v2v-edit,long-video,refmod}.md`. Serve equivalent is documented only for `serve.md` itself.
  - `t2i`: `tela render --checkpoint minimax-h3-image-int4.safetensors --spark on --size 4736x3552 --seed N --prompt "..." -o x.png`. Limits: single frame, sizes multiples of 32, keep `--image-vae auto`, `--spark on` at 8 MP+, video ckpts need `--frames 1`.
  - `i2i`: `--canvas photo.png --mask mask.png:grow=8:feather=12 --denoise 0.85 --frames 1` (Ref2VA INT4 + Pika `:branch`); `--facefix` needs canvas+mask; mask reads RGB luminance (white=edit), alpha ignored; `--mask` and `--denoise<1` need `--canvas`.
  - `t2v`: five modes (25-step base, 8-step turbo, `--preset anyflow2-t2va --checkpoint <f>`, pi-H3 `--sampler piflow --dwd-adapter`, FastH3 Omni). Defaults 0.92 MP; frames 17k+5; never `lcm` 6-step with `--lora none`.
  - `i2v`: FL2VA `--first-frame/--last-frame` (+ 8-step LoRA `--shift 6/3`); same file twice = loop; cannot combine with raw `--ref`/`--pins`; `--frames` >= 5.
  - `ref2v`: `tela render --checkpoint minimax-h3-ref2va-int4.safetensors --spark on --ref-cache auto --lora pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch --sampler lcm --knots 1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0 --cfg 1.0 --ref sheet.png:0.92mp --ref guide.mp4 --audio forced -o swap.mp4`; Viggle Remake: `--preset viggle-remake --checkpoint viggle-remake-swap-int4.safetensors --ref source.mp4 --ref sheet.png --frames 90`; `--pins none,0`; batch `--guides file -o dir/`.
  - `v2v-edit`: remake edit, localized inpaint, `--facefix`, `--dub` (see F12).
  - `long-video`: single pass up to 651 frames (27.1 s); windows `--window-frames 124 --window-overlap 22 --window-blend warmup:4:5|pin|average --window-rope local`; `--shots @storyboard.json` (shot keys `prompt, prompt_neg, frames|seconds, seed, cfg, refmod, ref, first_frame, last_frame, chain`; hard audio cuts); `--extend`.
  - `refmod`: `tela refmod --ref face.png:1mp --concept character --retention fully_preserved -o hero`; render with `--refmod hero:1.0:1` (see F15).
  - `image-edit` (Ideogram): `--checkpoint ideogram_4.6_int8_convrot.safetensors --quant dit=int8 --quant text=int8 --ref portrait.png --snapback on --steps 12`; do not use `--preset ideogram4.6` for edits (pins 1024x1024); replay `tela render --from edit.png`. Serve: not documented.
  - `upscale`: `tela render -i clip.mp4 --upscaler relayvsr -o clip_2x.mp4` (no `--checkpoint`/`--prompt`); modifiers `:x2 :quant= :vae= :detail= :interval= :color-fix= :tile= :batch= :overlap=`; `--latent-upscaler minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors:6+2:size=1920x1088` (2-4x cost, folder `latent_upscale_models/`, no repo id found). HTTP accepts only bare names or aliases for `upscaler`, not paths.
  - `low-vram-ram`: `--vram-budget`, `--ram-budget`, `--spill-dir` (NVMe, 20-30 GB), `--gpu-limit`, `--step-cache tea`.
  - `quantize`: `tela quantize --format int4|nvfp4 --in <ckpt> [--lora f:strength] [--act-scales] [--hessians] [--hadamard]`; not needed when the INT4 repos are downloaded.
  - `minimax-h3.md` adds ControlNet: `--controlnet <file in model_patches/> --control <img|video>` (depth, pose, canny; INT8/BF16 video ckpts; incompatible with `--step-cache`, `--ref-cache`, `--window-frames`, `--canvas`, `--ref-tokens pcrg`, `:ref` LoRAs). Example weight `minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors` (Comfy-Org/MiniMax-H3 `model_patches/` holds `minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors`).
- **Source:** raw files under https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F14 – `tela serve` open points (serve.md, cli.md, comfyui/README.md)
- **Statement:**
  - Model selection: `model` (checkpoint file name) is documented only for `/v1/images/generations`; startup `--checkpoint` is the default. No per-request `model` is documented for `/v1/videos`. Startup `--sampler/--knots` and LoRA carry over across same-family `model` switches unless overridden. Switch cost beyond "~0.5 s restore after `/free`" is not quantified. `/v1/models` lists checkpoints in `$TELA_MODELS/diffusion_models/`. The ComfyUI example starts serve with `--checkpoint --quant --lora --port`.
  - Image response schema: not specified (`b64_json` default; `url` returns a path to `GET /v1/images/{id}/content`; `output_format` png|jpeg|webp).
  - Errors: 401 `{"error":{"type":"authentication_error","code":"invalid_api_key",...}}` + `WWW-Authenticate: Bearer`; 503 + `Retry-After: 5` when the video queue is full; `/readyz` 503 + `Retry-After: 2`. Missing Content-Length is rejected (status not stated). Nothing else documented.
  - Serial jobs and cancel: not covered. `DELETE /v1/videos/{id}` removes queued/completed/failed jobs and the temp mp4; running-job cancel not described. Up to 64 video jobs retained.
  - `options` keys documented: `lora=none`, `lora=<file>:<w>:branch` (put `lora=none` first to replace), `canvas=<path>`, `mask=<path>` (+`:invert`, `:grow=N`, `:feather=N`), `denoise=`, `refmod=...` (format not detailed). Forbidden per request: `reset`, `device`, `models`, `spill_dir`, `ram_budget`. `--spill-dir` is rejected over HTTP under the `host_path` policy.
  - `/v1/videos` fields: `prompt, refs, images, videos, audios, frames, size, seed, audio, sampler, steps, cfg, quant, crf, pix_fmt, window_*, first_frame, last_frame, remake, pins, keyframe_until, mask, options`. `refs` are local paths (with `:size`, `:w<spec>` modifiers; paths need `--allow-local-paths`), base64 or `data:` URIs. `mask` sets inpaint only if `canvas=` is in `options`, else `ref_mask=`. Two or more `videos` default `audio` to `generate`.
  - cli.md says JSON accepts `"dial"` or `"dials"` array. Not described in serve.md.
  - Not exposed or not documented over HTTP: `shots`, `refmod` (syntax), `dial`, `controlnet`, `extend`, `dub`, `latent-upscaler`, `facefix`. `upscaler`: bare names/aliases only. Image edits: `POST /v1/images/edits` multipart `image, image[], ref, ref[], mask` or JSON; `/v1/videos` multipart `image, video (repeatable), audio, ref, options`.
  - Body size: serve.md 64 MiB; cli.md `--max-body-mb` default 256 (conflict stands). Content-Length required on every POST except `/free`.
- **Source:** https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/serve.md ; docs/cli.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md ; comfyui/README.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/comfyui/README.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F15 – RefMods (and dials)
- **Statement:**
  - RefMod: small `.safetensors` of pre-encoded latent tokens of an image, video or audio reference (`docs/refmod.md`); no training; DiT unchanged. Build: `tela refmod --ref art.png:1.0mp --name "..." --concept character -o la_dama_1mp`; bundle v5 = 2-256 `--ref` items incl. audio (`--dtype f16`). Build loads only the VAEs (`minimax_h3_video_vae_int8_convrot.safetensors`, `minimax_h3_audio_vae_fp32.safetensors`), under 4 GB VRAM, no DiT/encoder. Bare `-o name` writes `$TELA_MODELS/refmods/<name>.safetensors`; bare `--refmod name` searches `$TELA_MODELS/refmods/` then `$COMFYUI_MODELS/refmods/`; ComfyUI-MiniMaxH3Mod files work unchanged.
  - Use: `--refmod <name|path>[:strength[:copies]]` (strength 0..1, copies 1..10, repeatable), also in `--shots` per shot (`"refmod"`, `"none"` clears). Bake flags: `--mask`, `--retention 0..1|fully_preserved(1.0)|partially_preserved(0.7)|attribute_transfer(0.4)|weak_reference(0.15)`, `--max-seconds` (30), `--description`, `--dtype f32|f16|bf16`. Supported: MiniMax-H3 (Ref2VA) and `--preset viggle-remake` (visual v4 recommended; audio bundles skipped when audio is off).
  - Dials are a different thing: cli.md "Training-free steering vector (models with `supports_dials`; bare names resolve in `$TELA_MODELS/dials/`", `--dial <name|path>[:strength[:hold]]`, `--dial none` clears, `:hold` orthogonalizes other dials. No dial download source, build command or model list was found in what was read.
  - Serve: `refmod.md` says nothing about serve; serve.md names only `options` `refmod=` with no format; `/v1/models` capability list includes `dials`.
- **Source:** https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/refmod.md ; tasks/minimax-h3/refmod.md ; docs/cli.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F16 – Tool requirements
- **Statement:**
  - README: prebuilt releases "require `ffmpeg` and `ffprobe` on your `PATH`" (paraphrase); SKILL.md lists `ffmpeg` plus `ffprobe`, CUDA 12.8+; `TELA_FFMPEG`, `TELA_FFPROBE` env override lookup; `H3_CODEC_FFMPEG` points to a pinned FFmpeg 7.0.2 for codec features. `.mp4` output encodes with `libx264` (`--crf 16`, `yuv420p`); metadata is written via the mp4 container; doctor checks ffmpeg. Which commands fail without ffmpeg (PNG-only runs?) is not stated.
  - CUDA variants: `cu134` (driver CUDA 13.0+), `cu128` (12.8+); installer auto-picks via `nvidia-smi`, default `cu128`. Linux x86_64 only for `install.sh`; ARM64 builds from source; Windows via `install.ps1`.
  - WSL2: not mentioned in the README, cli.md, install.sh or SKILL.md. The installer only checks `uname -s` = Linux.
  - Upgrade command: none documented beyond re-running the installer (`TELA_VERSION`).
  - Presets: see F10.
- **Source:** README – https://raw.githubusercontent.com/sfumato-ai/tela/main/README.md ; install.sh – https://raw.githubusercontent.com/sfumato-ai/tela/main/install.sh ; SKILL.md ; docs/cli.md (Env vars)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F17 – Runtime capability detection
- **Statement:** Documented: `GET /health` (version, GPU, VRAM, queue counts), `/readyz`, `GET /v1/models` and `/v1/models/{id}` (installed checkpoints from `diffusion_models/`), `tela doctor --json` (fields confirmed only: `spill.dir/writable/free_bytes`). The capability flags (`audio, controlnet, dials, image, video`) are not described in any doc read; cli.md says models without `supports_controlnet`/`supports_dials` reject the flag upfront. Per-upscaler/refmod/remake capability is not exposed in documentation.
- **Source:** docs/cli.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md ; serve.md ; SKILL.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** none

Method note for F18–F24 (third run, 2026-12-14): the fetch tool runs a summariser, so field and flag names below are
as relayed by that tool, not read line by line. The tool also capped quotes. `docs/cli.md` is about 111k characters;
it was read in two parts, but the Serve section was relayed in condensed form. `skills/tela/tasks/serve.md` was
fetched twice with different prompts and the two answers agreed. A caller who needs byte-exact names should re-read
the raw files.

### F18 – POST /v1/videos: media fields, first/last frame, mask, and which things exist only as options
- **Statement:**
  - JSON arrays `"refs"`, `"images"`, `"videos"` and `"audios"` take local paths (with `:size` and `:w<spec>` suffixes), raw base64, or `data:` URIs. Local paths work only with `--allow-local-paths` (F23).
  - "Structured refs" (PR #325) are ref objects with `"data"`, `"size"`, `"window"` and `"prompt_only"`. `docs/cli.md` says `POST /v1/videos` accepts structured `refs[]`. The ComfyUI README says `TelaRefs` supports image tensors with `size`/`window`/`prompt_only`, plus video file paths, audio waveforms and `refmod` bundles.
  - Requests with 2 or more videos default `"audio"` to `"generate"`.
  - Other JSON fields: `"frames"`, `"size"`, `"seed"` (`-1` is random), `"audio"`, `"sampler"`, `"steps"`, `"cfg"`, `"quant"`, `"crf"` (0..51), `"pix_fmt"`, `"window_frames"`, `"window_overlap"`, `"window_blend"`, `"window_rope"`, `"first_frame"`, `"last_frame"`, `"remake"`, `"pins"`, `"keyframe_until"`, `"options"`.
  - `"first_frame"` and `"last_frame"` are top-level fields. The value format (path, base64 or object) is not stated in what I read.
  - `"remake"` is a top-level field. `"facefix"` is not listed as a top-level JSON field.
  - Multipart: repeatable `image=@`, `video=@`, `audio=@`, `ref=@`, plus `options=key=value`.
  - Top-level `mask` and `inpaint_mask` both route to inpaint `mask=`. Sending both is rejected. The modifiers `mask_invert`, `mask_grow` and `mask_feather` (0..256) are documented for `/v1/images/edits`. `docs/cli.md` says `/v1/videos` takes "top-level mask or inpaint_mask with modifiers".
  - `"options"` is an array of `"key=value"` strings. Keys shown in serve.md: `canvas=...`, `mask=...:feather=12`, `denoise=0.8`, `refmod=...`, `lora=none`. The canvas (source clip to edit) is therefore documented only as `options: ["canvas=<path>"]`.
  - `facefix=`, `extend=`, `dub=`, `controlnet=`, `control=` and `upscaler=` are not mentioned as options or fields in serve.md (see F19 to F21).
  - Per-request `options` keys `reset`, `device`, `models`, `spill_dir` and `ram_budget` are startup-only.
  - `Content-Length` is required on every POST except `/free`. Chunked encoding is rejected.
- **Source:** tela skills/tela/tasks/serve.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/serve.md (POST /v1/videos, options); docs/cli.md (Serve endpoints); comfyui/README.md (TelaRefs, TelaInpaint)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F19 – ControlNet: control media is passed in, not preprocessed by Tela (as documented)
- **Statement:**
  - CLI: `--controlnet <file>[:strength[:start[:end]]]` with defaults `1.0:0.0:1.0`. Bare names resolve in `model_patches/`. `off` and `none` clear it. It requires `--control <image|video>`.
  - minimax-h3.md says the control input is `--control <depth|pose|canny.mp4|img.png>`, "automatically fit_cover-cropped and last-frame-clamped to --frames".
  - The guide does not describe extracting depth, pose or canny maps from a normal video. The documented examples pass a ready-made map (`--control /abs/depth.mp4`). Preprocessing by Tela is not documented in what was read.
  - Union model: `minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot.safetensors` (4.3 GB INT8, in `model_patches/`). It covers Depth, Pose and Canny.
  - How the control type is selected is not documented. No flag was found. The type appears to follow the content of the control media (inference, not stated).
  - Supported on MiniMax-H3 video checkpoints in INT8 or BF16. Image-only H3 checkpoints and non-ControlNet families are rejected. The guide uses `--quant dit=int8 --quant text=int8`.
  - Incompatible with `--step-cache`, `--reuse-blocks`, `--ref-cache`, `--window-frames`, `--canvas`, `--ref-tokens pcrg`, and `:ref` LoRAs. `--dub` also rejects it.
  - Streams down to `--vram-budget 6gb --ram-budget 16gb` with a 0.00 MiB leak (guide's claim).
  - Over HTTP: not documented in serve.md or cli.md. The ComfyUI README does not mention controlnet. Gap.
- **Source:** skills/tela/models/minimax-h3.md (ControlNet) – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/models/minimax-h3.md ; docs/cli.md (--controlnet, --control)
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F20 – --extend and --dub (CLI only in the docs read; no HTTP field documented)
- **Statement:**
  - `--extend <path>[:<frames>][:at=<idx>][:no-audio][:soft]`:
    - Repeatable. By default it locks the clip's video and audio at frame 0. `off` and `none` clear it.
    - An omitted `--size` inherits the clip's geometry (PR #369).
    - Requires video generation (`--frames >= 5`).
    - Rejects `--dub` and overlapping mask-bridge spans.
    - Rejects the default locked mode combined with `--canvas`; `:soft` is the way around that.
    - Windowed rendering rejects `--cfg > 1.0`, `--dwd-adapter`, active `--keyframe-until > 0`, guide videos combined with `--ref-tokens codec` or `pcrg` or with `--ref-mask`, and multistep samplers with `--window-blend average` or `warmup`.
    - The example uses `minimax_h3_fl2va_pruned_int8_convrot.safetensors`. No supported-checkpoint list and no max-frames limit were found.
  - `--dub <video|off>`:
    - Locks 100% of the source video latents (`mask_video = 0`), defaults to `--audio generate`, skips video decode, and remuxes the original stream with `-c:v copy`. Audio-only outputs such as `.wav` are written directly.
    - The video must have at least 5 frames. Partial `--audio <path>:START-END` is allowed.
    - Rejects `--canvas`, `--mask`, `--facefix`, `--denoise < 1.0`, `--extend`, `--controlnet`, `--upscaler`, `--latent-upscaler`, `--shots`, `--frames 1` and `--audio none`.
  - HTTP: no `extend` or `dub` field or option key appears in serve.md. The ComfyUI README does not mention either. Not documented in what was read.
  - minimax-h3.md does not use the word "dub". Lip-sync is described via `--audio forced` and prompt wording.
- **Source:** docs/cli.md (Render flags); skills/tela/tasks/minimax-h3/long-video.md and v2v-edit.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/skills/tela/tasks/minimax-h3/v2v-edit.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F21 – Canvas, mask, facefix, remake (CLI semantics) and upscaler over HTTP
- **Statement:**
  - `--canvas <path|off>` is the base image or video for localized inpainting or partial re-denoising. Canvas and mask videos resample to 24 fps.
  - `--mask <path>[:invert|:grow=<px>|:feather=<px>]`: white regenerates, black locks, gray feathers. It requires `--canvas`. Modifiers run in the order invert, grow, feather.
  - `--facefix [on|off]` defaults to off. It requires both `--canvas` and `--mask`. It rejects `--first-frame`, `--last-frame` and `--pins`, and it cannot combine with `--dub`.
  - `--remake <on|off>` defaults to off, or on in the `viggle-remake` preset. It requires an explicit `--checkpoint`. In v2v-edit.md the source clip is passed as `--ref /abs/edit_source.mp4` plus edited keyframes as `--ref ...png`, with `--pins 12,190`.
  - `--upscaler` is one flag for RelayVSR and SeedVR2. It takes the aliases `relayvsr`, `seedvr2`, `seedvr2-7b`, bare filenames, or full paths. The default is `x2` with INT8-ConvRot. Modifiers: `:x<scale>`, `:vae=`, `:quant=auto|int8|bf16`, `:seed=`.
  - Upscaling an existing clip over HTTP (field, endpoint, prompt requirement, allowed modifiers): not documented in serve.md or the ComfyUI README. Gap.
- **Source:** docs/cli.md (--canvas/--mask/--facefix, --remake, --upscaler) – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md ; v2v-edit.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F22 – RefMods: GET /v1/refmods exists; no create or bake endpoint documented
- **Statement:**
  - `GET /v1/refmods` returns `object: "list"` with `data[].id`, listing `refmods/*.safetensors`. It needs a Bearer key when `--api-key` is set. Other methods return `405` with `Allow: GET`.
  - Baking is CLI only: `tela refmod --ref <image>[:<size>] -o <name>`, with optional `--mask`, `--concept`, `--description`, `--retention`, `--dtype`.
  - Baked files go to `$TELA_MODELS/refmods/` (default `~/.tela/models/refmods/`). The `.safetensors` suffix is appended. A relative or absolute path is used as given.
  - docs/refmod.md does not describe `/v1/refmods` request or response fields. No POST or DELETE for refmods is documented.
  - At render time: `--refmod <name|path>[:strength[:copies]]`. It is repeatable. Strength is in [0,1] (default 1.0), copies is 1..10 (default 1), and `none` or `off` clears it.
  - Over HTTP, a render names a refmod via `options: ["refmod=<name>[:strength[:copies]]"]`. serve.md shows `refmod=...` in options, but the strength and copies syntax over HTTP was not shown there. The ComfyUI `TelaRefs` node also carries `refmod` bundles, and `TelaRefModList` calls `GET /v1/refmods`.
- **Source:** docs/refmod.md – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/refmod.md ; serve.md; comfyui/README.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F23 – Image endpoints, model switching, job semantics and serve flags
- **Statement:**
  - `/v1/images/generations` fields: `prompt`, `size`, `model`, `response_format` (`b64_json` default, or `url`), `output_format` (`png`, `jpeg`, `webp`), `seed`, `steps`, `cfg`, `quant`, `refs`/`image`/`images`, `options`. The response schema (data field names) is not documented in what was read. The OpenAI-style `b64_json`/`url` hint suggests `data[]`, but that is not stated.
  - `/v1/images/edits`: multipart `image`, `image[]`, `ref`, `ref[]`, `mask`, or JSON equivalents. Without `mask` it is a reference-conditioned edit. With `mask`, `image` becomes `canvas=` and `mask=` is set. Top-level `inpaint_mask`, `mask_invert`, `mask_grow` and `mask_feather` (0..256) are accepted. `denoise` and `refmod` go via `options`. Nothing Ideogram-specific and no `snapback` appears in serve.md or cli.md. Gap.
  - `"model"` selects the checkpoint per request. Per-request state resets to startup defaults plus that call's overrides. Startup `--sampler` and `--knots` carry over across same-family model switches unless overridden. If they are omitted at startup, schedules auto-detect per model. Startup `--lora` persists unless `"lora=none"` precedes a new `"lora=..."`. `--text-encoder` carry-over is not documented. No cost of a model switch is documented. The "~0.5 s restore" figure belongs to `POST /free`. Whether `model` works for videos as for images was not stated in what was read.
  - Jobs: `POST /v1/videos` returns 202 `vid_...` with `status: queued`. Statuses: `queued`, `in_progress`, `completed`, `failed`, with `progress` 0..100, `elapsed_s` and `error`. `DELETE /v1/videos/{id}` removes a completed, failed or queued job and its temp mp4. cli.md does not say it cancels a running job, and serve.md was not explicit. Gap.
  - Whether video jobs run strictly one at a time, and what happens to an image request during a video job, is not documented. `/health` reports render and video queue counts.
  - Flags (cli.md): `--job-ttl-s` default 3600 (0 disables expiry). `--max-queue` default 64, capping live job records. A full queue evicts finished jobs first, else returns 503 with `Retry-After: 5`. `--max-body-mb` default 256. `--allow-local-paths` is off by default and lets clients pass server paths in `refs` or `image`.
  - Resource flags: `--vram-budget` defaults to `auto`, is a hard cap (units mb/mib/gb/gib; env `TELA_VRAM_BUDGET`). `--ram-budget` defaults to `$TELA_RAM_BUDGET`, else physical RAM, with disk spill via `--spill-dir`. It is startup-only over HTTP. `--preload-codecs` (env `TELA_PRELOAD_CODECS`) is off by default per cli.md but described as on by default for `tela serve` in serve.md. It applies only with host RAM above 40 GB (text=int4) or 36 GB (text=int8) and VRAM budget above 12 GB.
  - Startup flags documented in serve.md: `--checkpoint`, `--spark`, `--lora`, `--listen`, `--port`, `--crf`, `--pix-fmt`, `--api-key`, `--api-key-file`. `TELA_API_KEY` guards `/v1/*`, `/free` and `/render`.
- **Source:** docs/cli.md (Serve endpoints, `--ram-budget`, `--vram-budget`, `--preload-codecs`) – https://raw.githubusercontent.com/sfumato-ai/tela/main/docs/cli.md ; serve.md
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** medium
- **Domain-model impact:** none

### F24 – Releases: newest is v0.5.20; none of the four features named in its notes
- **Statement:** The newest release is v0.5.20, dated 12 Dec (marked Latest; the page shows day and month only, and asset timestamps suggest 2026). Before it: v0.5.19 (10 Dec), v0.5.18 (09 Dec), v0.5.17 and v0.5.16 (08 Dec), v0.5.8 (08 Dec). The release list does not mention Ideogram 4.6, `--extend`, `--dub` or `/v1/refmods`. v0.5.19 adds API-key authentication to `/v1/*` routes. Status by the release list alone: Ideogram 4.6, `--extend`, `--dub` and `/v1/refmods` are not shown as released, so on main only. This is inference from absence in the list view; individual release notes were not opened.
- **Source:** GitHub releases – https://github.com/sfumato-ai/tela/releases
- **Retrieved:** 2026-12-14
- **Tier:** 2
- **Confidence:** low
- **Domain-model impact:** none

## Conflicts, caveats and gaps
- File name conflict: README download command names `loras/minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` from `Comfy-Org/MiniMax-H3`; the repo's `loras/` holds `minimax_h3_fl2v_turbo_4step_v1.0_768p_comfyui_bf16`, `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16`, `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16`, `pika_h3_flex_fl2va_v1_bf16` and `pika_h3_flex_ref2va_v1_bf16` (all ~1.956 GB). The 8-step "768p" name exists only in `lightx2v/Minimax-h3-Turbo`. The install command may fail as written.
- The Comfy-Org repo has `fl2va_bf16` 66.28 GB, `*_pruned_int8_convrot` 20.97 GB each, `*_pruned_w6a8` 15.98 GB (not mentioned by tela docs; fits 16 GB only by streaming), video VAE int8 2.81 GB, audio VAE 0.61 GB, encoder int8 27.14 GB. The H3-Image pruned INT8 is 20.98 GB, NVFP4 12.54 GB, W4A8 12.55 GB. These sizes are from the HF API.
- Playbooks use INT4 names (`minimax-h3-*-int4`, `viggle-remake-*-int4`) that need `sfumato-ai/*` repos; the target has only INT8 pruned files and its default preset's Singularity checkpoint is absent. INT8 name `minimax_h3_image_v1_int8_convrot.safetensors` in upscale.md differs from the installed `..._image_pruned_int8_convrot`.
- MiniMax-H3 repos show `minimax-h3(-image)-community-license` terms; region limits (F6) not re-checked.
- Not found: `missing_components`; presets post-install location; Singularity repo id; SeedVR2 and latent-upscaler repo ids in tela docs; dial source; serial/cancel semantics; serve error body beyond 401/503; image response schema; WSL2 notes; roadmap; a 16 GB / 48 GB install recommendation; the README hardware table. README tail (58k) and some cli.md middle sections were read only through summaries.
- Single-fetch summariser outputs are paraphrases; quoted sentences in F12 need confirmation in the raw files.
- Max request body: 64 MiB (serve.md) vs. default 256 MB (cli.md `--max-body-mb`).
- Turing (sm_75): the README says source build only; the v0.5.20 notes list Turing support.
- Docs were read from `main`, not the 0.5.20 tag. Fetching used a summariser; field names should be verified against the raw files.
- Not read: the last part of cli.md, `tasks/minimax-h3/*`, `tasks/low-vram-ram.md`, `comfyui/README.md`, ENTERPRISE.md, open issues, and `docs/` pages beyond cli.md.
- Gaps: exit codes; render `--json`; in-flight cancel; whether serve runs jobs serially; whether images are served at `/v1/images/{id}/content` with a defined image response schema; how `model` is passed to `/v1/videos`; per-op generation times; macOS and WSL2 support; the meaning of "abi v5"; lip-sync semantics; whether `--dwd-adapter` matters for Ideogram; the MiniMax H3 official licence text; preset redistribution.
- Third run (F18–F24), conflicts within the new sources: max request body is 64 MiB in serve.md and `--max-body-mb` default 256 in cli.md; serve.md says it keeps up to 64 video jobs, cli.md `--max-queue` defaults to 64; `--preload-codecs` is on by default for `tela serve` in serve.md and default off in cli.md. F1–F17 were not re-read line by line against F18–F24; any earlier statement about 0.5.20 behaviour should be checked against these main-branch docs, which are newer than the installed version.
- Third run, gaps: the `/v1/images/*` response JSON schema; Ideogram 4.6 edit reference passing and `snapback`; the `first_frame`/`last_frame` value format; HTTP forms of `controlnet`, `control`, `extend`, `dub`, `facefix` and `upscaler`; ControlNet type selection and map preprocessing; maximum frames for `--extend` and its supported checkpoints; whether a running video job can be cancelled; whether video jobs run strictly serially, and image-versus-video concurrency; the cost of a model switch; `--text-encoder` carry-over; refmod create or delete endpoints and their fields; release notes text (individual release pages not opened).

## Open questions for the grilling
- Is `--audio <file>` lip-sync (mouth motion follows the given audio), or does it only keep the audio track in the output? A test against the installed 0.5.20 is needed.
- Does the user's revenue/funding fall under 1M USD, so that Tela's BUSL grant and Ideogram's commercial limit both apply? Is the MiniMax H3 licence region restriction acceptable?
- Should the adapter use `tela serve` (async polling, warm weights) or spawn `tela render` per job (cold load each time, output path from `-o`)?
- Must Tela and ComfyUI share one GPU, and who frees VRAM (`POST /free`, a ComfyUI free call)?
- Does WSL2 (the target environment here) have a supported Tela build?
- Is it acceptable to pin to 0.5.x given the cadence and the namespace rename in 0.5.20?
- Does a mouth-follows-audio clip need Ref2VA (`--ref face.png` + `--audio voice.wav`/`forced`, prompt "lip-syncs `<Audio 1>`"), or is FL2VA with `--audio <file>` also driven? A test on 0.5.20 is needed.
- Is `audio` over HTTP allowed to carry a path or only the keywords, with the file in `audios`?
- Should the integrator treat `shots`, refmod bake, dials, controlnet, extend, dub as CLI-only (spawn `tela render`) since serve.md documents none of them?
- Which INT8/INT4/pruned set is acceptable for 16 GB VRAM / 48 GB RAM given the docs name no tier?
- Is the `Comfy-Org/MiniMax-H3` LoRA file name the one to use (8-step without `768p`) or the `lightx2v` repo?
- Where do presets live in an installed 0.5.20 (binary-embedded vs `~/.local/...`)? Is the preset set on the target (no `ideogram4.6`) a build difference?
