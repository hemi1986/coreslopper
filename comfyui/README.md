# ComfyUI workflows

The local workflows coreslopper runs on your own GPU: stills, image edits, character sheets, cutouts, video clips, lip-sync, the restore pass, speech, sound, and music. They ship with the workspace in `workflows/`, and every one belongs to a catalog model in `config/models.yaml` ([ADR 0062](../docs/adr/0062-operation-model-catalog.md)). A local run costs $0 against the project budget.

## Shipped workflows

The file name is the workflow the catalog model sends. Picking the model in the board wizard (or `model_choice`) runs it; nothing picks a workflow per item. Where the chosen provider has no model for an operation, the operation runs on the local default (marked *default*).

| File | Operations | Catalog model | Built from |
|---|---|---|---|
| `ideogram-t2i.json` | `text_to_image` | `ideogram-4.6` *default* | Template *Ideogram 4.6 · Text to Image* (int8); Magic Prompt switch, license below |
| `ideogram-edit.json` | `image_edit` | `ideogram-4.6` *default* | Template *Ideogram 4.6 · Image Edit* (int8) with the input resize on and the compare node removed |
| `h3-image-t2i.json`, `h3-image-edit.json` | `text_to_image`; `image_edit` (more references) | `minimax-h3-image` | Template *MiniMax H3 Image* t2i and edit (int8, 6 steps, a Qwen3.5 9B prompt enhancer); tagging and license below |
| `ideogram-t2i-quality.json`, `ideogram-edit-quality.json` | `text_to_image`; `image_edit` | `ideogram-4.6-quality` | The two graphs above at 24 steps (`15.steps`); the edit's Snapback behind a switch, off (`62.value`) |
| `qwen-t2i.json` | `text_to_image` | `qwen-image` | ComfyUI template *Qwen Image 2.1 Turbo t2i* |
| `qwen-edit.json` | `image_edit`, `character_sheet` (up to 16 references) | `qwen-image`; *default* for `character_sheet` | Template *Qwen Image 2.1 Turbo image edit* |
| `qwen-bg-remove.json` | `background_removal` | `qwen-image` *default*, `qwen-image-quality` | Template *Qwen Image 2.1 background removal*; outputs a transparent PNG |
| `qwen-t2i-quality.json`, `qwen-edit-quality.json` | `text_to_image`; `image_edit`, `character_sheet` | `qwen-image-quality` | Templates *Qwen Image 2.1 t2i* and *image edit* (non-turbo): `KSampler`; t2i 40 steps, edit 24 steps with references resized to about 1152² (`459:474.resolution`) |
| `pika-h3-flf2va.json` | `image_to_video`, `first_last_frame` (end frame optional) | `minimax-h3-pika` | Template *Pika H3 Flex FL2VA* (MiniMax H3 first/last-frame + Pika LoRA); rules below |
| `pika-h3-ref2va.json` | `reference_to_video` (1–4 reference images, up to 9) | `minimax-h3-pika` | Template *Pika H3 Flex Ref2VA* (MiniMax H3 reference-to-video + Pika LoRA); rules below |
| `ltx-t2v.json`, `ltx-i2v.json`, `ltx-flf2v.json` | `text_to_video`, `image_to_video`, `first_last_frame` | `ltx-2.5` | LTX 2.5 official templates |
| `ltx-t2v-quality.json`, `ltx-i2v-quality.json`, `ltx-flf2v-quality.json` | as the base workflow | `ltx-2.5-quality` | The same graphs with the int8 UNet (`…-comfy-int8-convrot`) and the full video VAE (`ltx-2.5-video-vae-bf16`) instead of nvfp4 and the conv VAE |
| `wan22-i2v.json` | `image_to_video` | `wan-2.2` | Template *Wan2.2 14B I2V* plus a RIFE VFI node (×3) before the save |
| `seedvr2-upscale.json` | `video_upscale` | `seedvr2` *default*; runs after a clip with `params.quality: "final"` | Template *Video Upscale: SeedVR2 3B Int8* |
| `h3-max.json` | `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video` (1–4 references, up to 9); a pose control video; `video_ripple` | `minimax-h3-max` *default*, with its presets `turbo`, `fast`, `draft`, `pika`, `quality`, `plain` (ADR 0077) | the_frizzy1's *MiniMax H3 Ultimate Max · 12 GB* v1.3.1 (MIT), one graph for every H3 mode; section below |
| `h3-t2v.json`, `h3-i2v.json`, `h3-flf2v.json`, `h3-ref2va.json` | `text_to_video`, `image_to_video`, `first_last_frame`, `reference_to_video` | `minimax-h3` (local) | vast's MiniMax H3 template graphs, byte for byte the files in `vast/` (ST-209; a test keeps them equal); tags and rules as in *vast's MiniMax H3 workflows* below |
| `h3-t2v-control.json`, `h3-ref2va-control.json`, `h3-t2v-control-pose.json`, `h3-ref2va-control-pose.json` | `text_to_video`, `reference_to_video` | `minimax-h3-control-depth`, `minimax-h3-control-pose` | A blockout clip's control graphs (ADR 0073, feature `blockout-control`; ST-225): the ST-215 H3 graphs with the Fun ControlNet Union 2.0 int8 patch, one `MiniMaxH3FunControlNetApply` between the model and the guider, 20 steps without turbo. Depth: the blockout's `<shot>.depth.mp4` feeds the apply node through `LoadVideo` directly. Pose: the blockout's grey preview `<shot>.preview.mp4` goes through the export's SDPose and RT-DETR subgraph and the drawn pose feeds the apply node. Byte for byte the files in `vast/` |
| `pika-h3-ref2va-lipsync.json` | `lipsync` (1–4 reference images, up to 9) | `minimax-h3-pika-lipsync` *default*, `minimax-h3-pika-lipsync-full` (2.0 MP) | `pika-h3-ref2va.json` plus the vocal anchored as the soundtrack from frame 0; tagging below |
| `ltx25-lipsync-flf2v.json`, `ltx25-lipsync-flf2v-quality.json` | `lipsync` | `ltx-2.5-lipsync`, `ltx-2.5-lipsync-quality` | The community graph *LTX2.5_FLF2V_Lipsync_SinglePass_HQ*: start + end frame + vocal stem, one pass; the quality one with the int8 UNet and full VAE |
| `voxcpm-clone.json` | `voice` (reference voice + transcript) | `voxcpm` *default* | A VoxCPM2 voice-cloning graph (ComfyUI-VoxCPM nodes) |
| `voxcpm-design.json` | `voice_design` | `voxcpm` *default* | A VoxCPM2 TTS graph; voice from a description |
| `audio-stable.json` | `sfx` | `stable-audio-3` *default* | Template *Stable Audio 3 Medium* |
| `music-minimax.json` | `music` | `minimax-music-3` *default* | Template *MiniMax Music 3* |
| `music-ace.json` | `music` | `ace-step-1.5` | Template *ACE-Step 1.5 XL Turbo* |

