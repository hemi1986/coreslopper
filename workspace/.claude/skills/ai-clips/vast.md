# Clips on the vast GPU (plain MiniMax H3)

A project with `providers.video: vast` (and lip-sync with `providers.lipsync: vast`) generates its clips on a rented
vast.ai GPU running vast's own MiniMax H3 template: plain MiniMax H3, no Pika LoRA. The workflows are
`comfyui/vast/h3-*.json`; the catalog's vast models in `config/models.yaml` name them. A clip costs $0 against
the project budget; the rental bills by the hour. The user rents the GPU (`gpu up` or Rent GPU in the board) – a
stage never does; without a ready rental the batch stops with that hint.

## The prompt

Plain text in the template's own form, written into `prompt`. Flex (`flex`) and FL2VA (`fl2va`) objects are for the
Pika workflows only; a vast item gets neither. The form that worked (ST-070):

1. A look line: medium, style, light, palette ("Realistic live-action look, warm practical light, shallow depth of
   field.").
2. The references by number: `<Picture 1>` is `references[0]`. Image-to-video: "The scene opens exactly on image 1."
   First/last frame: "The shot begins exactly on image 1 and ends exactly on image 2."
3. `SHOT 1:` with one continuous action and the camera ("static locked-off camera"). One shot per clip.
4. An `Audio:` line with what is heard in the scene; "Nobody speaks, mouths stay closed." where nobody speaks.
5. What must not appear, as a plain sentence ("No text, no extra people.").

Example (`referenceToVideo`, the keyframe as `<Picture 1>`):

```text
Realistic live-action look, cool blue night light, shallow depth of field. Keep the woman, her outfit and the room from <Picture 1> exactly.
SHOT 1: The scene opens exactly on image 1. Static locked-off camera. She lifts her head slowly and looks into the lens.
Audio: soft room tone, distant traffic. Nobody speaks, mouths stay closed.
No text, no extra people, no camera movement.
```

## Lip-sync (`providers.lipsync: vast`)

Workflow `h3-ref2va-lipsync`: the vocal is anchored as the soundtrack from frame 0, and the picture is generated to
it. Give the keyframe as `references[0]` (`<Picture 1>`) and the lead-only segment from `audio-segment` as `audio`
(or `audio/stems/vocals.wav` with `audioStartSeconds`), never the full mix. Without `durationSeconds` the clip takes
the segment's length, rounded up to 17n+5 frames. The prompt names the words and their timing:

```text
Close-up, static camera. Keep her face, hair and outfit from <Picture 1> exactly.
SHOT 1: From the first frame she sings "Und Montag sind wir wieder dabei" in German, her lips forming each syllable in time with the vocal; on "dabei" at about 2.5 seconds she raises her eyebrows.
Audio: only her lead vocal, as anchored.
```

Spoken, shouted, and sung lines all worked in ST-070. Keep a lip-sync clip at 10 s or less; on a weak take try 2–3
other seeds before you change the prompt.

## Limits

- 0.9 MP in the master format's aspect, 24 fps, frames rounded up to 17n+5, the clip keeps its sound; about 4 min
  per 5 s clip once the rental is ready. A clip runs at most 10 s.
- A shot or project that picked "H3 Full HD" (`minimax-h3-fhd`) renders image-to-video and first/last frame at
  2.07 MP with the Lightning LoRA, up to 15 s; a 15 s clip takes about half an hour. A clip past its model's limit
  is refused before it runs: keep the shot within it.
- Reference-to-video takes 1–4 reference images (up to 9 with `params.max_references`), no audio reference.
- First/last frame on plain H3 is unproven: one ST-070 clip cross-faded into the end frame. Check it with the art
  director's verdict before relying on it.
- Stills, the restore pass, and audio stay on the local `comfyui` provider.
