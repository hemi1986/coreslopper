---
name: ai-clips
description: Use when generating AI keyframes, image-to-video clips, or lip-sync clips for storyboard shots, enforcing character references, estimating cost, caching generations, and logging a manifest.
license: MIT
---

# AI Clips

## When to use

- A storyboard shot has `source: ai-clip` or a mixed shot has an AI layer.
- The user wants a keyframe, an image edit, or an image-to-video clip.
- A character or style reference must be carried into a generated shot.

## Inputs

- `storyboard.yaml`, `style.yaml`, `characters.yaml`
- `assets/references/` for user-provided moodboards and composition references
- `config/models.yaml` and `project.yaml`
- `comfyui/README.md` when any provider is `comfyui`
- The prompt guide of each item's model, by the table in step 2
- The Shot Library (`.claude/skills/h3-camera-shots/`) and the shot's recipe when a shot names a `cameraShot`
- [`blockout.md`](blockout.md) and `assets/blockouts/<shot>.json` when a shot plans a blockout (`blockout: true`)
- `packages/providers` and the `npm run cli -- generate` command
- `docs/glossary.md`

## Process

In the `assets` stage a runner does one asset package `batch:<n>`: the keyframes and clips of the package's shots and the reference images those shots need, nothing of the other batches. Queue them with `npm run cli -- queue add projects/<slug> --kind keyframe|clip --shots <the package's shots>`; read their storyboard blocks with `npm run cli -- storyboard projects/<slug> --shots <ids>`.

1. Read the shot's prompts, style refs, character refs, and continuity refs (`refs.plate`, `refs.props`, `refs.states`). If the shot names a character, plate, prop, or state without a reference image, stop and create it first (`character-bible` for states, `style-bible` for plates and props), and let it pass the review loop of step 6 before any keyframe derives from it. Pick any user-provided moodboard or composition references from `assets/references/` and pass their project-relative paths in the batch `references` array.
2. **The model is the user's; you pick the operation.** Every item names an operation; the model of each operation is the shot's `model_choice`, else the project's `model_choice` in `project.yaml`, else the default of the group's provider in the catalog of `config/models.yaml`, else the local default (ADR 0062). A shot marked `hard: true` runs its clip and lip-sync on the project's hard pick (`model_choice.video_hard`, `lipsync_hard`) when there is one; when a shot turns out hard while you build it (fast motion, three or more people, small faces, a crowd), add `hard: true` and a short `hard_reason` to it before you queue its clip. Run `npm run cli -- models projects/<slug> [--shot <id>]` before writing prompts (with `--shot` it also names which pick the shot runs on and why): it prints the provider and model of every operation (`generate --dry-run` prints them per item), and the prompt form follows that model, not the project's provider. Read the guide of the model each item resolves to before writing its prompt:
   | Resolved model | Prompt guide |
   |---|---|
   | Plain MiniMax H3 (every `vast` model, local `minimax-h3`) and MiniMax H3 Max (local `minimax-h3-max`) on a speed that is not a Pika LoRA (presets `turbo`, `fast`, `draft`, `plain`) | [`h3.md`](h3.md): the `h3` object, including camera-shot and blockout clips |
   | MiniMax H3 Max (local `minimax-h3-max`) on speed Pika Flex or Pika Flex Turbo (presets `pika`, the default, and `quality`) | the Flex and FL2VA bullets below; `h3.md` for what a camera-shot, blockout, guide-frame or continued clip needs |
   | Ideogram 4.6 (`comfyui`) | [`ideogram.md`](ideogram.md) |
   | LTX, Wan, Qwen, cloud models | the plain-text rules below |

   Provider `vast` adds [`vast.md`](vast.md). A hand-written item takes the operation and role of the table below and `"shot": "<shot id>"`, so the shot's choice reaches it; the role only names what the item is for. A shot gets its own `model_choice` only when the user asks for one in a shot round (storyboard skill). Route each clip by its keyframes and lip-sync:
   | Shot | Operation | References | Role |
   |---|---|---|---|
   | Lip-sync | `lipSync` | the keyframe as `<Picture 1>`, then up to 3 identity references (an LTX lip-sync model: start frame, optional end frame) | `video.lipsync` |
   | Movement with a fixed target (turn, sit down, draw a weapon, push into a close-up) | `firstLastFrameToVideo` | start frame, end frame; both show the face cleanly | `video.first_last_frame` |
   | One keyframe (default for every clip without lip-sync) | `referenceToVideo` | the keyframe as `<Picture 1>`, then up to 3 character state or prop references when a detail must hold | `video.reference_to_video` |
   | One keyframe, the clip `queue add --kind clip` builds | `imageToVideo` | start frame | set by `queue add` |
   | No keyframe: atmosphere and establishing shots only, never a recurring character | `textToVideo` | none | `video.text_to_video` |
   | No keyframe, but characters, props, or a set must stay exact; one continuous camera move with sound | `referenceToVideo` | 1–4 reference images (up to 9), identity anchors | `video.reference_to_video` |

   MiniMax H3 Max (`minimax-h3-max`, one graph for every H3 mode) is the local default for every clip, lip-sync and Ripple included, in music videos and episodes alike, and the only model for guide frames (Multiframe) and chaining by Extend. Its default preset `pika` runs the Pika Flex LoRA at about 1 MP, as the earlier MiniMax H3 + Pika Flex models did (`minimax-h3-pika`, `minimax-h3-pika-lipsync` still read as it). The prompt form follows its speed, which `models` prints: Flex and FL2VA on a Pika speed, the H3 Prompt (`h3.md`) on any other; the graph takes all three. Its speed or LoRA, size and upscale are settings of the user's pick (a preset such as `quality`, `pika` or `draft`, or single `settings`; ADR 0077): never change them, never put them into an item's `params`, and never pick another model because of a shot type. A shot that needs more than the basic pick gives is marked `hard` and runs on the user's hard pick (`model_choice.video_hard`); `models <project> --shot <id>` prints what a shot runs with. The Max model, plain MiniMax H3, LTX, Wan and the cloud models are the user's choice of video model. Reference-to-video runs locally, on vast, and on Higgsfield (Happy Wan, with clip sound); a fal or Topview project runs it locally.

   Clip rules for every non-lip-sync shot: 3–6 s with one clear action. Keep important faces large in frame. A wide shot with several people gets 2–3 s of minimal motion, or stays a still with a slow zoom in the edit.

   Prompts are short and concrete; long scene descriptions make the result worse. The local LTX models run distilled at CFG 1, so a negative prompt has no effect: write what should happen instead ("her mouth stays closed", "static camera", "calm, natural expression"). A batch item's `negativePrompt` reaches the cloud models (`negative_prompt`; Higgsfield and Topview need `send_negative_prompt: true`) and local stills (`cs_negative`); `generate` rejects it for local clips.
   - Non-lip-sync prompts start with "Preserve the exact characters, faces, clothing and lighting from the input image." and describe motion precisely and calmly ("smooth, natural movement, steady camera"). These workflows generate their own sound, which the edit discards; where nobody speaks, add "Nobody speaks, mouths stay closed."
   - Cloud and LTX lip-sync prompts are 2–3 sentences (lip-sync on MiniMax H3 Max takes a Flex prompt, see below): shot size and camera, "speaks/sings the audio with accurate lip sync", the exact words in quotes, one note on expression. Template: `Close-up, static camera. She softly speaks the audio with accurate lip sync: "<text>". Calm, natural expression, eyes on camera.` Frame close-up or medium close-up, face large, static camera.

   On `comfyui` the generation runs locally from the workflow the catalog model names (`comfyui/workflows/<workflow>.json`, shipped with the workspace). It costs $0; stills take seconds, LTX clips about a minute per 3 s, MiniMax H3 Max clips on the default preset about 3.5 min per 5 s (a larger preset or the sound pass takes longer; `models` prints the preset and its hint), so keep clip batches small. Run `npm run cli -- doctor` first; if ComfyUI is unreachable or the workflow is missing, stop with a credential-class hard stop. Local specifics:
   - `editImage` on `qwen-edit` takes up to 16 references; `references[0]` is the image that is edited and sets the output size. On a 16 GB GPU keep `qwen-edit-quality` items at 4 references or fewer: with 5 its reference cache grows past the VRAM and ComfyUI fails sporadically with `Fault failed: 2`. Split a heavier edit into two passes. A single `Fault failed` passes on retry; when the queue stops moving, restart ComfyUI (`comfyui/README.md`).
   - **Keyframe from a plate** (the shot names `refs.plate`): `editImage` with `references` in this order: the plate, then per character its state reference (or its sheet when the shot names no state), then the prop references. The prompt says what goes where, by image number: "Insert the robot from image 2 standing on the floor in front of the shelf in image 1; put the Walkman from image 3 on the shelf beside him; the red cable runs from his open chest hatch to the Walkman. Keep the room, camera, and light of image 1 unchanged." Paths are relative to the project; canon files of an episode are `../<series>/...`. A rendered plate – filed by `world plates` from a set world – is a plate like any other here: the same edit, the same references. Shots in the same plate then share geometry and light; screen text and other shot-specific edits follow as a second edit of this keyframe.
   - `image.background_removal` (`editImage`, one reference, prompt "Remove the background, and output a PNG image") cuts a subject out as a transparent PNG for Remotion layers. It needs a clear subject; check that the result is not empty.
   - Speech (`generateAudio`, role `audio.voice`, workflow `voxcpm-clone`): `audio` is the reference WAV, `params.transcript` its exact words, `prompt` the text to speak. Before writing the prompt, spell out every number, year, time, abbreviation, and symbol in German words ("2077" → "zweitausendsiebenundsiebzig", "z. B." → "zum Beispiel"); `generate` rejects digits and symbols. Generate one sentence or paragraph per item and join the takes with ffmpeg. On a slip or wrong stress, retry with up to 3 seeds. Use `audio.voice_design` (`"(description)Text"`) only to find a new voice.
   - Local `lipSync` runs on MiniMax H3 Max by default, on the lip-sync pick or else on the video pick with its preset and settings: the graph's R2V mode with the vocal anchored as the soundtrack from frame 0, so the face is generated to the voice. Never pick another model or size for a lip-sync shot; a face that comes out too small is a `hard` shot (`model_choice.lipsync_hard`, or the video hard pick). Give the lead-only segment from `audio-segment` as `audio` (or `audio/stems/vocals.wav` with `audioStartSeconds` and `durationSeconds`), never the full mix; without `durationSeconds` the clip takes the segment's length, rounded up to 17n+5 frames. The prompt is a `flex` object like `referenceToVideo`: the keyframe as `<Picture 1>` `fully_preserved`, the sung words in quotes in the shot ("From the first frame she sings … in German, her lips forming each syllable in time with the vocal"), head and eyebrow motion, a static camera, `soundscape` "Only her lead vocal, as anchored." Keep it at 10 s or less; about 5 min per 5 s clip on the default preset. On a weak take, try 2–3 other seeds first, then adjust the prompt.
   - A lip-sync shot of a music video's post-credits scene speaks from its speaker's stem, not the vocal stem: `"audio": "audio/stems/post-credits/<character>.wav"` with `audioStartSeconds` set to the line's start minus the song's length (the stem starts at 0 where the song ends), or a segment from `audio-segment --source audio/stems/post-credits/<character>.wav --keep-backing` with `--start`/`--end` in the stem's seconds.
   - An LTX lip-sync clip (lip-sync model `ltx-2.5-lipsync` or `-quality`) takes a plain 2–3 sentence prompt, a start frame and an optional end frame. Set `"audio": "audio/stems/vocals.wav"`, `audioStartSeconds` to the line's start, and `durationSeconds` to the exact length of the line plus about 0.3 s of the pause after it. Cut every segment in a speech pause: the frame count rounds down to 8n+1, so only that silent tail is dropped, never the end of a word.
   - Local clip options per item (ComfyUI only): `"quality": "final"` for the final clip pass; it runs the SeedVR2 restore and writes `<clip>_upscaled.mp4` next to the clip; point the storyboard at that file. `"seedvr2": "upscale"` renders LTX at half size and lets SeedVR2 scale it up (faster); `"seedvr2": "off"` when the restored clip looks oversharpened. `"color_correction": "wavelet"` when `lab` shifts the colors. On the Wan 2.2 video model (no sound, image-to-video only) write prompts with the character names; `generate` swaps them for the descriptions.
   - `referenceToVideo` writes its prompt in the Flex schema, on MiniMax H3 Max with a Pika speed and Happy Wan alike; give a `flex` object instead of `prompt` and `generate` renders it. `references[k]` is `<Picture k+1>`; name every picture in a subject. Use the retention labels `fully_preserved`, `attribute_transfer`, `weak_reference` (backgrounds of reference images are usually `weak_reference`), put time marks in the shots ("At about 1.5 seconds …"), and describe SFX, dialogue, and music that plays inside the scene in `soundscape`. There is no music field: `non_diegetic_music` is always "none", because the score comes in post-production (the song, or one bed per episode). No `audio` reference, no negative prompt. The aspect comes from the master format (16:9 or 9:16). Example (references from a character sheet and a set; for a clip from a keyframe see the next bullet):
     ```json
     {
       "operation": "referenceToVideo",
       "role": "video.reference_to_video",
       "references": ["characters/robot/sheet.png", "assets/references/workshop.png"],
       "durationSeconds": 4,
       "flex": {
         "subjects": [
           {"is": "the robot", "picture": 1, "role": "identity anchor", "features": "mint-green body, round chest window, number lettering", "avoid": "the white background of <Picture 1>"},
           {"is": "the workshop", "picture": 2, "role": "set anchor", "features": "pegboard of tools, red tool chest, warm lamps"}
         ],
         "summary": "A four-second static medium shot: the robot stands at the workbench and looks up.",
         "retention": [
           {"subject": 1, "appears": "[Shot 1]", "label": "fully_preserved", "note": "body, chest window, lettering"},
           {"subject": 2, "appears": "[Shot 1]", "label": "fully_preserved", "note": "tool wall and lamps"}
         ],
         "backgrounds": [{"picture": 1, "label": "weak_reference", "note": "its white background is discarded"}],
         "style": "Warm practical light, static camera, shallow depth of field.",
         "shots": ["<Subject 1> stands at the bench of <Subject 2>. At about two seconds it lifts its head toward the lens."],
         "soundscape": "Workshop hum, a soft servo whir as the head lifts, a radio on the shelf plays faint swing."
       }
     }
     ```
   - **A reference-to-video clip from a keyframe** (MiniMax H3 Max on a Pika speed): `references[0]` is the keyframe, so the clip keeps its framing. Subject 1 is the character with `"picture": 1`, role "identity and outfit anchor", and the features from `characters.yaml`. The set is subject 2 as `"is": "the <set> in <Picture 1>"` without a `picture` key, role "set anchor". Both get `fully_preserved`. Add a state or prop reference as `<Picture 2>`… only when the keyframe shows the detail too small. Put the camera in `style` ("static locked-off camera, no zoom, one continuous take") and the action with time marks in `shots`. Where nobody speaks, write "Nobody speaks, mouths stay closed" in the shot and the soundscape, because the Pika LoRA otherwise moves mouths in wide shots. `durationSeconds` is at most 10. The clip has the size of the user's pick (the default preset about 1 MP, 1312×736 or 736×1312); `quality`, `seedvr2` and `color_correction` do not apply to MiniMax H3 Max, so never set them: a larger clip is the user's preset or hard pick.
   - **FL2VA** (MiniMax H3 Max on a Pika speed, for image-to-video and first/last frame): the clip starts exactly on `references[0]` and ends on `references[1]` when given. `queue add --kind clip` turns the plain `prompts.video` into a one-shot `fl2va` prompt itself, so write `prompts.video` with the first-frame anchor (below); time marks or several beats go in through `--overrides`. A clip with guide frames and a continued clip keep the plain `prompts.video` (their rules are in `h3.md`). `generate` writes the alignment line with the right second marks (Picture 2 only with an end frame) and the fixed music line:
     ```json
     { "shot-030": { "operation": "firstLastFrameToVideo", "references": ["assets/keyframes/shot-030.png", "assets/keyframes/shot-031.png"],
       "fl2va": { "style": "Static locked-off camera, one continuous take.", "shots": ["The shot begins exactly on Picture 1: … At about 1.5 seconds … The shot settles into the final composition of Picture 2 and holds."], "soundscape": "…" } } }
     ```
     Build the first shot like the I2VA prompt of `h3.md` (**Image-to-video (I2VA)**), about 80–120 words: the style in `style`, then in `shots[0]` the first-frame anchor (every subject with appearance, clothing and position, the composition, the scene's anchors, ending "…, preserving her appearance, clothing, the composition and the background from Picture 1."), the action onset, its development and its result. An action-only line lets faces drift. Name the keyframes `Picture 1`/`Picture 2` (no angle brackets, no `<Subject N>`); both keyframes need the same aspect ratio. Do not use the Ref2VA Flex sections here; `generate` rejects a mix.
   - The slower quality models (`qwen-image-quality`, `ltx-2.5-quality`, `ltx-2.5-lipsync-quality`) are catalog models: the user picks them in the wizard or for a shot in a shot round.
   - Resolution follows the project format (16:9 or 9:16) in multiples of 64. LTX renders drafts at 0.8 MP; `"quality": "final"` renders the final clip at the master size. Keyframes must already have the video's aspect ratio.
3. **Queue the items.** Mechanical steps run through `npm run cli -- …` only; never build an `ffmpeg`, Python, or `cp` command for them. The queue (`assets/queue.json`) builds items straight from `storyboard.yaml`:
   ```bash
   npm run cli -- queue add projects/<slug> --kind keyframe [--shots 001-005,008]
   npm run cli -- queue add projects/<slug> --kind clip [--shots …] [--overrides <file>]
   ```
   - A keyframe item is `prompts.keyframe` with the shot's references in the order the prompt numbers them: plate (image 1), then per character its state reference (its sheet when the shot names no state), then the props. It is filed as `assets/keyframes/<shot>.png`. A chained shot gets no keyframe.
   - A clip item is `prompts.video` on the keyframe, `motion.props.clipSeconds` long, filed as `assets/clips/<shot>.mp4`; it waits for its keyframe. A chained shot waits for the clip it chains from and starts on that clip's last frame, which the queue extracts itself (`assets/keyframes/chain/<shot>-start.png`); on a MiniMax H3 Max model it continues that clip instead (**Continued clips**, below). Lip-sync shots are left out (step 8).
   - **Guide frames** (`guideFrames` on the shot, MiniMax H3 Max only): `queue add --kind keyframe` adds one item per guide frame after the shot's keyframe, `keyframe:<shot>:guide-<n>`, an `editImage` of the filed keyframe with the guide frame's prompt, filed as `assets/keyframes/<shot>.guide-<n>.png`. Its prompt says what differs from the keyframe (the pose, the gesture, the revealed object) and keeps framing, set and light unchanged ("Keep the framing, the workshop and the light of image 1 unchanged; the robot's right arm is now raised and points at the lens."); an override for it is keyed `keyframe:<shot>:guide-<n>`. The art director judges each like a keyframe and against the shot's keyframe. The clip item that `queue add --kind clip` builds waits for the shot's keyframe and every guide frame and carries the guide frames with their seconds (`--dry-run` prints them); `generate` runs it in the Multiframe mode. Give its H3 prompt through `--overrides` in the reference form with the keyframe and every guide frame under `pictures` (`h3.md`, **Clips with guide frames**); the plain `prompts.video` would run unchecked.
   - **End keyframe** (`prompts.endKeyframe` on the shot): `queue add --kind keyframe` adds `keyframe:<shot>:end` after the shot's keyframe, an `editImage` of the filed keyframe with the end keyframe's prompt, filed as `assets/keyframes/<shot>.end.png`; the art director judges it like a keyframe and against the shot's keyframe. `queue add --kind clip` builds the clip as `firstLastFrameToVideo` (role `video.first_last_frame`) with the keyframe and the end keyframe as references, waiting for both; in the FL2VA form its one-shot prompt ends on Picture 2. The clip's review compares its last frame with the end keyframe.
   - **Continued clips** (a chained shot on a MiniMax H3 Max model): `generate` continues the predecessor's last 22 frames and their sound (Extend) and files the clip from the frame after them. Its H3 prompt describes only what happens after the predecessor's last frame, never the scene again (`h3.md`, **Continued clips**); give it through `--overrides`. A clip whose length plus 22 frames is over 10 s, a predecessor without sound, and a first/last-frame item start from the last frame instead, and the queue log says so.
   - A **camera-shot clip** (`cameraShot` on the shot) is built from its keyframe like any clip (ADR 0076): `imageToVideo` on the shot's video model, filed as `assets/clips/<shot>.mp4` and 5.17 s or 8 s long. Its prompt is an image-to-video prompt with the recipe's camera move as the action (`h3.md`, **Camera-shot clips**). A shot with `cameraRoute: reference` is built without a keyframe instead (ST-214): `referenceToVideo` from the shot's character state (else sheet) and prop references, or `textToVideo` when it has none, on the shot's video model; pass its prompt (`h3`, or `flex` on a Pika speed, `h3.md` **On a Pika speed**) in `--overrides` on `clip:<shot>`.
   - A **blockout clip** (`blockout: true` on the shot) is built without a keyframe (ST-226): `referenceToVideo` from the shot's character state (else sheet) and prop references, or `textToVideo` without any, filed as `assets/clips/<shot>.mp4` at the blockout's length, carrying the rendered blockout's control video of its type, its strength and its length. Write the blockout, render it and pass its preview verdict first (`blockout.md`); write the prompt as `h3.md`'s **Blockout clips** and pass it in `--overrides` on `clip:<shot>`. The prompt describes the real scene and never names the control. `queue add` refuses a blockout that is not rendered or not current.
   - What the storyboard cannot say goes into `--overrides`, a JSON object keyed by shot id whose fields replace the built item's: `{"shot-008": {"fl2va": {…}}, "shot-001": {"operation": "firstLastFrameToVideo", "references": ["assets/keyframes/shot-001.png", "assets/keyframes/shot-002.png"]}}` (an end frame of the shot's own is `prompts.endKeyframe`, above). Write the file with the Write tool under `assets/batches/`. `--dry-run` prints the items.
   - Anything else (a reference, a lip-sync clip, a derived base image) is a hand-written item: a JSON array under `assets/batches/` with the fields of the tables above plus `"id"`, `"out"` (where the approved file goes, relative to the project; an episode may file new canon references under `../<series>/…`), `"review": {"shot": "<id>"}` or `{"ref": "state:<char>/<state>"}`, and `"after": ["<id>", …]` for what it derives from. Add it with `queue add projects/<slug> --batch <file>`.
     ```json
     [{ "id": "state:hf7/chest-open", "out": "../<series>/characters/hf7/states/chest-open.png", "review": {"ref": "state:hf7/chest-open"},
        "operation": "editImage", "role": "image.edit", "prompt": "…", "references": ["../<series>/characters/hf7/sheet.png"], "seed": 1234 }]
     ```
4. Run `npm run cli -- estimate --role <role> --units <n> --project projects/<slug>` for every paid operation and check the batch cap. If the batch exceeds it, split it or ask before spending. Local items cost $0.
5. **Run the queue** in the background (the Bash tool's `run_in_background`, never `&`), then follow it:
   ```bash
   npm run cli -- queue run projects/<slug> --package batch:<n>   # in the background; or --shots <ids>
   npm run cli -- queue wait projects/<slug>           # blocks until an item needs you, or the run ended (at most 9 min)
   npm run cli -- queue status projects/<slug>
   ```
   `--package batch:<n>` (or `--shots <ids>`) works only the package's items and ends when they are through; the other packages' items stay pending. One run generates the ready items in order through `generate` (budget, cache, `assets/manifest.jsonl`, spend) and reviews every result in the background the moment it exists, so the GPU never waits on a review. Each attempt is kept as `<out dir>/attempts/<name>-a<n>.<ext>`; only an approved attempt is filed at `out`, and only then do the items that derive from it start. When a generation fails or hangs, the run restarts ComfyUI with `COMFYUI_RESTART_COMMAND` and tries again. It stops by itself on a budget or credential problem. A clip with less than 60 % of the pixels its model promises (`megapixels` in `config/models.yaml`) took another route: it is not filed and waits as `error` with both sizes; a camera shot on the reference route and a clip with a control video run another graph on purpose and are not measured. Call `queue wait` again while it reports "Still running"; do not sleep or poll files. `generate` renders a reference-route camera-shot clip slow (about four to five times a fast clip) and ramps a crash zoom to three frames after the render.
6. **Review loop.** The queue reviews with `review-image`: the art-director runs headless in its own context (about a minute), appends the verdict to `assets/review/verdicts.jsonl`, and fails an item only for a blocking defect (identity, anatomy, state or attachment, a missing named element, misspelled text, a break with an approved neighbour). Everything else is a note and never triggers a regeneration.
   - **pass** → filed at `out`; its dependents start.
   - **Camera-shot clip:** after the verdict, watch the clip. When the shot is shorter than its clip (5.17 s or 8 s), set the storyboard shot's `clipIn` to the second where its best window starts and run `validate`.
   - **Guide frame:** a guide frame that changes the character, the set, the light or the framing of the keyframe fails; the queue regenerates it like any image.
   - **Clip with guide frames:** the verdict also judges the clip's frame at each guide frame's second against that guide frame. A guide frame it does not reach fails the clip: move the time mark, make the change smaller, or give the clip more time before the guide frame.
   - **Continued clip:** the verdict judges its first frame against the last frame of its predecessor; a visible jump fails it. Rewrite the prompt so it starts from the predecessor's last pose and motion.
   - **Ripple attempt:** the verdict judges it against its edited frame and change; a change that does not hold to the last frame, or that changes more, fails it. Ripple again from a sharper second or with a smaller change, or generate the clip again.
   - **Blockout clip:** the verdict judges it against its blockout preview at the same first, middle and last frames. When it fails because a mannequin's place, a move or the camera move was not followed, change the prompt, the blockout, or the control strength (up to 1.5). After a blockout change, render it and pass its preview verdict again; then put the clip back with `npm run cli -- queue add projects/<slug> --kind clip --shots <shot> --replace` (`blockout.md`).
   - **Failed image** → the queue regenerates it by itself with the verdict's `fix_prompt`, a new seed, and the old issues as the review focus, up to 3 attempts. Then it waits as `needs-fix`.
   - **Failed clip** → waits as `needs-fix`: a clip prompt cannot be fixed mechanically. Read its issues in `queue status`, rewrite the prompt (a different action or composition when a hand, limb, or body overlap failed, see `.claude/skills/storyboard/SKILL.md`), and put it back: `npm run cli -- queue retry projects/<slug> clip:<shot> --prompt "<new prompt>"`, or `--item <file>` with the changed fields (a rewritten `fl2va`, an end frame). Three attempts per clip.
   - **A local defect in an otherwise good image** (a hand, a tread, a patch of background) → repair only that region instead of rerolling the image:
     ```bash
     npm run cli -- patch projects/<slug> --image assets/keyframes/<shot>.png --box <x,y,w,h> --prompt "<what changes inside the box>" [--refs <state or prop png>] --shot <shot> [--replace]
     ```
     The box is in fractions of the image (`0.3,0.5,0.4,0.3`) or pixels. The command crops it, runs the crop as an `image.edit` generation (the crop is image 1, `--refs` follow), pastes the result back with a soft edge, and files it as the next attempt; pixels outside the box do not change. `--replace` also puts it in place of the image. Review it with `review-image --image <attempt> --shot <shot> --attempt <n>`. A mark in a contact-sheet round is such a region: `review-apply` prints its box (`assembly-render`, "A round from the contact sheet").
   - **A clip that is right but for one detail a frame edit can show** (a colour, a prop, a sign, a garment) → ripple it instead of generating it again, in the final pass, once the shot no longer changes:
     ```bash
     npm run cli -- ripple projects/<slug> --clip projects/<slug>/assets/clips/<shot>.mp4 --at <second> --prompt "<the change>" [--refs <state or prop png>] --shot <shot> --replace
     ```
     The command edits the clip's frame at that second whole (`image.edit`), lets the MiniMax H3 Max Ripple carry the change through the clip – motion, timing, length and sound stay – and files it as the shot's next attempt, recorded in `assets/review/ripples.jsonl`. It runs locally on the Max workflow, about 6 minutes per 3 s of clip on 16 GB, for clips of at most 10.1 s. Pick a second where the detail is large and sharp. `--replace` puts the attempt in place of the clip at once and keeps the old clip as `attempts/<shot>-a<n-1>.mp4`. Review it with `npm run cli -- review-image projects/<slug> --clip projects/<slug>/assets/clips/<shot>.mp4 --shot <shot> --attempt <n>` (`n` and the paths are in the JSON `ripple` prints): the verdict judges it against the edited frame and the change. A pass ends the Ripple; after a fail copy `attempts/<shot>-a<n-1>.mp4` back over the clip. A change of motion, framing or action is a new generation, not a Ripple.
   - **After 3 failed attempts** keep the best one with `queue accept projects/<slug> <id>`, write its last issues into the batch notes and the stage summary, and move on. Another model for that shot (a cloud model, a quality model) is the user's pick in a shot round.
   - **The user's eye wins.** When the user approved an attempt, file it with `queue accept projects/<slug> <id> --attempt <n> --note "user approved"` and do not regenerate it.
   - An item with status `error` names its cause in `queue status`. `queue retry projects/<slug> <id>` runs it again; an attempt that was generated but never reviewed is only reviewed again.

   To look at results yourself: `npm run cli -- sheet projects/<slug> --images <a.png>,<b.png> [--box <x,y,w,h>]` puts images side by side (with `--box`, zoomed into one region) as `assets/review/sheets/sheet.png`; `npm run cli -- probe <file…>` prints size, length, and frame rate; `npm run cli -- verdicts projects/<slug> [--failed]` lists the last verdict per shot and reference; `npm run cli -- comfy status` shows the server and its queue. A single review outside the queue: `review-image projects/<slug> --image <png> --shot <id>`, `--ref <kind:id>`, `--clip <mp4> --shot <id>`, or `--blockout <shot>` for a blockout's preview against its shot (subject `blockout:<shot>`); `--clip` and `--blockout` extract the first, middle, and last frame itself, and `--clip` measures the first frame against the keyframe unless the shot plans a blockout or names a camera shot, or the clip is a Ripple attempt.

   The loop always ends: at most 3 attempts per item. After the queue is done, the orchestrator reads only `verdicts --failed` and `queue status`.
7. **Frame Chaining** is used only when the storyboard enables it; the queue handles it (step 3), and a MiniMax H3 Max model continues the clip. To land on a planned frame, make the item a `firstLastFrameToVideo` with that keyframe as the second reference. For a single frame outside the queue: `npm run cli -- frame <project> --input <clip> --position last --out <path>`; `--at <seconds>` takes the frame at a time, also from a render.
8. **Lip-sync shots** (`lipSync` set on the shot):
   1. Generate a dedicated keyframe with `editImage` from the character sheet: face frontal or slight 3/4, evenly lit, mouth slightly open, face filling at least a third of the frame, modest clothing (high neckline, covered shoulders). Never feed the multi-view sheet itself. Keep the prompt neutral; words such as "sexy", "intimate", or "seductive" trigger the provider's content moderation.
   2. Resolve the shot's start and end anchors to seconds from `timing.effective.json`. Place the start just before the first word and the end in the pause after the last word, about 0.3 s past it. The vocals always come from the vocal stem (`audio/stems/lead.wav` when it exists, else `audio/stems/vocals.wav`); `generate` rejects the full mix (`audio/song.*`).
   3. **Lead only.** The face mouths only what the lead singer sings, never backing vocals or echoes (a choir "Prompt" after "Ihr seid der Prompt" that is not in the lyrics). Before generating, list the echo spans of every lip-sync shot in the batch notes: the parenthesized words of its lines (`audio-segment` mutes these by default), the passages in the "Unwritten vocals" table of `timing.report.md` inside the shot (or run `cd scripts/audio-analysis && uv run python echo_scan.py --project ../../projects/<slug> --start <s> --end <s>`), and any span the user's review notes name. Pass the extra spans as `audio-segment --mute <start>-<end>,...` (song seconds). An echo that overlaps a lead word (it stretches the word in the timing) cannot be muted cleanly: run `separate_lead.py` (see `scripts/audio-analysis/README.md`) so `audio-segment` cuts from `lead.wav`, or move the shot's end before the echo. Check the muted spans that `audio-segment` prints against this list before generating.
   4. Add a batch item. Local (`providers.lipsync: comfyui`) cuts the stem in the workflow; add the end keyframe as a second reference when the shot has one. When the window holds an echo span, cut a muted segment with `audio-segment` instead and use it as `"audio"` with `"audioStartSeconds": 0`:
      ```json
      {
        "operation": "lipSync",
        "role": "video.lipsync",
        "prompt": "Close-up, static camera. She softly sings the audio with accurate lip sync: \"<text>\". Calm, natural expression, eyes on camera.",
        "references": ["assets/image/keyframe/<keyframe>.png"],
        "audio": "audio/stems/vocals.wav",
        "audioStartSeconds": 61.2,
        "durationSeconds": 3.4
      }
      ```
      In an episode, use the speaker stem that `episode-track` wrote (`audio/stems/<id>.wav`) instead of `vocals.wav`; with fal.ai, cut it with `audio-segment --character <id>`.
      Cloud lip-sync takes a cut segment instead: `npm run cli -- audio-segment projects/<slug> --start <s> --end <s> --name <shot-id> [--mute <spans>]`, then `"audio": "assets/audio-segments/<shot-id>.mp3"` without `audioStartSeconds`. The provider is the lip-sync choice (shot, project, then `providers.lipsync`):
      - `fal` (OmniHuman 1.5): billed per second of audio, up to 30 s.
      - `higgsfield` (Speak v2, `higgsfield-ai/speak`): WAV only, so cut with `--format wav` and use the `.wav` segment. It renders 5, 10, or 15 s and bills the selected length (a 3 s segment costs one 5 s generation, about $1.13), so it is the expensive option for short lines. Output is 1280×704 at 16 fps. Kling Avatar and audio-driven Wan are project overrides (see the role's `notes`).
      - `topview` (Avatar 4): needs `TOPVIEW_UID` and `TOPVIEW_OPENAPI_KEY`, not the platform key; billed in Topview plan credits per generated second. The prompt becomes the motion prompt.
      Keep each segment as tight as the sung line and under the lip-sync model's `maxDuration` in `config/models.yaml`.
      A `422 content_policy_violation` (`partner_validation_failed` or a `sexual` category) means moderation rejected the image or prompt; the call is not billed. Retry once with a more covered close-up and a neutral prompt. If it fails again, stop retrying that shot, because repeated rejections can flag the account. Use a non-lip-synced clip as a stand-in and report it.
   5. The clip must start exactly at the shot start; do not trim its head in Remotion. Its audio is muted; the song stays the only audio source. Check sync at first/middle/last frame against the lyric word timestamps.
9. **Episode sound from the clips.** In an episode, an `sfx` line whose action is on screen takes its sound from the clip, not from a separately generated effect: the clip's sound is generated with the picture and stays in sync. Write the action's sound into the clip prompt (`Sound:` sentence, or `soundscape` in a Flex or FL2VA prompt), and once the clips under the line have passed, run `npm run cli -- clip-audio projects/<slug> --line <id>` (default: every clip shot that overlaps the line; `--shots <ids>` to choose). It cuts each clip at its on-screen position, levels the take to -20 LUFS, and registers it like `import-takes`. LTX and cloud clips are often silent; the command skips them and names them, so keep the generated take for those lines or pick a MiniMax H3 clip. Afterwards run `npm run cli -- episode-track projects/<slug>`. Lines with no visible action (distant sounds, off-screen beeps) keep their generated take.
10. Check that every storyboard `asset` path points at the filed clip (`assets/clips/<shot>.mp4`, or its `_upscaled.mp4`). Re-run `npm run cli -- validate projects/<slug>`.
11. In an asset package, leave the stage state to `/video-next`: it marks `assets` done once `assets-plan` prints `All asset packages done.` Outside the stage loop, update the state when the batch is complete.

## Completion criteria

- Every AI shot has a keyframe and a clip (or a documented reason for a still-only shot).
- Every camera-shot clip whose shot is shorter than its clip has `clipIn` set from the watched clip.
- Every blockout shot has a passed preview verdict (`blockout:<shot>`) and a clip judged against that preview.
- Every guide frame passed against its shot's keyframe before its clip was queued, and every clip with guide frames ran with an `h3` reference-form prompt that defines the keyframe and each guide frame under `pictures`.
- Every continued clip's prompt starts after its predecessor's last frame.
- Every character shot passed at least one reference image to the provider.
- The manifest records model, prompt, seed, references, cost, and cache status.
- The batch stayed under the project budget and batch cap.
- No generated asset is committed to the repository.
- Every item in `queue status` is `passed`: by the reviewer, or accepted with its remaining risk written into the batch notes and the review report.

## Common failures

- Building shell one-liners (`ffmpeg`, `python3 -c`, `cp`, wait loops) for a step that has a CLI command: they stop the run on a permission prompt and are not reproducible.

- Text-only character prompts.
- Animating a keyframe with an extra limb or merged hands because it was only checked as a thumbnail.
- Rerolling a hand-contact or group shot again and again instead of changing its composition.
- Expecting 1080p from Kling 3.0 Standard: it returns 1280×720, so check `notes` in `config/models.yaml` for the output resolution before the user picks a hero-shot model.
- Re-generating a cached shot because the prompt was reworded without changing the hash inputs.
- Starting a camera-shot clip from 0 when the shot is shorter than its 5.17 s or 8 s clip: watch it and set `clipIn`.
- A blockout clip whose H3 prompt names the mannequins, grey figures, depth map, skeleton, pose overlay or control video: `generate` refuses it; describe the real scene.
- Changing a blockout and queueing its clip without rendering it and passing its preview verdict again, or without `queue add --replace`.
- A guide frame prompt that describes the whole scene again: the edit drifts from the keyframe and the clip jumps.
- A continued clip's prompt that sets the scene again or names `<Picture 1>`: it has no keyframe, so the clip restarts instead of continuing.
- Lip-syncing from the full mix instead of the vocal stem, or with a segment that is offset from the shot start.
- A lip-sync face mouthing an echo or backing line the lead does not sing, because the segment was cut without muting the echo spans.
- Ignoring native audio in the generated clip; the song is the only audio source.
- Forgetting to record the spend and exceeding the budget silently.
