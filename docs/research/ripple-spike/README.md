# Ripple spike (ST-240)

Run on 2026-12-18 on the local ComfyUI (0.49.2, Windows) with an RTX 5070 Ti, 16 GB. The scripts are throwaway:
`spike.mts` makes the clips, edits a frame and runs Ripple, and `measure.py` compares a Ripple clip with its source.
The media stayed outside the repository.

## Result

**Ripple holds a clip of master size and of every H3 length on 16 GB, and its result can replace a clip attempt.**
Run at 0.52 MP with `Steppe 2x`, it saves 1920x1088 at the source's frame count. The change holds from the first
frame to the last, before and after the edited frame. The rest of the picture follows the source at about 32–33 dB
PSNR, motion and timing are kept, and the sound is the source's own.

Ripple renders every frame again; it does not paste the change in. Faces and small details drift a little, more at
0.25 MP than at 0.52 MP, so a Ripple clip needs the art director's verdict like any new attempt.

## How the graph runs Ripple

Ripple is mode index 8 of the Mode combo (`94:1`, `cs:mode`, "Ripple (edit a clip)"; `94:184` tests for it). Node
IDs are those of `comfyui/workflows/h3-max.json`.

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

The clip's length and size come from the Ripple Clip, not from `cs:duration`, `cs:aspect` or `cs:megapixels`.
Besides the video VAE, the text encoder, the FL2VA model and the Steppe upscaler, Ripple needs
`loras/pika_h3_flex_fl2va_v1_bf16.safetensors`, `loras/minimax_H3_Ripple-v1.safetensors` and the ComfyUI-WepeNerd
node pack. The Max file list in `comfyui/README.md` names none of them; the local server had them.

## The Ripple Clip node (`WN_RippleClip`)

Read from the UI export of v1.3.1 (node 300, bypassed, outside the subgraph) and from ComfyUI-WepeNerd's
`ripple_node.py` and `ripple_core.py`; the server's `/object_info/WN_RippleClip` agrees.

