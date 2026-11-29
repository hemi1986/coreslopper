# Providers and AI generation

coreslopper generates images and clips through a small adapter interface. fal.ai, Higgsfield, and Topview are the cloud adapters, ComfyUI renders clips locally, and a deterministic mock adapter powers tests and runs without an account. Songs are never generated; the user imports a finished song.

## Choose providers per project

Set providers in `projects/<slug>/project.yaml`:

```yaml
providers:
  image: higgsfield
  video: fal
  lipsync: fal   # new, new-series, and the wizard write it; unset, it defaults to providers.video (fal for topview)
```

| Key | Covers | Values |
|---|---|---|
| `image` | `generateImage`, `editImage` | `fal`, `higgsfield`, `topview`, `comfyui`, `mock` |
| `video` | `textToVideo`, `imageToVideo`, `firstLastFrameToVideo` | `fal`, `higgsfield`, `topview`, `comfyui`, `mock` |
| — | `referenceToVideo` | always `comfyui` (Pika H3 Flex, `video.reference_to_video`), or `mock` |
| `lipsync` | `lipSync` | `fal` (OmniHuman 1.5), `higgsfield` (Speak v2), `topview` (Avatar 4, separate credentials), `comfyui` (Pika H3 lip-sync, LTX FLF2V as fallback, see [comfyui/README.md](../comfyui/README.md)), `mock`. Defaults to `video`, or to `fal` when `video` is `topview` ([ADR 0053](adr/0053-local-lipsync-by-default.md)). `new`, `new-series`, and the board wizard write it explicitly; `--lipsync-provider` chooses another. |

Clips without lip-sync default to `referenceToVideo` with the keyframe as the first reference (see the `ai-clips` skill), so they render locally even when `video` names a cloud provider. `video` then covers drafts, first-last-frame shots, and the cloud hero shots chosen within the project budget.

