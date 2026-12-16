# Tela server spike (feature tela-provider)

> Historical: the tela provider was removed by ST-207 (ADR 0071 rejected, 2026-12-16).

Measurements of our own on one machine, taken on 2026-12-14 while the feature `tela-provider` was specified. They
are evidence for ADR 0071 and for the stories ST-178 to ST-206, next to the researcher's findings in
`docs/research/tela-local-provider.md`. Nothing here is a shipped file, and no generated media is kept.

**Setup.** Tela 0.5.20 (`tela serve`, `tela render`, `tela refmod`), one 16 GB GPU, 48 GB RAM, Linux under WSL2,
model files in the Tela model folder. Server start for rounds 1 to 3:

```bash
tela serve --port 8799 \
  --checkpoint minimax_h3_ref2va_pruned_int8_convrot.safetensors \
  --text-encoder qwen3vl_32b_minimax_h3_int4.safetensors \
  --vram-budget 12gb \
  --lora pika_h3_flex_ref2va_v1_bf16.safetensors:1.0:branch \
  --sampler lcm --knots 1.0,0.972973,0.923077,0.8,0.571429,0.333333,0.0 --cfg 1.0
```

Times are from one run each on one machine: they show the order of magnitude, not a benchmark.

## Starting and memory

| What | Result |
|---|---|
| Start of the reference-to-video checkpoint with its LoRA, no GPU memory budget | Ended with exit 1: "out of memory: 1.6 / 15.9 GiB free (14.1 GiB used) [preflight]", with the hint to lower `--vram-budget` |
| The same start with `--vram-budget 12gb` | Ready after 782 s; loading the checkpoint took about 9.5 minutes, the text encoder 121 s |
| Start of the first-and-last-frame checkpoint, INT8 text encoder, no budget | Ready after 1503 s; 12.8 of 17.1 GB in use |
| `GET /readyz` while loading | 503 `{"ready":false,"status":"loading"}` with `retry-after: 2` |
| `POST /free` on the idle server | Answered in 4.1 s; free GPU memory went from 2.6 GB to 15.0 GB of 16.3 GB; host memory held by the server from 28.9 GB to 21.4 GB; the server stayed ready |
| Text encoder INT4 against INT8, one cold CLI render of a 3-second clip | 238 s against 511 s; prompt encoding 187 s against 459 s |

## Render times on the warm server

| Generation | Wall time | Of it |
|---|---|---|
| Lip-sync, 3 s (73 frames) at 0.5 MP: one image and one audio reference, audio forced | 31.9 s | DiT 20.3 s, encode 1.3 s, decode 3.0 s |
| Reference-to-video with a new prompt and generated sound, 3 s at 0.5 MP | 48.0 s | DiT 20.8 s, encode 4.2 s |
| First still on the H3 Image checkpoint after a clip (the request names the other checkpoint) | 452.5 s | the render itself 41.9 s at 1 MP; the rest is loading the checkpoint |
| RelayVSR x2 upscale of a 3-second clip, 992x544 to 1984x1088, cold `tela render` | 69 s | sampling 67 s |
| Baking a reference module from one image (`tela refmod`, concept `character`) | 21 s | 527 tokens, a 203 KB file; no clip model loaded |

A change of checkpoint took about seven minutes each way on this machine. That is why a batch groups its tela
items by checkpoint (HS-299).

## What the server answers over HTTP

- `GET /health`: `abi_version`, `gpu`, `jobs_in_progress`, `jobs_queued`, `ok`, `ready`, `renders`, `status`,
  `version`, `vram_free_mb`, `vram_total_mb`, and a `residency` object.
- `GET /v1/models`: one entry per checkpoint file with `id` (the file name), `family`, `format`, `capabilities`
  (`audio`, `controlnet`, `dials`, `image`, `video`), `default_fps`, `upscaler`, `bytes`. Tela 0.5.20 listed no
  Ideogram checkpoint although its files were in the model folder.
- `POST /v1/videos` answers 202 with a job; `GET /v1/videos/{id}` gives `status` (`queued`, `in_progress`,
  `completed`, `failed`), `progress`, `elapsed_s`, `frames`, `seconds`, `size`, `model`, `error`, and a `tela` object
  with the stage times; the clip is at `/v1/videos/{id}/content`.
- `POST /v1/images/generations` answers when the image is done, with `data[0].b64_json`, or with a URL for
  `response_format: url`.
- Errors: `{"error":{"code","message","param","type"}}` – 400 `invalid_request` (no prompt), 400
  `unknown_parameter`, 400 `invalid_value`, 404 `model_not_found`, 404 `not_found`. A size that is no multiple of 32
  was accepted at submit and failed the job.
- Inputs travel inside the request as data in `refs` (images, clips, audio), `canvas`, `mask`, `control`. A file
  path is refused: "local file paths are not allowed over HTTP". `videos`, `images`, `audios` and `input` are no
  fields.
- Refused per request: `lora` ("is not allowed over HTTP"), `text-encoder`, `vram-budget`, `device`. They are
  settings of the server's start.
- A reference module is named in `options` as `refmod=<name>`; the name must be a bare name of a file in `refmods/`
  of the Tela model folder ("must be a bare model identifier without path separators"). `GET /v1/refmods` did not
  exist on 0.5.20.
- Accepted at submit: `refs` of a clip and an image with `options: ["remake=on"]`; `canvas` and `mask` with
  `options: ["denoise=0.85"]`; `options: ["facefix=on"]`; `control` with `options: ["controlnet=<file>"]`; `dial=…`;
  `window_frames` and `window_overlap`; `prompt_neg`, `cfg`, `sampler`, `steps`; `seed: -1`.

## Giving up on a job