| Input | What it is |
|---|---|
| `video` | A file in ComfyUI's input folder (`video_upload`) |
| `duration` | Seconds at 24 fps, snapped to H3's 17n+5 grid: the window's length |
| `megapixels` | The visible area of the frame H3 generates (default 0.25). A 2x upscale saves four times the area |
| `window_start` | The window's first frame on the source's 24 fps timeline (the UI's timeline sets it) |
| `markers` | JSON: `[{"id": 1, "frame": <frame in the window>, "edited": "<input-folder path or empty>", "edited_at": null}]` |
| `crop`, `allow_upscale`, `resize_method`, `output_width`, `output_height` | Optional framing; empty or zero keeps the whole frame |

Outputs: `frames_to_edit` (one frame per marker at the generation size), `ripple` (window, markers, size),
`source_window`, `audio` (the window's sound) and `anchor_1` … `anchor_16`.

- **How many edited frames:** up to 16 markers, each with its own edited image; one is enough, and the spike used one.
- **What an API run sends in place of the buttons:** the Download frame button only serves the source frame at the
  marker (`/wepenerd/ripple/frame`). Any frame of the clip at the clip's aspect works: the node resizes the edit into
  the frame's content area and notes a different aspect. In place of the upload, the edited image is uploaded to
  the input folder and either named in its marker's `edited` field or given by a `LoadImage` on
  `WN_RippleApply`'s `edited_anchor_<id>` (the spike's way).
- **Wiring:** the API export drops the bypassed node, so a run adds `WN_RippleClip` itself and wires `ripple`
  (output 1) into `94:196`, `frames_to_edit` (output 0) into `94:197` and `audio` (output 3) into `94:198`.
- `WN_RippleApply` checks that the edit matches its source frame (✓ in its UI text) and warns when an edit looks like
  another frame or no different from the original.

## Runs

Two source clips on `minimax-h3-max` (MiniMax turbo, Steppe 2x, 2.0 MP), each with one frame edited on the local
`image_edit` default (`ideogram-edit-quality`):

- **a3**: 3 s, 73 frames, 1920x1088, a woman walking along a harbour quay. Edit at frame 0: the yellow buoy turned
  bright green (a changed colour).
- **b5**: 124 frames (5.17 s), 1920x1088, a man pouring coffee at a kitchen table; rendered in 606 s with the model
  load. Edit at frame 61: the bowl of oranges removed (an object removed).
- **c10**: b5 forward and backward, 243 frames (10.1 s, the longest H3 clip), with b5's edit at frame 61.

| Run | Megapixels | Upscale | Saved size | Frames | Time | Peak VRAM | Out of memory |
|---|---|---|---|---|---|---|---|
| a3 | 0.25 | Steppe 2x | 1328x752 | 73 | 139 s | 15.6 GB | no |
| a3 | 0.52 | Steppe 2x | 1920x1088 | 73 | 345 s | 15.5 GB | no |
| a3 | 2.09 | Off | 1920x1088 | 73 | 2360 s | 15.5 GB | no |
| b5 | 0.25 | Steppe 2x | 1328x752 | 124 | 273 s | 15.5 GB | no |
| b5 | 0.52 | Steppe 2x | 1920x1088 | 124 | 709 s | 15.5 GB | no |
| b5 | 2.09 | Off | – | – | not run | – | – |
| c10 | 0.52 | Steppe 2x | 1920x1088 | 243 | 2537 s | 15.6 GB | no |

Peak VRAM is the whole GPU's (`nvidia-smi`, the Windows desktop included). ComfyUI's dynamic VRAM loading stages the
20 GB H3 model and fills the card in every run, so the peak says nothing about headroom: no run failed, and the time
grows instead. b5 at full size was left out: at 73 frames a step took 363 s, so 124 frames would take hours.

## Does the clip stand next to the original?

`measure.py` compares the clips at 480 px wide. The region is where the edit differs from its frame; PSNR is measured
against the source outside it.

| Run | Change holds (first · edited · last frame) | PSNR outside, mean | Motion and timing | Sound |
|---|---|---|---|---|
| a3 0.25 | yes · yes · yes | 31.0 dB | kept | the source's (correlation 0.9995) |
| a3 0.52 | yes · yes · yes | 32.7 dB | kept | the source's (0.9995) |
| a3 2.09 Off | yes · yes · yes | 33.6 dB | kept | the source's (0.9995) |
| b5 0.25 | yes · yes · yes | 32.0 dB | kept | the source's (0.9993) |
| b5 0.52 | yes · yes · yes | 33.0 dB | kept | the source's (0.9993) |
| c10 0.52 | yes · yes · yes | 32.3 dB | kept | the source's (0.9995) |

By eye on the first, middle and last frame: the green buoy stays green as the camera tracks back, and the oranges
stay gone before and after frame 61, with the bare table where they stood. The woman, the boats, the man, the
kettle, the mug and the plant move as in the source. In a close crop of the man's face at frame 90, the 0.52 MP clip
changes his features a little; at 0.25 MP the picture is softer and the face drifts more. The 2.09 MP run gains
about 1 dB over 0.52 MP at seven times the time.

## Longer clips

A 243-frame window, the longest H3 clip, holds at master size in 42 minutes. Every clip `generate` files is at most
10 s, so no clip has to be edited in parts. `window_start` can move the window over a longer source, but each part
would be generated on its own and the parts would not join seamlessly; that was not tried.

## Recommendation

**Ripple suits a `final` clip:** 0.52 MP with `Steppe 2x` gives the 16:9 master size, 1920x1088. A draft at 0.25 MP is
about 2.5x quicker but below master size, and its faces drift more, so it would be a preview only.

A command would refuse or settle:

- a window longer than 243 frames (10.1 s);
- a source that is not 24 fps: the node resamples it to its 24 fps grid, which the queue's clips already have;
- an edited image whose aspect differs from the clip's: the node only notes it and resizes;
- `Off` at full size: about 40 minutes per 3 s for a gain of 1 dB.

The megapixels follow the master format: 0.52 MP gives 960x544 for 16:9 and 544x960 for 9:16, doubled by Steppe.
Expect about 6 minutes for a 3 s clip, 12 minutes for 5 s and 42 minutes for 10 s on this GPU.

Stories for the `/feature` run that follows:

1. **The Ripple mode in the comfyui adapter:** add `WN_RippleClip` to the Max graph's prompt, upload the clip and the
   edited frame, wire the three switches, use 0.52 MP and `Steppe 2x` by default, and refuse more than 243 frames.
2. **The `ripple` command:** takes a clip attempt, a second in it and a change; edits that frame through `image_edit`
   (like `patch`), runs Ripple and files the result as the next attempt of the queue item.
3. **The review of a Ripple attempt:** the art director judges it like a new clip, its identity included, and the
   change against the edited frame.
4. **The file list:** `comfyui/README.md` and `doctor` name ComfyUI-WepeNerd, the Pika Flex FL2VA LoRA and the Ripple
   LoRA for Ripple.