The sample prompts, voices, and lyrics inside the graphs are placeholders; the adapter overwrites every tagged input on each run. `doctor` checks every file against its tags, names a workflow the catalog names that is missing, and one no catalog model runs.

How they were tagged:

- **Qwen t2i and edit:** the templates write the prompt as a literal into an If/Else switch and into the prompt-enhancer node. Add a `PrimitiveStringMultiline` titled `cs_prompt` and connect it to both. Tag the Qwen text encoder `cs_negative` (edit: `cs_negative cs_references`), the `RandomNoise` `cs_seed`, and the save node `cs_output`. In t2i, delete the resolution selector, give `EmptyLatentImage` literal sizes, and title it `cs_width cs_height`. In edit, tag the `LoadImage` `cs_start_image`.
- **Qwen background removal:** `LoadImage` `cs_start_image`, the text encoder `cs_prompt cs_negative`, the `KSampler` `cs_seed`, the save node `cs_output`.
- **Ideogram 4.6 t2i and edit:** the prompt `PrimitiveStringMultiline` (node 5) `cs_prompt`, `RandomNoise` `cs_seed`, the save node `cs_output`. In t2i, the `ResolutionSelector` `cs_resolution` (the catalog sets 2 MP in multiples of 32). In edit, the `LoadImage` `cs_start_image`; turn the bypassed *Resize Image/Mask* node on (stretch to multiple 32, so the output keeps the input's size); delete the `ImageCompare` node; tag both image consumers `cs_references`: `Ideogram46MagicPrompt` (slots `images.image1…`) and `ReferenceMultiLatent` (slots `images.image0…`). The adapter links every extra reference into both, in the same order, each continuing its own count; extra references skip the resize. The `PrimitiveBoolean` *Magic prompt* (node 6, default on) switches the Qwen3-VL rewrite of the prompt into an Ideogram caption; `node_inputs: {"6.value": false}` turns it off. Leave the Magic Prompt node's own seed fixed and untagged, so its caption stays cached across `cs_seed` changes.
- **MiniMax H3 Image (t2i and edit):** the user-prompt primitive `cs_prompt`, the `KSampler` `cs_seed`, the save node `cs_output`. In t2i, the `ResolutionSelector` `cs_resolution` (the catalog sets 4 MP in multiples of 32; the model works at about 4–20 MP, best at 16 MP) and a new `PrimitiveBoolean` *Enable PE?* (node 61) on the enhancer's If/Else switch, which the template had as a literal. In edit, the `LoadImage` `cs_start_image`, its *Resize Image/Mask* to total pixels set from 16 to 4 MP (node 56, it sets the output size), the `ImageCompare` node removed, and both image consumers tagged `cs_references`: `MiniMaxH3ImageConditioning` (slots `images.image_1…`) and the enhancer's `TextGenerateV2` (`images.image1…`). `node_inputs: {"61.value": false}` turns the enhancer off in both. License: the MiniMax-H3-Image Community License excludes the EU, the UK, South Korea and the US (a licence there on request), needs written authorization above USD 1 million annual revenue or for a hosted service, and a commercial product shows "MiniMax-H3-Image" in its interface. The same territory clause is in the MiniMax H3 licence of the video models.
- **Ideogram 4.6 quality:** tagged like the base graphs. `ideogram-edit-quality` adds a `PrimitiveBoolean` *Snapback* (node 62, default off) and an If/Else switch (node 63) between the decoded image and the `Ideogram46Snapback` output; the save node reads the switch. The defaults live in the files, not in catalog params: item params replace catalog params key by key, so an item's own `node_inputs` would drop them.
- **LTX official templates (t2v, i2v, flf2v):** the prompt primitive `cs_prompt`, the width/height primitives `cs_width`/`cs_height` (full output size; i2v and t2v halve it for the latent and upscale ×2), the duration primitive `cs_frames` with its math node set to `a` so the value is the frame count, the frame-rate primitive `cs_fps`, every `RandomNoise` `cs_seed`, the `LoadImage` nodes `cs_start_image`/`cs_end_image`, the save node `cs_output`. Leave the prompt enhancer off. The templates also generate sound, which the edit discards.
- **LTX FLF2V lip-sync** (`LTX2.5_FLF2V_Lipsync_SinglePass_HQ`): `LoadImage` first/last frame `cs_start_image`/`cs_end_image`, `LoadAudio` `cs_audio`, the `ResolutionSelector` `cs_resolution` (multiple 64), the duration primitive `cs_frames` with its math node changed from `a * b + 1` to `a`, the frame-rate primitive `cs_fps`, `RandomNoise` `cs_seed`, the prompt primitive `cs_prompt`, `TrimAudioDuration` `cs_audio_start` (its duration stays linked to frames / fps), the save node `cs_output`. Empty the negative text encoder: the model is distilled and runs at CFG 1, so a negative prompt has no effect.
- **Quality variants:** the LTX and lip-sync `-quality` files are the tagged base graphs with only the UNet and VAE loaders swapped. The Qwen `-quality` files are tagged like their turbo versions; the tags sit on the `KSampler` (`cs_seed`) instead of `RandomNoise`, the edit's If/Else latent switch is off so `references[0]` sets the output size, and the template's second example `LoadImage` and its compare node are removed.
- **Wan 2.2 I2V:** `LoadImage` `cs_start_image`, the positive and negative `CLIPTextEncode` `cs_prompt`/`cs_negative`, `WanImageToVideo` `cs_width cs_height`, the duration and FPS float primitives `cs_duration`/`cs_fps`, the boolean *Enable 4steps LoRA?* `cs_turbo`, the high-noise `KSamplerAdvanced` (the one with `add_noise: enable`) `cs_seed`, the save node `cs_output`. The graph computes `floor(duration × 16 + 1)` frames; `WanImageToVideo` uses 4n+1 of them, so the adapter (`frame_step: 4`) writes a duration that lands on 4n+1 and covers the shot. RIFE interpolates ×3 and the `CreateVideo` before the save writes 48 fps, so a 24 fps edit takes every second frame. The output has no audio.
- **Pika H3 Flex Ref2VA:** exported with colon tags: the prompt primitive `cs:prompt`, the `ResolutionSelector` `cs:aspect` (an alias of `cs_resolution`), the duration float `cs:duration`, `RandomNoise` `cs:seed`, the reference `LoadImage` nodes `cs:ref_0`, `cs:ref_1`, the save node `cs:output`. All of them are required: a workflow without one stops with a `ConfigError`, so no template value (example image, seed, aspect, length) leaks into a clip. Extra references are added as `LoadImage` copies with the ID `ref_<n>` and the title `cs:ref_<n>`. Fixed in code: sampler `lcm`, the seven manual sigmas, exactly one LoRA at 1.0 (no Turbo/Lightning LoRA on top). Fixed in config: the model files each variant may load, per loader input, in `comfyui_locks` of `config/models.yaml` (`pika-h3-ref2va`, `pika-h3-fl2va`); to switch a model, e.g. to an NVFP4 UNet, add its file name there. The adapter rejects a graph that breaks either, and `node_inputs` may only address `cs:` tags.
- **Pika H3 Flex FL2VA** (`pika-h3-flf2va.json`): derived from the official Comfy template *Pika H3 Flex FL2VA* (a UI export with a subgraph, flattened to API format; a workspace keeps the UI export as `comfyui/sources/video_pika_h3_flex_fl2va.json`). The tests use a copy in `tests/fixtures/pika-h3-flf2va.json`. Two changes against the template: the tags below, and the canvas size. The template sizes the canvas to the first frame's full size in multiples of 32 (`round(a/32)*32`); this export scales it to about 0.98 MP in multiples of 32 (`round(a * sqrt(980000 / (a * b)) / 32) * 32`), so the canvas keeps the keyframe's aspect and fits 16 GB. Required tags (a missing one is a `ConfigError`): the `LoadImage` nodes `cs:start_image` (first frame, Picture 1) and `cs:end_image` (last frame, Picture 2), the prompt primitive `cs:prompt` (new; the template typed the prompt into the `MiniMaxH3ImageToVideo` node), the duration float `cs:duration`, `RandomNoise` `cs:seed`, the save node `cs:output`. A user export with other tag names (e.g. `cs:first_frame`/`cs:last_frame`) is not compatible; tag it as above. There is no size tag, so `width`, `height`, `megapixels`, and `size_multiple` have no effect. Fixed part and model locks as in Ref2VA. With one keyframe (`imageToVideo`) the adapter removes `cs:end_image` and the `last_frame` input.
- **Pika H3 Flex lip-sync:** start from the tagged `pika-h3-ref2va.json` and add three nodes: `LoadAudio` titled `cs:audio`, `TrimAudioDuration` titled `cs:audio_start` (its `audio` from the `LoadAudio`, its `duration` linked to the `cs:duration` float), and `MiniMaxH3AddGuide` with `positive` and `latent` from the `MiniMaxH3ReferenceToVideo` node, the audio VAE, `frame_idx` 0, and the trimmed audio. Its `positive` output replaces the conditioning of the `BasicGuider`. Do not connect the vocal to `ref_audios` of the reference node: an audio reference only steers the voice and breaks identity, while the guide anchors the soundtrack so the face is generated to it. The adapter rejects a graph without the guide at frame 0 in front of the guider. Sampler, sigmas, LoRA, and models are the Ref2VA ones (`comfyui_locks.pika-h3-ref2va`).
- **SeedVR2:** `LoadVideo` `cs_video`, `Resize Image/Mask` `cs_scale` (`resize_type.multiplier`), `Post-Process SeedVR2 Output` `cs_color_correction`, the boolean *Split Latent* `cs_split`, the `KSampler` `cs_seed`, the save node `cs_output`. Denoise, sampler, and scheduler stay as in the template. The graph needs no prompt.
- **MiniMax Music 3:** the text encoder `cs_prompt cs_lyrics cs_duration`, the seed node `cs_seed`, the audio save node `cs_output`.
- **ACE-Step 1.5:** the `TextEncodeAceStepAudio1.5` node `cs_prompt cs_lyrics cs_duration` (prompt goes into `tags`), the `EmptyAceStep1.5LatentAudio` node `cs_duration`, the seed `PrimitiveInt` `cs_seed`, the audio save node `cs_output`.
- **VoxCPM clone:** the `VoxCPM_TTS` node `cs_prompt cs_seed`, the `LoadAudio` with the reference voice `cs_audio`, the `VoxCPM_VoiceCloning` node `cs_transcript`, the save node `cs_output`. Design: the same without `cs_audio` and `cs_transcript`.
- **Stable Audio 3:** the user-description primitive `cs_prompt`, the negative encoder `cs_negative`, the duration primitive `cs_duration`, the `KSampler` `cs_seed`, the audio save node `cs_output`.

Notes from test runs on a 16 GB GPU:

- `qwen-t2i` and `qwen-edit` take about 10–20 s per image. Put the image to edit first (`references[0]` sets the output size), then the other references.
- The `-quality` workflows are slower but cleaner (measured 2026-11-17): `qwen-t2i-quality` about 17 s for 1 MP, `qwen-edit-quality` about 25–30 s (turbo 10–15 s) with visibly more natural textures, `ltx-i2v-quality` about 40 s for a 2 s clip at 0.8 MP including model load. Use them for character references, face close-ups, hero keyframes, clip start frames, and final clip renders; keep the turbo/nvfp4 workflows for drafts and background stills. The 8-step sigma override (`node_inputs` on `459:502`/`459:484`) does not apply to the Qwen quality graphs; set `"459:458.steps"` there instead.
- **Local clip options** (batch item `params`, ComfyUI only; cloud providers ignore them):
  - The Wan 2.2 video model is image-to-video only and makes no sound; with it as the video model, lip-sync and first/last-frame clips run on their local defaults. Character names and ids in a Wan prompt are replaced by their `characters.yaml` description.
  - `quality`: `draft` (default) or `final`. LTX draft keeps the model's 0.8 MP; LTX final renders at the master size in multiples of 64 (1920×1088). Wan follows the start frame's aspect: draft 832×480, final 1280×720 (swapped for 9:16), multiples of 16; `turbo` (default `true`) switches the 4-step Lightning LoRAs, and `turbo: false` runs 20 steps at CFG 3.5, very slow on 16 GB.
  - `seedvr2`: after a `final` clip, `restore` (default, scale 1), `upscale` (LTX renders at half size, 960×576 for 1920×1080, and SeedVR2 scales ×2; Wan scales its 720p ×1.5), or `off` for a shot that looks oversharpened. `color_correction`: `lab` (default) or `wavelet`.
  - The SeedVR2 result lands next to the clip as `<clip>_upscaled.mp4`, with the clip's audio stream copied back (`-c copy`), so lip-sync clips keep their sound. The original is never overwritten. It uses the clip's seed and runs through the same cache and manifest. On an out-of-memory error it retries once with `split_latent: true`, then stops.
  - `generate` logs the catalog model, `quality`, turbo, size, seed, the SeedVR2 mode, and `color_correction` per item; `--dry-run` shows the same.
- Before queueing, the adapter checks every model file a workflow loads (`unet_name`, `vae_name`, `clip_name`, `lora_name`, `ckpt_name`) against `GET /object_info` and stops with a list of the missing files.
- `pika-h3-ref2va` took 87 s for a 2.3 s clip (56 frames, 1344×768) with two references, including model load (measured 2026-11-19). The graph rounds the duration up to 17n+5 frames at 24 fps and keeps its sound (SFX, dialogue, ambience). References are identity anchors, not a start frame: `references[0]` is `<Picture 1>` in the prompt. The prompt follows the Flex schema: six sections in this order, `subject_definitions` / `summary` / `retention_analysis` / `detailed_description` / `overall_soundscape` / `non_diegetic_music`; retention labels `fully_preserved`, `attribute_transfer`, `weak_reference`; `detailed_description` in `[Shot N]` blocks with time marks ("at about 1.5 seconds …"); reference images named `<Picture N>` in wiring order. The template's own prompt is a good example; `generate` renders a batch item's `flex` object into it and checks a raw prompt. `non_diegetic_music` is always `none - No music, no score, no melody of any kind.`: the score comes in post-production, and music that plays inside the scene goes in `overall_soundscape`. The aspect follows the project's master format (16:9 or 9:16). Audio references are rejected (they break identity); MiniMax H3 also takes up to 3 video and 3 audio references, which the adapter does not wire yet.
- `pika-h3-flf2va` took about 98 s (image-to-video, including the switch from the Ref2VA model) and 108 s (first/last frame) of ComfyUI execution for a 3 s 9:16 clip (73 frames, 736×1312 from a 928×1632 keyframe), measured 2026-11-20 on 16 GB with no out-of-memory error. The first frame matches the keyframe (PSNR about 30 dB, only grain and codec loss), and with the same image as end frame the clip returns to it.
- **Length of a Pika clip** (both variants): the adapter writes the item's `durationSeconds` into `cs:duration` as is (required; `frame_step`, `size_multiple`, and `megapixels` of the model are ignored), and the graph renders `round(seconds × 24)` frames, at least 5, rounded up to 17n+5 (`pikaFrames` in `packages/core/src/flex.ts`): 3 s → 73 frames, 4.4 s → 107, 5 s → 124, 8 s → 192.
- **FL2VA prompt schema** (`packages/core/src/fl2va.ts`), not the Ref2VA Flex schema; `generate` and the adapter reject a prompt that mixes them, in both directions. First the alignment line, then three sections, each header with its text on the same line: `integrated_multimodal_description:` (`[Shot N]` blocks; "The shot begins exactly on Picture 1 …"; time marks where something happens), `overall_soundscape:` (SFX, dialogue, ambience, and music that plays inside the scene), `non_diegetic_music: none - No music, no score, no melody of any kind.` Keyframes are `Picture 1` and `Picture 2`, without angle brackets. The alignment line is `How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot N) aligns with the <frames/24, two decimals>-second mark of the target video.` (5 s → `5.17`); without an end frame it ends after the Picture 1 part, and Picture 2 may not appear anywhere. `generate` writes the line itself: give a structured `fl2va` object (`style`, `shots`, `soundscape`), or a plain `prompt` that starts with `integrated_multimodal_description:`; a prompt that already has an alignment line must have the right marks. The graph stretches the first frame to the canvas and cover-crops the end frame, so `generate` stops when the two frames differ in aspect by more than 1 %.
- `pika-h3-ref2va-lipsync` took about 4.5 min for a 5.5 s line (141 frames, 1344×768) with one keyframe and a lead-only segment, including model load (measured 2026-11-20). Identity, set, and framing held, and the mouth followed the vocal with natural head motion. The prompt is a Flex prompt like Ref2VA: the sung words in quotes in the `[Shot 1]` block, "her lips follow the anchored vocal", `overall_soundscape` "Only her lead vocal, as anchored", and the usual `non_diegetic_music` none line. The clip rounds up to 17n+5 frames, so it can run a few frames past the vocal; that tail is silent.
- `qwen-bg-remove` works on a clear subject. On dark, low-contrast scenes it can return a fully transparent image, so generate cutouts on a plain background.
- `ltx25-lipsync-flf2v` (lip-sync model `ltx-2.5-lipsync`) takes about 48 s for a 4.7 s clip at 0.8 MP, `ltx-i2v` about 31 s for 4 s, `ltx-flf2v` about 45 s for 5 s. The lip-sync graph cuts the vocal stem itself: `audio` is `audio/stems/vocals.wav`, `audioStartSeconds` the line's start, `durationSeconds` the line plus about 0.3 s of the following pause. Frames round down to 8n+1, so the clip never outruns the audio and only that silent tail is dropped. The graph has no vocal separator; `generate` rejects the full mix. With one keyframe, the adapter uploads it as start and end frame.
- LTX prompts are short and concrete and say what should happen ("her mouth stays closed", "static camera"). Drafts render at 0.8 MP, finals at 1.9 MP (`megapixels`), in multiples of 64.
- `generateAudio` is for teasers, stingers, SFX, and voice-overs. It never replaces the song a video is made for.
- `music-ace` makes 30 s in about 11 s. Set `bpm`, `keyscale`, `language`, or `timesignature` with `node_inputs`, e.g. `{"cs_prompt.bpm": 110, "cs_prompt.language": "de"}`.
- `voxcpm-clone` takes about 10 s per sentence. Give the reference WAV as the batch item's `audio` and its exact words as `params.transcript`. Use the VoxCPM2 model, not 0.5B; the language follows the text.
- Write every number, year, time, abbreviation, and symbol out in words before TTS, e.g. in German "2077" → "zweitausendsiebenundsiebzig", "23:15" → "dreiundzwanzig Uhr fünfzehn", "z. B." → "zum Beispiel". `generate` rejects `audio.voice*` prompts with digits, symbols, or common abbreviations.
- Generate long texts one sentence or paragraph at a time and join them; short sections are more stable. On a slip or wrong stress, try up to 3 seeds. In a test, one seed dropped the first two words and two others were correct.
- `voxcpm-design` invents a voice: put the description in brackets right before the text, `(deep, calm male voice)Text`. Use it only to find a voice, then keep a good take as the reference WAV for `voxcpm-clone`.

## MiniMax H3 Ultimate Max

`h3-max.json` is the API export of [the_frizzy1's MiniMax H3 Ultimate Max · 12 GB](https://github.com/Thefrizzy1/The_frizzy1-Workflows/tree/main/workflows/minimax/h3-ultimate-max-12gb) v1.3.1 (workflow MIT; ST-232). One node holds every MiniMax H3 mode; its **Mode** combo picks one, and the graph loads only the H3 file and speed file the mode and **Speed** need. The adapter runs:

| Operation | Mode | Inputs it keeps |
|---|---|---|
| `text_to_video` | T2V | none |
| `image_to_video` | I2V (first frame) | `cs:start_image` |
| `first_last_frame` | First + last frame | `cs:start_image`, `cs:end_image` |
| `reference_to_video` | R2V (references) | `cs:ref_0` … (copies for more, into both Ref2VA passes) |
| a pose control video (text- or reference-to-video) | ControlNet (pose) | `cs:control_video` (+ references) |
| `image_to_video` with `guideFrames` (one to three) | Multiframe | `cs:ref_0` … (start frame, then the guide frames), `cs:guide_0` … one per guide frame |
| `text_to_video` or `image_to_video` with `extendVideo` | Extend (continue a clip) | `cs:extend_video`; no start frame |
| `video_ripple` (`rippleVideo`: a clip, one edited frame, its second) | Ripple (edit a clip) | none: the adapter adds a ComfyUI-WepeNerd `WN_RippleClip` (`cs:ripple_clip`) and the edited frame's `LoadImage` (`cs:ripple_edit`) and wires them into `cs:ripple_in`, `cs:ripple_frames`, `cs:ripple_sound`, `cs:ripple_apply` (ST-244) |

ComfyUI checks every loader before a run, also one the mode never reads, so the adapter removes every input loader the mode does not use, with its links. Last frame is not run yet.

**Multiframe** runs a clip with **Guide Frames**. The clip starts on the start frame and reaches each guide frame at its second. It runs the Ref2VA model, so the prompt takes the reference form: the start frame is `<Picture 1>`, guide frame n `<Picture n+1>`. In the main pass and the sound pass each picture has a `MiniMaxH3AddGuide`: the start frame's at frame 0 (added by the adapter), guide frame n's at `round(cs:guide_at_<n−1> × 24)`. The graph has three guides; the ones the clip does not use are cut out of the chain.

**Extend** runs a continued clip (**Frame Chaining**). The last 22 frames of the clip it continues and their sound guide the new clip from frame 0 (`cs:extend_sound` stays on), so the clip to continue needs a sound track. `durationSeconds` is the length of the generated clip, those 22 frames included. The prompt takes the base form.

Guide frames are refused together with a clip to continue or a control video, and both modes on any other graph.

**How it was built from the export.** The API export leaves out the input boxes, because the workflow opens with them bypassed. They are added back as loaders, wired as in the UI export: `13` First frame → `94:116.on_true`; `14` Last frame → `94:91:42.on_true` and `94:310:42.on_true`; `15`/`16` Reference 1/2 → `ref_images.ref_image_0`/`_1` of `94:92:53` and `94:311:53`; `17`/`18`/`19` Guide frame 1/2/3 → `image` of the guides `94:92:57`/`:61`/`:65` and `94:311:57`/`:61`/`:65`; `27` Video → `94:84.on_true`. Tags: the guide frames `cs:guide_0` … `cs:guide_2`, their *Guide n at (s)* floats `cs:guide_at_0` … `cs:guide_at_2` (`94:55`, `94:59`, `94:63`), the Video loader `cs:control_video` and `cs:extend_video`, *Extend: keep the clip's sound* `cs:extend_sound` (`94:85`), the Mode combo `cs:mode` (`94:1`), the prompt `cs:prompt` (`94:9`), the length `cs:duration` (`94:10`, the graph rounds it up to 17n+5 frames), `RandomNoise` `cs:seed` (`94:74`), the `ResolutionSelector` `cs:aspect` (`94:12`) and the first frame's `ImageScaleToTotalPixels` `cs:megapixels` (`94:118`), which both take `params.megapixels`, the Speed combo `cs:speed` (`94:140`), the Upscale combo `cs:upscale` (`94:104`), the *Better sound* boolean `cs:better_sound` (`94:325`), the Fun ControlNet apply node `cs:control_strength` (`94:93:36`), the save node `cs:output` (`82`). One file is changed: the ControlNet patch (`94:235`) is the Fun ControlNet Union **2.0** int8 file that the other control graphs and their locks use (ADR 0073), not the v1 patch of the export.

**Params.** `speed` and `upscale` name a choice of the graph's combo by its label, its name before the note in brackets, or a unique start (`MiniMax turbo`, `pi-H3 4 steps`, `None`; `Steppe 2x`, `RelayVSR 2x`, `Off`); the adapter sets choice and index together. Speed `MiniMax turbo` loads bf16 LoRAs made for the bf16 base; on the graph's `int8_convrot` base ComfyUI skips their `adaln_proj` patches (`shape '[96768, 8]' is invalid for input of size 260112384`), so turbo applies only partly and `doctor` warns. pi-H3 ships `int8_convrot` adapters that match the base; Pika Flex loads without the error. **Lip-sync** is not a Max mode: the graph has no audio guide anchored at frame 0 (`MiniMaxH3AddGuide`, ADR 0027), and an audio reference only steers the voice while identity drifts, so the adapter refuses audio. A lip-sync shot at full size runs `minimax-h3-pika-lipsync-full` (2.0 MP). `Steppe 2x on top` is refused: v1.3.1 scales its 2x frames back to the Megapixels size (the node "2x frames -> your Megapixels size"), so it gives the size `Off` gives (1920x1088 at 2.0 MP) and only costs time. `megapixels` is the output size (2.0 = 1920x1088 at 16:9), `better_sound` the sound pass, `max_references` as for Ref2VA. `node_inputs` may only address `cs:` tags; models, LoRAs and sampler follow the speed. `turbo`, `steps` and `ref_image_size` belong to the plain H3 graphs and are refused. A control clip runs at speed `None` (20 steps without a speed LoRA, ADR 0073); a depth control video runs `h3-*-control.json`, and a camera shot runs here from its keyframe (ADR 0076); only one on the reference route (`cameraRoute: reference`) runs plain `minimax-h3`.

**Node packs**: [ComfyUI-piFlow](https://github.com/Lakonik/ComfyUI-piFlow) 1.4.3+, [ComfyUI-Steppe](https://github.com/TensorForger/ComfyUI-Steppe) 1.4.1+ and [ComfyUI-WepeNerd](https://github.com/WepeNerd/ComfyUI-WepeNerd) (Ripple; ComfyUI refuses a graph with a missing node even when the mode never runs it), ComfyUI 0.47+.

**Files** (the export's `downloads.md` has every link): always `diffusion_models/minimax_h3_fl2va_pruned_int8_convrot`, `text_encoders/qwen3vl_32b_minimax_h3_nvfp4_awq`, `vae/minimax_h3_video_vae_int8_convrot`, `vae/minimax_h3_audio_vae_fp32`, `latent_upscale_models/steppe_h3_video_259M_4step`, `loras/pi_h3_1_5_4step_dwd_adapter_int8_convrot`; for reference-to-video, Multiframe and ControlNet `diffusion_models/minimax_h3_ref2va_pruned_int8_convrot`; for `minimax-h3-max` the turbo LoRAs `loras/minimax_h3_fl2v_turbo_8step_v1.2_768p_comfyui_bf16` and `loras/minimax_h3_ref2v_turbo_8step_v1.1_768p_comfyui_bf16` (lightx2v/Minimax-h3-Turbo); for `-draft` `diffusion_models/relayvsr_x2_lightx2v_int8_convrot` and `vae/relayvsr_flash_vae_x2_fp32`; for pose control `model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_int8_convrot`, `checkpoints/sdpose_wholebody_fp16`, `diffusion_models/rt_detr_v4-x-hgnet_fp16`; for Ripple the LoRAs `loras/pika_h3_flex_fl2va_v1_bf16` and `loras/minimax_H3_Ripple-v1` and the ComfyUI-WepeNerd node pack (all `.safetensors`). `doctor` reports a missing Ripple LoRA or node pack. The graph only reads the files its mode and speed use; a missing one stops the run with "Model in folder … not found". License: the MiniMax H3 Community License excludes the EU, the UK, South Korea and the US (a licence there on request from MiniMax); coreslopper ships no weights.

## Ideogram 4.6 Dev

`ideogram-4.6` runs Ideogram 4.6 Dev locally: strong at typography, posters, and lettering. It is the local default for `text_to_image` and `image_edit`, chosen for its license (below): Qwen Image 2.1 moved to a research-only license. `character_sheet` and `background_removal` stay on Qwen (a two-view sheet lost the face on Ideogram in the model bench of 2026-12-12); pick another model in the board wizard or with `model_choice` if your license situation needs it. For text that must appear exactly as written, turn Magic Prompt off (`node_inputs: {"6.value": false}`). In an edit, the prompt describes only the change, one change per run, with Magic Prompt on.

How the edit works (ComfyUI's `nodes_ideogram4.py`, `nodes_edit_model.py`, `ldm/ideogram4/model.py`): `ReferenceMultiLatent` encodes every reference at its own size (`keep resolution`) and returns the first one times zero as the latent, so the edit samples from fresh noise at the size of `references[0]`; nothing of the plate is denoised. The references become tokens after the text (`[text, references, image]`), each grid one position past the previous one; there is no weight per reference, only the order, and the model treats image 1 as the image being edited. The node takes up to 100 references; the Ideogram API allows 5. Magic Prompt (Qwen3-VL with the LoRA) sees the references at most 1024 px and writes a JSON edit caption; `Ideogram46Snapback` pastes back every pixel whose blurred difference to image 1 stays under 15/255. Person keyframes from a plate and character refs lose identity and scale on every variant (model bench 2026-12-12, [docs/providers.md](../docs/providers.md)); `ideogram-4.6-quality` is for when you want 24 steps or Snapback off, not a fix for that.

Model files (from the ComfyUI templates; `doctor` and the adapter report missing ones):

| File | ComfyUI folder |
|---|---|
| `ideogram_4.6_int8_convrot.safetensors` | `models/diffusion_models` |
| `qwen3vl_8b_int8_convrot.safetensors` | `models/text_encoders` |
| `qwen3vl_8b_ideogram_4.6_magic_prompt_lora_bf16.safetensors` | `models/loras` |
| `flux2-vae.safetensors` | `models/vae` |

On 16 GB of VRAM: the templates are laid out for 24 GB. The int8 model and text encoder do not fit together, so ComfyUI offloads them in turn (the first run and every Magic Prompt rewrite take longer). The bf16 weights do not fit; use the int8 pair.

**License.** The Ideogram 4.6 weights are under the *Ideogram 4.6 Non-Commercial* license. Commercial use is allowed only below USD 1 million annual revenue, including affiliated companies; offering the model as an API or hosted service needs a separate agreement with Ideogram. coreslopper ships no weights and only the workflow files; you download the weights yourself and are responsible for your own license.

Qwen Image 2.1 (`qwen-image`, `qwen-image-quality`, and the `character_sheet` and `background_removal` defaults) is under the *Qwen Research License*: research and evaluation only; commercial use needs a separate agreement with Alibaba. Earlier Qwen Image releases were Apache 2.0.

## Select the backend

In `projects/<slug>/project.yaml`:

```yaml
providers:
  image: comfyui      # Qwen stills, edits, character sheets, cutouts
  video: comfyui      # MiniMax H3 + Pika Flex clips, LTX text-to-video, SeedVR2
  lipsync: comfyui    # MiniMax H3 + Pika Flex lip-sync; the default when video is comfyui
  # audio: comfyui    # speech, sound, music; comfyui is the default
```

Another local model for a group or one operation goes into `model_choice` (the board wizard writes it), e.g. `video: { provider: comfyui, model: ltx-2.5-quality }`. `npm run cli -- models projects/<slug>` prints what every operation runs on.

A single batch can also run on ComfyUI with `npm run cli -- generate <project> --batch <file> --provider comfyui` (lip-sync keeps its own provider). Run `npm run cli -- doctor` first. It shows whether ComfyUI is reachable and which operations each workflow fits.

## Adding a workflow

1. Build and test the workflow in ComfyUI.
2. Give the nodes the adapter must fill a title tag (right-click a node > Title). The table below lists the tags.
3. Save the workflow with **Workflow > Export (API)**, not the normal Save, and put it in `workflows/<name>.json`.
4. Add it to `config/models.yaml`: as a new catalog model (`provider: comfyui`, an `id`, a `label`, and under `operations` the operation it does with `model: <name>` and its params), or as another operation of an existing model. Mark it `default: true` only to make it the local default of that operation, and take the flag off the old one.
5. Run `npm run cli -- doctor` (the workflow fits its operation, the catalog names it) and `npm test` (the catalog test checks every entry against its file). Compare it with the current model in the bench before it becomes a default.

Upstream, a new workflow is the file plus its catalog entry in one change; a workspace gets both with `update`.

## Title tags

| Tag | Node to tag | Input set |
|---|---|---|
| `cs_prompt` | Positive text node (`CLIPTextEncode`, a string primitive, a music caption, a TTS node) | `text` / `prompt` / `caption` / `tags` / `value`. **Required.** |
| `cs_negative` | Negative text node | `negative_prompt` / `text` / `value` |
| `cs_start_image` | `LoadImage` for the start frame or the image to edit | `image` (uploaded by the adapter) |
| `cs_end_image` | `LoadImage` for the end frame (FLF2V; lip-sync gets the start frame again when there is only one) | `image` |
| `cs_references` | A node with an autogrow image input (Qwen `images.image_N`) | The adapter adds a `LoadImage` per extra reference and links it to the next free slot |
| `cs_audio` | `LoadAudio` for the driving vocals, or the reference voice in a voice-clone workflow | `audio` (uploaded by the adapter) |
| `cs_transcript` | Voice-clone node with the reference transcript | `prompt_text` / `transcript` / `reference_text`, set to the `transcript` param (required) |
| `cs_resolution` (alias `cs_aspect`) | `ResolutionSelector` | `aspect_ratio` from the output size, plus `megapixels` and `multiple` when those params are set |
| `cs_ref_0` … `cs_ref_<n>` | `LoadImage` per reference image of a reference-to-video graph, linked to numbered slots (`ref_images.ref_image_N`) | `image` (uploaded by the adapter). Slots are filled in order; missing ones are added and linked to the next slot of the node `cs_ref_0` feeds, extra ones are removed with their links |
| `cs_audio_start` | `TrimAudioDuration` | `start_index`, set to the batch item's `audioStartSeconds` (default 0) |
| `cs_seed` | Sampler, `RandomNoise`, or a seed node | `seed` / `noise_seed` |
| `cs_width`, `cs_height` | Latent or size node | `width`, `height` |
| `cs_frames` | Latent or image-to-video node | `length` / `frames` / `num_frames` |
| `cs_duration` | A seconds input | `seconds` / `duration` / `max_duration` / `value` |
| `cs_fps` | Frame-rate node | `frame_rate` / `fps` / `value` |
| `cs_lyrics` | Music text encoder | `lyrics`, set to the `lyrics` param (empty when unset, so demo lyrics never leak) |
| `cs_video` | `LoadVideo` for the clip to restore or upscale | `file` (uploaded by the adapter) |
| `cs_scale` | Resize node | `resize_type.multiplier`, set to the `scale` param |
| `cs_color_correction` | SeedVR2 post-processing | `color_correction_method`, set to the `color_correction` param |
| `cs_split` | Boolean primitive that splits the latent into temporal chunks | `value`, set to the `split_latent` param |
| `cs_turbo` | Boolean primitive that switches a fast-sampling LoRA (the H3 graphs' `cs:lightning` is an alias) | `value`, set to the `turbo` param |
| `cs_steps` | Steps primitive | `value`, set to the `steps` param |
| `cs_ref_image_size` | MiniMax H3 reference-to-video node | `ref_image_size`, set to the `ref_image_size` param (`max` for camera shots) |
| `cs_control_video` | `LoadVideo` of a blockout's control video in the H3 Fun ControlNet graphs | `file` (uploaded by the adapter) |
| `cs_control_strength` | `MiniMaxH3FunControlNetApply` | `strength`, set to the blockout's control strength (0–1.5, default 1) |
| `cs_output` | The save node | `filename_prefix` is set to `coreslopper/<workflow>/<request hash>`. Only its outputs are downloaded. Its class decides the output kind: `Save…Image` = image, `Save…Audio` = audio, anything else = video. |

Tags may be written `cs_prompt` or `cs:prompt`; both are the same tag. A node can carry several tags separated by spaces, for example `cs_width cs_height cs_frames` on an LTX latent node. Tag the node that holds the value. If the input is connected to another node, tag that source node instead.

A video workflow needs `cs_frames` or `cs_duration` when a batch item has `durationSeconds`. With `frame_step` set, a `cs_duration` value is chosen so that a workflow computing `1 + floor(fps × s / 8) × 8` frames still covers the shot.

The output kind and the input tags decide which operations a workflow fits:

| Output | Input tags | Operations |
|---|---|---|
| image | none | `generateImage` |
| image | `cs_start_image` | `editImage` |
| audio | none, or `cs_audio` (+ `cs_transcript`) as reference voice | `generateAudio` |
| video | none | `textToVideo` |
| video | `cs_start_image` | `imageToVideo` |
| video | `cs_start_image`, `cs_end_image` | `firstLastFrameToVideo` |
| video | `cs_start_image`, `cs_audio` (+ `cs_end_image`) | `lipSync` |
| video | `cs_video` | `upscaleVideo` (no prompt needed) |
| video | `cs_ref_0` (…`cs_ref_<n>`) | `referenceToVideo` |

A batch item for another operation is rejected before anything is queued.

## Adapter params

Set these under an operation's `params` in `config/models.yaml`, or per batch item:

| Param | Meaning |
|---|---|
| `fps` | Frame rate the workflow renders at. Default 24. It is written to `cs_fps` only when you set it. |
| `frame_step` | Rounds frame counts up to `step × n + 1`. LTX needs 8. |
| `size_multiple` | Rounds width and height to a multiple. The LTX models use 64. |
| `megapixels` | Scales the target size to this many megapixels, keeping the aspect. LTX: 0.8 for drafts, 1.9 for final renders. |
| `width`, `height` | Override the project's master size, e.g. render at 1280×704 for drafts. |
| `lyrics` | Lyrics for `cs_lyrics` (music workflows). |
| `transcript` | Exact text of the reference voice for `cs_transcript` (voice clone). |
| `scale`, `color_correction`, `split_latent` | SeedVR2: resize multiplier, color transfer method, temporal chunking. Set by `generate` from the clip options. |
| `turbo` | Boolean for `cs_turbo`, e.g. Wan's 4-step LoRAs and the H3 turbo switch. |
| `steps` | Sampling steps for `cs_steps`, e.g. 20 for camera shots. |
| `ref_image_size` | H3 `ref_image_size` for `cs_ref_image_size`, e.g. `max` for camera shots. |
| `max_references` | Reference-to-video: images allowed per item. Default 4, hard limit 9. |
| `node_inputs` | Set any other value: `{"cs_sampler.steps": 30, "12.cfg": 3.5}`. Keys are `<node title tag or node id>.<input>`. |

Any other param is an error, so typos do not pass silently.

## vast's MiniMax H3 workflows

`vast/` holds the workflows of the `vast` provider ([ADR 0059](../docs/adr/0059-rented-gpu-on-vast.md)), which runs vast.ai's MiniMax H3 ComfyUI template on a rented GPU. They ship with the workspace like `workflows/`: the template's own graphs (Export API from a rental of template `6c54167e40e8ceed220393d585126a1c`, ComfyUI 0.44.0, workflow templates 0.11.101), unchanged except for their `cs:` title tags. When vast changes its template, export and tag them again. The local `minimax-h3` runs copies of four of them from `workflows/` (ST-209): change both files together.

| File | Operations | Catalog model | Built from |
|---|---|---|---|
| `h3-t2v.json` | `text_to_video` | `minimax-h3` | `video_minimax_h3_t2v` (the FL2VA graph without a frame) |
| `h3-i2v.json` | `image_to_video` | `minimax-h3`, `minimax-h3-fhd` | `video_minimax_h3_i2v` |
| `h3-flf2v.json` | `first_last_frame` | `minimax-h3`, `minimax-h3-fhd` | `video_minimax_h3_multiframe_reference` (ST-208): the reference-to-video model with the start frame as `ref_image_0` and a `MiniMaxH3AddGuide` at `frame_idx` 0, the end frame as `ref_image_1` and a guide at `-1` (the last frame); the template's three keyframes at fixed seconds are cut to these two |
| `h3-ref2va.json` | `reference_to_video` (1–4 reference images, up to 9) | `minimax-h3` | `video_minimax_h3_r2v` |
| `h3-t2v-control.json`, `h3-ref2va-control.json`, `h3-t2v-control-pose.json`, `h3-ref2va-control-pose.json` | `text_to_video`, `reference_to_video` with a control video | `minimax-h3` with a control item (ST-227) | A blockout clip's control graphs (ADR 0073, feature `blockout-control`): the ST-215 graphs with the Fun ControlNet Union 2.0 int8 patch and one `MiniMaxH3FunControlNetApply`; the depth graphs wire `LoadVideo` straight to the apply node with the blockout's depth video, the pose graphs keep the SDPose and RT-DETR subgraph on the blockout's grey preview (ST-225) |
| `h3-ref2va-lipsync.json` | `lipsync` | `minimax-h3-lipsync` (`providers.lipsync: vast`), `minimax-h3-fhd-lipsync` | `video_minimax_h3_r2v` with one reference slot, plus `LoadAudio` (`cs:audio`), `TrimAudioDuration` (`cs:audio_start`, its duration linked to `cs:duration`), and a `MiniMaxH3AddGuide` at `frame_idx` 0 between the reference-to-video conditioning and the guider: ADR 0027's graph without the Pika LoRA |

Tags: `cs:prompt` on the MiniMax H3 node (t2v, i2v) or the prompt string (r2v), `cs:seed` on `RandomNoise`, `cs:duration` on the duration float, `cs:aspect` on `ResolutionSelector`, `cs:output` on `SaveVideo`, `cs:start_image`/`cs:end_image` on the frames, `cs:ref_<n>` on the reference images, `cs:lightning` (also tagged `cs_turbo`) on the template's Lightning switch, `cs_steps` on the full-step Int, and `cs_ref_image_size` on the MiniMax H3 reference-to-video node. The four control graphs add `cs:control_video` on `LoadVideo` and `cs:control_strength` on the `MiniMaxH3FunControlNetApply` node; they run a clip of a blockout shot (ADR 0073, feature `blockout-control`; ST-227), where `cs:control_video` receives the blockout's `<shot>.depth.mp4` (depth) or grey preview `<shot>.preview.mp4` (pose) and `cs:control_strength` its strength (0–1.5, default 1). Their model files are locked in `comfyui_locks.h3-ref2va-control`, `h3-ref2va-control-pose`, `h3-fl2va-control`, and `h3-fl2va-control-pose` (the patch for every control graph, plus SDPose and RT-DETR for the pose graphs). The graphs keep their template defaults; a camera shot (a storyboard clip with `cameraShot`, ADR 0072; prompt in `ai-clips` `h3.md`) sets `turbo: false`, `steps: 20` and `ref_image_size: "max"` through the tags while every other clip keeps its workflow. A reference-to-video graph with `cs:start_image` is a first/last-frame graph: it needs both frame tags instead of `cs:ref_0`, and the adapter rejects it unless the start frame is `ref_image_0` with a guide at `frame_idx` 0 and the end frame `ref_image_1` with a guide at `-1`, chained into the guider. Its prompt takes the reference form, the frames as `<Picture 1>` and `<Picture 2>`.

The adapter tells these graphs from Pika's by their sigmas: a MiniMax H3 graph without `ManualSigmas` is plain H3. It checks their tags like Pika's (a frame tag only where the graph loads that frame), keeps sampler `res_multistep` on one `BasicScheduler` `simple`, and loads only the files in `comfyui_locks.h3-ref2va`, `h3-fl2va`, and the control keys (`h3-ref2va-control`, `h3-fl2va-control`, and their `-pose` halves) of `config/models.yaml`: the diffusion models, text encoder, VAEs, and Lightning LoRAs the template downloads, plus the control patch and, on the pose graphs, SDPose and RT-DETR. The control graphs run 20 steps without turbo. The Lightning switch is on only in the catalog's Full HD clips (`minimax-h3-fhd`); it is `node_inputs: { "cs:lightning.value": true }` (8 steps for the FL2VA graphs, 4 for the reference-to-video graphs, first/last frame included, instead of 20), which a bench target can set as well. A lip-sync graph needs the vocal on the frame-0 guide into the guider, never on `ref_audios`. Size: `ResolutionSelector` in the master format's aspect at `params.megapixels` (0.9 in the default models, as ST-070 ran it; 2.07, Full HD, in `minimax-h3-fhd` and `minimax-h3-fhd-lipsync`, rendered as 1952x1120; the template exports 0.4); length: the shot's `durationSeconds`, rounded by the graph to 17n+5 frames at 24 fps, at most the catalog model's `maxDuration` (10 s, 15 s for the Full HD clips). `node_inputs` reach only `cs:` tags.

## Server

The adapter talks to `COMFYUI_URL` (default `http://127.0.0.1:8188`). Under WSL, a ComfyUI server running on Windows is usually reachable at `localhost` when WSL uses mirrored networking. Otherwise, start ComfyUI with `--listen` and use the Windows host IP.

| Variable | Default | Meaning |
|---|---|---|
| `COMFYUI_URL` | `http://127.0.0.1:8188` | ComfyUI server |
| `COMFYUI_TIMEOUT_MS` | `3600000` | Maximum wait for one generation |
| `COMFYUI_WORKFLOWS_DIR` | `comfyui/workflows` | Alternative workflow folder |
| `COMFYUI_RESTART_COMMAND` | none | Shell command that restarts the server (see "Stuck queue") |

Images and audio are uploaded to ComfyUI's `input/coreslopper/` folder. Results are downloaded into the generation cache like cloud results. The cache key includes the workflow file's content, so editing a workflow regenerates.

## Stuck queue

When jobs stay in `queue_pending` and `queue_running` is empty, the server's prompt worker has died while HTTP still answers; restart the server. `POST /free` releases VRAM between heavy phases, but only while the queue is idle and the last job ended cleanly; after it, confirm that a submitted job reaches `queue_running`. `npm run cli -- comfy status` shows the server, both queue counts, VRAM, and the outcome of the last prompts. How the server is restarted differs per machine, so the command comes from `.env`: `COMFYUI_RESTART_COMMAND=.local/comfyui-restart.sh` (a script in the workspace's gitignored `.local/` folder that stops the server, starts it, and returns once it answers). `npm run cli -- comfy restart` runs it, and `queue run` runs it by itself when a generation fails or hangs past `--timeout`.

`npm run cli -- comfy restart --if-stuck` watches the server before it restarts: a check every 30 s for 3 minutes. A check is stuck when `/queue` does not answer within 10 s, or when at least one prompt is pending, none is running, and the same prompt stays first in the queue. It restarts only when every check of the window is stuck and prints which rule held; the first healthy check ends it with "not stuck" and no restart. A slow answer while a large model loads is therefore not a reason to restart, and a running prompt never is: a hung generation is the queue run's `--timeout`. When `COMFYUI_RESTART_COMMAND` is set, the watchdog round (`watch`, see [docs/board.md](../docs/board.md#the-watchdog)) runs the same check and logs a restart under the board's **Activity**. Call `comfy restart --if-stuck` from your own scripts instead of a check of your own. `Fault failed: 2` (`VRAM Allocation failed (non OOM)`) on a single job is VRAM pressure from a large edit; it passes on retry, and fewer references per edit avoid it.