`DELETE /v1/videos/{id}` on a running job answered `{"deleted":true}`; the job was 404 afterwards and the health
answer showed no job in progress. A job that was deleted while it was starting was nevertheless rendered later (a
131 s render the log shows after the next request), and it made the server load another checkpoint twice. Jobs
deleted while they waited did not run. So the adapter waits for an idle server after it gave up on a job (HS-299).

## Round 3: renders of the operations

Same server start as above; ready after 670 s this time. Every clip is 3 seconds (73 frames) at 0.5 MP unless the
row says otherwise. "Of it" is the render the server's log reports; the rest of the wall time is loading.

| Generation | Wall time | Of it | What came out |
|---|---|---|---|
| Lip-sync, first render after the start | 38 s | | as in round 1 |
| Reference module by name, the prompt names `<Picture 1>` | 27 s | | the module's subject, in the scene of the prompt |
| The same module, no label in the prompt (the prompt says "a woman") | 26 s | | the module's subject again: the module decided who is in the clip |
| The same prompt and seed without a module | 24 s | | a different person, as the prompt says |
| Masked clip edit: `canvas`, `mask`, `denoise=0.85` | 32 s | | the masked region follows the prompt, the rest of the frame is the source's; source length and sound kept |
| Face fix: `canvas`, `mask`, `facefix=on`, no strength | 27 s | | a new face inside the mask; the backdrop outside the mask changed too |
| Upscale of an existing clip, `refs` with `upscaler` (field and option) | failed | | "relayvsr: --lora is not supported": the server's start LoRA applies to the upscale job |
| Generation with `upscaler=relayvsr` as an option | 107 s | 30 s for the clip | one job: the clip, then its upscale to 1984x1088 |
| Control video: `control` with the ControlNet patch (the control was an ordinary clip, not a pose or depth render) | 701 s | 38 s | the layout of the control clip with the content of the prompt; loading the patch took about ten minutes |
| 5 seconds (124 frames), generated sound | 50 s | 49 s | |
| 10 seconds (243 frames) in one pass | 118 s | 116 s | |
| 10 seconds with windows (`window_frames`) | 135 s | 134 s | |
| First clip after `POST /free` | 232 s | 24 s of sampling and decoding | the weights went back to the GPU in about three and a half minutes |
| The request names the first-and-last-frame checkpoint (`first_frame` field) | 512 s | 34 s | the clip starts on the given frame and follows the prompt |
| The next request names the reference-to-video checkpoint again | 441 s | 28 s | |
| Character swap: the request names the Viggle Remake swap checkpoint, `refs` of a clip and an image, `remake=on` | 335 s | 133 s at 0.92 MP | the source clip's motion and framing at 1312x736; the reference showed the same person as the clip, so this run proves the path, not the swap of an identity |
| Still on the H3 Image checkpoint named in the request | 344 s | 12 s at 1 MP | |

What a request can carry (submit only): `knots` as a field and as an option, `shift`, `spark`, `first_frame` and
`last_frame`, a reference module by bare name. Refused: `quant` and `lora` in any form ("not allowed over HTTP"), a
size suffix on a `refs` entry, `pins` that are no whole numbers; an audio window needs units (`forced:0.4s-2.8s`).

## What follows for the design

- A warm clip costs about ten seconds per second of clip at 0.5 MP. Everything that loads costs minutes: the start
  (11 to 13 minutes), another checkpoint (six to eight minutes each way), the ControlNet patch (about ten minutes),
  the first clip after a free (three and a half minutes).
- So a batch groups its tela items by checkpoint and start settings, and a GPU handover is asked for only when the
  other local provider really generates next (ST-184, ST-185, HS-299).
- The LoRA is a start setting on 0.5.20: a model with another LoRA means a restart of the managed server (HS-289).
- An upscale of an existing clip needs the CLI while the server runs with a LoRA (ST-191).
- A reference module is passed by name and needs no label in the prompt (ST-188).
- Not tested here, because Tela 0.5.20 does not have them: Ideogram 4.6, the clip extension, the clip dub (HS-288).
  Not tested for lack of inputs: a keyframe-guided remake edit, a control clip that is a real pose render.

## Stage C: run against a real server

Tela 0.5.21 on the RTX 5070 Ti (`TELA_VRAM_BUDGET=12gb`), `tests/zz-real-tela.test.ts` with `REAL_TELA=1` (not
committed), 640x352 / 3 s source clip, each step checked by its log and frames:

- **Masked clip edit, face fix, prompt edit** (`canvas`, `mask`, `mask_feather`, `denoise`, `facefix=on`): accepted.
  The server wants a canvas of exactly the requested frame count (`canvas has 72 frames, 73 needed`): the source is
  padded to `telaFrames` by holding its last frame (`fitClip`) before it is sent. 13 to 27 s each once loaded.
- **Dub**: `dub` over HTTP is accepted; the picture needs the same exact frame count (`--dub video has 72 frames,
  73 needed`), so it is fitted the same way. The result has the soundtrack and every frame (73 f, 13 s).
- **Extension**: the server refuses `extend-frames` (`unknown option 'extend-frames' (unknown_parameter)`), so the
  fallback runs: the server frees its GPU, `tela render --extend <clip>:39` makes the clip (3 s to 5.2 s, 124 f);
  about 13 min including the checkpoint change.
- **Control video** with the `pose-control` clip (OpenPose limb colours, `controlnet=`): the woman raises her arm when
  the skeleton does (1 s) and lowers it when it does (2 s); `OPENPOSE_LIMBS` stays. The first frame of the result
  was a flat colour glitch (frame 0 of the control clip is not followed); the frames after it were clean. The
  ControlNet patch loaded for about ten minutes and the clip took 95 s.
- Not run: swap and keyframes (`refs` with `remake=on`, `pins`), which need the Viggle checkpoints.
