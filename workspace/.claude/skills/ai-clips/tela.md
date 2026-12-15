# Generating on the tela provider

Read this when an item resolves to provider `tela` (`npm run cli -- models`). Prompts follow `h3.md` (MiniMax H3)
or `ideogram.md` (Ideogram 4.6); this file covers what differs from ComfyUI. Setup and the model sets:
`docs/providers.md`, "tela".

## Before a batch

- `generate` checks the model files of every tela item first and names a missing set with its install command;
  nothing runs until they are there. Then it starts the workspace's Tela server, or uses the one at `TELA_URL`. The
  first start loads the models for many minutes.
- **A model change costs minutes.** Tela loads one checkpoint, text encoder and LoRA at a time. `generate` runs the
  items of a batch grouped by those settings, but a batch that mixes stills and clips, or base and reference clips,
  still restarts the server between groups. Queue stills in one batch and clips in another; keep reference-to-video
  clips together.
- A server the user started themselves is never restarted, and its LoRA and text encoder cannot be checked: a
  batch that needs several start settings is refused, one that needs one prints the `tela serve` flags. Pass that
  to the user; split the batch by start settings rather than starting a second server.

## Clips

- A clip runs at most **27 s** (24 fps, frames rounded up to 17n+5). Longer shots are cut into several clips.
- Lip-sync (`tela/minimax-h3-lipsync`): the keyframe as the only reference and the vocal segment as `audio`
  (or the stem with `audioStartSeconds` and `durationSeconds`); the prompt as in `h3.md`, "Lip-sync to a given
  audio".
- Reference-to-video takes up to 9 images, 3 videos, 3 audio files, 12 files in all.

## Which tool

| Need | Tool | Item fields |
|---|---|---|
| A character, a character state or a set appears in two or more reference-to-video clips | **Reference Module** | `modules` on `referenceToVideo` |
| A local defect in one place of a good clip | **Clip Edit**, mask | `editVideo`, `edit: mask`, `box` |
| A soft or drifting face | **Clip Edit**, face fix | `editVideo`, `edit: face_fix`, `box` |
| The whole frame changes and the motion stays | **Clip Edit**, prompt | `editVideo`, `edit: prompt` |
| The project's character takes over the motion of the project's own footage | **Clip Edit**, swap | `editVideo`, `edit: swap`, `references` |
| A change made in a few frames carries through the clip | **Clip Edit**, keyframes | `editVideo`, `edit: keyframes`, `frames` |
| A good take needs more seconds, within its storyboard slot | **Clip Extension** | `extendVideo`, `durationSeconds` |
| The picture is good and the sound is not (never a lip-sync shot) | **Clip Dub** | `dubVideo`, prompt |
| The motion or layout of a clip of the project decides the motion; a pose track's control clip for dance and gesture | **Control Video** | `control` on a clip item |
| The shot needs the full master size, on request only | **Restore Pass** | `params.restore: upscale` |

Every row takes `source` from the project's own clips or footage; an example item of each is below.

## Clips that exist

Tela works on a clip of the project: `source` is a clip or footage file inside the project (never changed, at most 27 s).

```json
{ "operation": "editVideo", "role": "video.edit", "source": "assets/clips/shot-004.mp4", "edit": "mask",
  "box": { "x": 0.3, "y": 0.1, "width": 0.3, "height": 0.4 }, "prompt": "a red scarf around her neck", "out": "assets/clips/shot-004-v2.mp4" }
```

- `edit`: `prompt` (partly regenerates the whole clip), `mask` (only the `box` or a `mask` file; white is edited),
  `face_fix` (needs a box or mask around the face), `swap` (`references`: 1 to 4 images of the character; needs
  `model_choice.video_edit` `tela/viggle-remake`), `keyframes` (`frames`: edited stills with their seconds; also
  Viggle Remake). `strength` 0.05 to 0.95. Use it for a wrong hand or a soft face instead of a new seed.
- `extendVideo` (`durationSeconds` 1 to 27, plain sentences in the prompt) and `dubVideo` (the prompt says what is
  heard, as the soundscape and speech fields of an H3 prompt do) need a recent Tela; a lip-sync shot is generated
  again instead of dubbed.
- `control: { "video": "assets/poses/<id>.control.mp4", "type": "pose" }` on a clip item steers its motion; the
  prompt describes the scene and never says "skeleton" or "guide". `pose-control` makes the file from a pose track.

## Reference modules

A character, a character state, or a set that recurs across many clips can be baked once into a **Reference
Module** and reused, instead of sending its images with every clip:

```json
{ "operation": "referenceToVideo", "role": "video.reference_to_video", "references": ["assets/keyframes/shot-012.png"],
  "modules": [{ "images": ["characters/mara/front.png", "characters/mara/side.png"], "subject": "character", "description": "Mara, the courier" }],
  "durationSeconds": 4, "h3": { … } }
```

- `subject` is `character`, `character_state`, or `set`; `images` 1 to 9 pictures of that one subject. The first
  clip bakes the module with the Tela of this computer (`tela refmod`, seconds); every later item with the same
  images reuses it from the cache.
- A module carries no `<Picture N>` label: the prompt names its subject in words, as its `subjects` definition
  does. Only the `references` are counted as pictures.
- A Tela on another computer cannot read baked modules: there the module's images go along as ordinary references
  (counted after `references`), and `generate` says so.

## The restore pass

Only on request: `"params": { "restore": "upscale" }` renders the clip at half the master size and RelayVSR scales
it up by 2 to `<clip>_upscaled.mp4` with the clip's sound; point the storyboard at that file. It needs the
`relayvsr` model set. Tela upscales by 2 only, so `restore: "restore"` and `params.seedvr2` are refused.

## Stills

Keyframes and edits run on Ideogram 4.6 (`ideogram.md`). Character sheets and background removal stay on ComfyUI:
`generate` asks Tela to free the GPU before such an item.
