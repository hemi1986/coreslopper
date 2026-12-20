# Clips on the vast GPU (plain MiniMax H3)

A project with `providers.video: vast` (and lip-sync with `providers.lipsync: vast`) generates its clips on a rented
vast.ai GPU running vast's own MiniMax H3 template: plain MiniMax H3, no Pika LoRA. The workflows are
`comfyui/vast/h3-*.json`; the catalog's vast models in `config/models.yaml` name them. A clip costs $0 against
the project budget; the rental bills by the hour. The user rents the GPU (`gpu up` or Rent GPU in the board) – a
stage never does; without a ready rental the batch stops with that hint.

## The prompt

A vast clip runs plain MiniMax H3: write its prompt as an `h3` object by [`h3.md`](h3.md), or one to three plain
sentences where `h3.md` allows them. Flex (`flex`) and FL2VA (`fl2va`) objects are for the local MiniMax H3 Max only;
`generate` refuses them here. For an `h3` prompt of image-to-video, `generate` adds the line that aligns the keyframe
to the clip's first second. First-and-last frame takes the reference form, its frames as `<Picture 1>` and
`<Picture 2>`.

## Lip-sync (`providers.lipsync: vast`)

Workflow `h3-ref2va-lipsync`: the vocal is anchored as the soundtrack from frame 0, and the picture is generated to
it. Give the keyframe as `references[0]` (`<Picture 1>`) and the lead-only segment from `audio-segment` as `audio`
(or `audio/stems/vocals.wav` with `audioStartSeconds`), never the full mix. Without `durationSeconds` the clip takes
the segment's length, rounded up to 17n+5 frames. The prompt is the reference form of `h3.md`, with the keyframe
as the singer's subject and the segment as `<Audio 1>`; the shot names the words and their timing:

```json
"h3": {
  "subjects": ["the singer in <Picture 1>, short dark hair, red jacket"],
  "audios": ["her lead vocal, the soundtrack of the clip"],
  "summary": { "tasks": ["keyframe completion", "audio reuse"], "text": "A close-up of the singer singing one line." },
  "retention": [
    { "subject": 1, "shots": [1], "marker": "fully_preserved", "text": "face, hair and jacket" },
    { "audio": 1, "marker": "fully_copy", "text": "the vocal is the clip's whole soundtrack" }
  ],
  "shots": [{ "text": "Static close-up. From the first frame <Subject 1> sings \"Und Montag sind wir wieder dabei\" with <Audio 1>, her lips forming each syllable in time; on \"dabei\" at about 2.5 seconds she raises her eyebrows." }],
  "soundscape": "Only her lead vocal, as anchored."
}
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
- First/last frame runs on the reference-to-video model with both frames anchored (`h3-flf2v`, since ST-208) and
  is not benched yet; the FL2VA graph before it cross-faded into the end frame. Check it with the art director's
  verdict before relying on it.
- Stills, the restore pass, and audio stay on the local `comfyui` provider.
