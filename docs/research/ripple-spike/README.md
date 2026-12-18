# Ripple spike (ST-240)

> **Not run.** No clip has been rendered and nothing has been measured. There is no recommendation yet, and HS-305
> stays open.

The session that started the spike (2026-12-18) was not permitted to reach the local ComfyUI, run `ffmpeg` or fetch
web pages. What follows was read from the committed API export, `comfyui/workflows/h3-max.json`. Node IDs are that
file's.

## How the graph runs Ripple

Ripple is mode index 8 of the Mode combo (`94:1`, `cs:mode`, "Ripple (edit a clip)"; `94:184` tests for it).

| What | In Ripple mode | Nodes |
|---|---|---|
| Diffusion model | FL2VA, when the graph's model choice is Auto | `94:302`, `94:315` |
| LoRAs | Pika Flex FL2VA, and `minimax_H3_Ripple-v1` on top at strength 1 | `94:221`, `94:200`, `94:249` |
| Speed | Its own: `cs:speed` is overridden. 6 steps, sampler `lcm`, scheduler `simple`, video shift 12 | `94:306`, `94:338`, `94:177`, `94:343` |
| Better sound | Off whatever `cs:better_sound` says | `94:326` |
| Prompt | A fixed "Edit propagation" text on `WN_RippleApply`, which gives the conditioning and the latent | `94:199`, `94:202`, `94:203` |
| Upscale | `RelayVSR 2x` and `Steppe 2x` double H3's frames. `Off`, `Steppe 2x on top` and `Full HD 1088p` save H3's own frames | `94:185`, `94:210` |
| Saved size | H3's ×32 padding is cut off, centred: the Ripple Clip's frame size, doubled with a 2x upscale | `94:211`–`94:215` |
| Saved sound and rate | The Ripple Clip's sound, not H3's decode; 24 fps fixed | `94:198`, `94:81` |

Two things follow from the wiring, both to be confirmed by a run:

- 1920x1088 after `Steppe 2x` needs a Ripple Clip with frames of 960x544.
- The latent comes from `WN_RippleApply`, so the clip's length and size should come from the Ripple Clip, not from
  `cs:duration`, `cs:aspect` or `cs:megapixels`.

Besides the video VAE, the text encoder, the FL2VA model and the Steppe upscaler, Ripple needs
`loras/pika_h3_flex_fl2va_v1_bf16.safetensors` and `loras/minimax_H3_Ripple-v1.safetensors`. The Max file list in
`comfyui/README.md` names neither.

## Not read yet

`WN_RippleClip` is not in the API export: the workflow opens with its input boxes bypassed, and the export drops
them. Its node `94:196` (the clip) and `94:197` (the clip's frame) are switches with no input wired. Unknown until
the UI export of v1.3.1 and the ComfyUI-WepeNerd source are read:

- the node's inputs: clip, length, megapixels, the edited frames and their positions;
- how many edited frames it takes;
- what an API run sends in place of the node's Download frame and upload buttons.

## Still to run

The acceptance criteria of ST-240 are the plan. It needs:

- the local ComfyUI with ComfyUI-WepeNerd, ComfyUI-Steppe and the files above;
- two source clips on `minimax-h3-max` (3 s and 124 frames) and the local `image_edit` default for the edited frames;
- `ffmpeg` for frames, PSNR and the sound comparison, and a way to read peak VRAM;
- the two sources of the story: the workflow's UI export and the ComfyUI-WepeNerd code.