`generate --lipsync-provider <p>` runs the lip-sync items of one batch on another provider, for example to compare OmniHuman with Speak v2 on one shot; `--provider` leaves lip-sync on its own provider. See [Lip-sync](#lip-sync) for the trade-offs.

### Model choice

The board wizards for a music video, a series, and a meme pick a model per purpose in the field group "Models" ([ADR 0060](adr/0060-model-choice-per-purpose.md)): **Keyframes** (`image.keyframe`, `image.keyframe.budget`), **Clips** (`video.image_to_video.*`), and **Lip-sync** (`video.lipsync`). Each row is a provider and then a model of the flat catalog in `config/models.yaml` ([ADR 0061](adr/0061-flat-model-catalog.md)) for that purpose at that provider, shown with its name, slug, and price; a provider's default for the purpose is preselected, and the shot modal lists the same models. Creating writes the providers and `model_choice`:

```yaml
providers: { image: fal, video: higgsfield, lipsync: comfyui }
model_choice:
  keyframe: { provider: fal, model: fal-ai/flux-2 }
  clip: { provider: higgsfield, model: bytedance/seedance-2.5/image-to-video }
  lipsync: { provider: comfyui, model: pika-h3-ref2va-lipsync }
```

An episode copies its series' `model_choice`. `validate-file` rejects a model the catalog does not list for that purpose and provider. `new`, `new-series`, and the meme CLI write no `model_choice`.

A batch item of a covered role runs on the choice, whatever tier its role names (the tiers `video.image_to_video.*` are aliases of the clip purpose): it gets the model, params, price, and `maxDuration` of the catalog entry; the item's own `params` still win, a `models.<role>` override in `project.yaml` does not apply. A shot may override a purpose in `storyboard.yaml` with its own `model_choice` (same shape; `validate` checks it against the catalog). The order is the batch's `--provider` (for lip-sync `--lipsync-provider`; the model is then that provider's entry of the role, as before) > the shot's `model_choice` > the project's > the purpose's `default: true` entry at the project's provider. A project without `model_choice` that overrides the role by hand (`models.<role>`), and the mock, resolve the role as before.

A keyframe with references (an `image.edit` item of a shot, as `queue add --kind keyframe` builds it) runs on the keyframe choice when that model has `references: true`, else on the provider's `image.edit` model; a keyframe without references on an edit model is refused. A catalog model that is a local Pika H3 graph says so (`pika: fl2va` or `ref2va`): the clip default at ComfyUI is `pika-h3-flf2va`, so a ComfyUI clip from `queue add --kind clip` gets the FL2VA prompt, its start frame, the canvas from the start frame, and the clip sound by itself. `queue add` and `patch` take no `--workflow`: a passed one fails with a hint to the shot's `model_choice`. Choose `ltx-i2v` or `ltx-i2v-quality` for LTX. An item belongs to a shot through its `shot` field; a queue item gets the shot of its review target. `generate --dry-run`, `estimate`, and the budget check price the same way. A series canon batch runs on the series' choice.

Without any key, use the mock provider everywhere:

```yaml
providers:
  image: mock
  video: mock
  lipsync: mock
```

## Local clips with ComfyUI

Set `providers.video: comfyui` to render clips on your own GPU. Stills stay on `providers.image`; lip-sync runs locally too, unless `providers.lipsync` names a cloud provider. Each video role's `alternatives.comfyui.model` names a workflow in `comfyui/workflows/`, exported with Export (API) and tagged by node title. A local clip costs $0 against the budget. Setup, title tags, params, and server variables are in [comfyui/README.md](../comfyui/README.md).

Per batch item, `params` choose how a local clip is made: `video_model` (`ltx` or `wan`; Wan 2.2 is image-to-video only and never lip-syncs), `quality` (`draft` or `final`), and after a final clip the **Restore Pass** (`seedvr2`: `restore`, `upscale`, or `off`; `color_correction`: `lab` or `wavelet`). `params.workflow` runs one item on another workflow, such as a slower `-quality` variant. Cloud providers ignore these keys.

## Clips on a rented GPU (vast)

`providers.video: vast` runs a project's clips on one rented vast.ai GPU with vast's own MiniMax H3 ComfyUI template: plain MiniMax H3, no Pika LoRA ([ADR 0059](adr/0059-rented-gpu-on-vast.md)). Your own ComfyUI stays the `comfyui` provider for stills, audio, the restore pass, and every local workflow; the two servers coexist. `providers.lipsync: vast` puts lip-sync on the rental as well; without it lip-sync stays where `providers.lipsync` says.

A new production chooses it as "vast – MiniMax H3 on vast.ai" for clips in the board wizard, or with `new --video-provider vast` and `new-series --video-provider vast`; an episode copies it from its `series.yaml`. Each writes `providers.lipsync: comfyui` unless you pick another lip-sync provider (`--lipsync-provider`). An existing project switches by editing `providers.video` in `project.yaml`.

- **Rent first.** `gpu up` (or Rent GPU in the board) rents the GPU and waits until its ComfyUI answers, about 12 minutes; `gpu down` destroys it. A production never rents on its own. The watchdog round destroys a rental idle for `VAST_IDLE_MINUTES` or running for `VAST_MAX_HOURS`.
- **Workflows.** Each video role's `alternatives.vast.model` names a tagged export in `comfyui/vast/`: `h3-t2v`, `h3-i2v`, `h3-flf2v`, `h3-ref2va`, and `h3-ref2va-lipsync`. They ship with the workspace; see [comfyui/README.md](../comfyui/README.md#vasts-minimax-h3-workflows).
- **Prompts.** Plain text in the template's form; Flex and FL2VA prompts are for the Pika workflows. The `ai-clips` skill's `vast.md` has the form and a lip-sync example.
- **Cost.** A vast clip costs $0 against the project budget. The rental is billed by the hour (price × running time) and recorded per rental in `gpu/rentals.json`.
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

## Audio roles and episode speech

`providers.audio` selects the provider for the `audio.*` roles: `comfyui` (the default) or `mock`. A song is never generated; these roles make stingers, effects, ambience, and, for episodes, speech:

- `audio.voice` speaks an episode's script line in the speaker's reference voice (`voice.ref` and `voice.transcript` in the series `characters.yaml`). `voice-track` builds these items itself.
- `audio.sfx` makes the `sfx` lines and each scene's `atmo` ambience. An effect longer than the role's `maxDuration` for the selected provider is rejected.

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
referenceToVideo?(input): Promise<VideoResult>;      // references = identity anchors, <Picture 1> first (ComfyUI only)
lipSync(input): Promise<VideoResult>;
```

fal.ai, Higgsfield, and Topview implement every operation; ComfyUI implements the video operations and lip-sync. For `firstLastFrameToVideo` in the cloud, set the adapter-only `end_reference_field` param to the model's end-frame field. The mock adapter returns deterministic SVG placeholders. Model IDs, provider-specific slugs, defaults, and prices live in [`config/models.yaml`](../config/models.yaml), not in code. A change of model is a configuration change.

Higgsfield submissions are asynchronous: the adapter uploads local references through the presigned-upload endpoint, polls the request, and downloads the result before it is cached. Its model schemas are strict, so provider-specific params stay in `config/models.yaml`. Three adapter-only options are stripped before the request is sent: `send_seed: true` for models that accept a seed, `send_negative_prompt: true` for models that accept a negative prompt, and `reference_field: <field>` when an edit model uses a name other than `image_urls` (for example `image_reference_url`).

## Topview

Topview serves many third-party models behind one API: `POST /api/v1/models/<model>/predictions`, then `GET /api/v1/predictions/<id>` until the task is `completed`. The `model` in `config/models.yaml` is the path between `models/` and `/predictions`, for example `kling/kling-4.0/image-to-video`. The adapter sends an `Idempotency-Key`, uploads local references as multipart to `/media/files`, and passes the returned signed URL (valid for an hour; Topview keeps the file for 60 days).

Topview models do not share one request shape. `request_format` picks it:

- `flat` (default): `prompt` plus named fields. Edit references go to `images` (or `reference_field`); a video start frame goes to `image` (or `reference_field`), an end frame to `end_reference_field` (Kling 4.0: `last_image`).
- `content`: a `content[]` list with a text item and `image_url` items with the roles `first_frame` and `last_frame` (Topview T1, Seedance, MiniMax H3).
- `wan`: Alibaba's native shape for Wan 3.0, `{ input: { prompt, media: [{ type: first_frame|last_frame, url }] }, parameters: { ... } }`. Every role param (`resolution`, `ratio`, `audio`, `prompt_extend`, `watermark`) goes into `parameters`, and `send_seed: true` sets `parameters.seed`. Wan rejects start frames with a PNG alpha channel.

The formats apply to the video operations; image models all use `flat`.

`send_seed` and `send_negative_prompt` work as for Higgsfield. Most Topview models reject both, so they are off by default; Wan 3.0 accepts a seed. A task in `payment_required` stops the batch: top up the Topview workspace, and the task settles without a new submission. The manifest records the planned price; Topview's actual charge is in the task's `charged_usd` (kept in the adapter's raw result). Models with token-based prices (Seedance) need a per-second planning estimate before they can be used as a role.

## Lip-sync

A lip-sync item animates a face (`references[0]`) with a cut vocal segment (`audio`). The segment is lead-only: `audio-segment` mutes the parenthesized backing words of the timing and every `--mute` span with short fades, and cuts from `audio/stems/lead.wav` when it exists (see [scripts/audio-analysis/README.md](../scripts/audio-analysis/README.md)).

| Provider | Model (`video.lipsync`) | Audio | Length and billing | Notes |
|---|---|---|---|---|
| `fal` | OmniHuman 1.5 | MP3 or WAV | per second of audio, up to 30 s | Head and body motion; the default. |
| `higgsfield` | Speak v2 (`higgsfield-ai/speak`) | WAV only (`audio-segment --format wav`) | 5, 10, or 15 s per generation; a 3 s segment bills one 5 s generation ($1.125 at high quality, measured 2026-11-18) | Clip follows the audio length; 1280x704 at 16 fps. |
| `topview` | Avatar 4 (`avatar4`, `avatar4Fast`, `avatar2`) | MP3, WAV, or M4A | plan credits per generated second (avatar4 0.1 credits/s) | Topview OpenAPI on `api.topview.ai`; needs `TOPVIEW_UID` and `TOPVIEW_OPENAPI_KEY`. |
| `comfyui` | `pika-h3-ref2va-lipsync` | a cut segment, or the stem with `audioStartSeconds` | $0, up to 10 s; length from the audio, rounded up to 17n+5 frames | Local Pika H3: the vocal is anchored as the soundtrack from frame 0; Flex prompt, 1–4 references. The first local choice. |
| `comfyui` | `ltx25-lipsync-flf2v` (`params.workflow`) | the stem with `audioStartSeconds` | $0, up to 10 s | Local LTX fallback. |
| `vast` | `h3-ref2va-lipsync` | a cut segment, or the stem with `audioStartSeconds` | $0 per clip (the rental bills by the hour), up to 10 s; length from the audio, rounded up to 17n+5 frames | Plain MiniMax H3 on the rented GPU: the vocal anchored from frame 0, the keyframe as `<Picture 1>`, a plain prompt naming the words and their timing. |

Higgsfield's Speak v2 is a model route of the current API: the adapter uploads face and audio, posts `{ image_url, audio_url, prompt, duration, seed, quality }`, and polls the request like any other model. `duration` is the audio length rounded up to `durations` (Speak cuts longer audio). Because `quality` is the local draft/final option in a batch item, Speak's own quality is set as `model_quality` (`high` or `mid`). The legacy routes `v1/speak/<model>` (Kling Avatar: `v1/speak/kling`, `mode: std|pro`) take `request_format: job_set`: the body is `{ params: { input_image, input_audio, prompt, ... } }` and the adapter polls `/v1/job-sets/<id>`. Audio-driven Wan (`wan/v2.6/image-to-video`, `wan/v2.7/image-to-video`, field `audio_url`) uses the flat format; `audio_field` names another audio field. Select these through a project override of `models.video.lipsync`. InfiniteTalk and a separate Wan 2.5 Speak route are not exposed on the Higgsfield API.

Topview's Avatar 4 is not on the platform API. It runs on the Topview OpenAPI (`api.topview.ai`) with the `Topview-Uid` header and its own key: the adapter gets an upload credential per file (`GET /v1/upload/credential?format=<ext>`), PUTs the file to the signed URL, checks it (`/v1/upload/check`), submits `POST /v1/photo_avatar/task/submit` with `templateImageFileId`, `scriptMode: audio`, `audioFileId`, `mode`, and the prompt as `customMotion`, then polls `GET /v1/photo_avatar/task/query` until `success` and downloads `finishedVideoUrl`. Other params (`offPeak: true` halves the credits) are sent as they are. The submission is not retried, because the OpenAPI has no idempotency key. Credits are a Topview plan balance, not the platform USD balance, so the USD price in `config/models.yaml` is a planning estimate.

## Generation batches

The `assets` stage writes batches itself. To run one by hand, write a JSON array:

```json
[
  {
    "operation": "editImage",
    "role": "image.keyframe",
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

The estimate resolves the role for the project's selected provider. Add `--provider higgsfield` (or `fal`, `topview`) to compare providers without changing the project, and `--lipsync-provider <p>` for the lip-sync items.

Every call is cached by a SHA-256 hash of the canonical request and recorded in `assets/manifest.jsonl` with provider, model, prompt, seed, references, cost, and cache status. A cache hit costs nothing.

## Budget

- `project.yaml` requires `budget_usd`. `batch_cap_usd` defaults to 30 % of the remaining budget.
- Every paid batch is estimated first; unknown pricing is a hard error.
- `state.json` records the spend of every stage.

## Comparing models before a switch

To decide between workflows, checkpoints, servers, or providers, run the model bench instead of a project: `bench/targets.yaml` names each variant per operation, and `npm run cli -- bench run` renders fixed scenes from past projects on them, with its own budget in `bench/bench.yaml`. See [`bench/README.md`](../bench/README.md) and [ADR 0020](adr/0020-model-bench.md). Change `config/models.yaml` once a bench shows the switch is worth it.

## Model catalog

`catalog:` in `config/models.yaml` lists per purpose (`keyframe`, `clip`, `lipsync`) every model the board offers, any number per provider:

```yaml
catalog:
  clip:
    - { provider: comfyui, model: pika-h3-flf2va, label: Pika H3 Flex FL2VA, params: { fps: 24 }, maxDuration: 10, default: true, pika: fl2va }
    - { provider: comfyui, model: ltx-i2v-quality, label: LTX 2.5 image-to-video (quality), params: { fps: 24 }, maxDuration: 10 }
```

Exactly one entry per purpose and provider has `default: true`, and a provider lists a slug once; the schema refuses anything else. Slugs are the cache's and the manifest's model names, so they do not change. The mock offers the fal entries. A new model is one catalog entry.

## Model roles

A role has a base provider and optional alternatives. The purposes' roles keep their entries for `--provider` runs and for projects that override them by hand:

```yaml
roles:
  image.keyframe:
    provider: fal
    model: fal-ai/flux-2-pro
    pricing: { unit: image, usd: 0.05 }
    alternatives:
      higgsfield:
        model: higgsfield-ai/soul/v2/standard
        params: { resolution: 1080p, aspect_ratio: 16:9 }
        pricing: { unit: image, usd: 0.006 }
```

A project can also override a role explicitly with `models.image.keyframe.model`, `.params`, and `.pricing` in `project.yaml`. The estimator refuses to run a paid batch when the selected provider has no model or price.
