---
status: accepted
date: 2026-11-30
---

# A music video may end with a post-credits scene on its own track

## Status

Accepted — 2026-11-30 (the user accepted it).

Until now a music video lasted exactly as long as its song, and the song was its only sound apart from the shots'
sound cues (ADR 0007, `AGG-Render` in `docs/domain/events.yaml`). The user wants a short scene after the song with new
sounds, possibly speech (feature `music-video-outro`, 2026-11-30).

We decided that a music video may carry an optional **post-credits scene**: a `script.yaml` like a meme's, made by
`voice-track` and a new stage `post-credits-track` into its own track of at most 30 seconds, levelled to the song's
loudness. The track starts at the song's end without overlap; the effective timing appends the scene's sections and
lines after the song, so the storyboard covers both and every video render plays the song and then the track. The
song's WAV, the Shorts, the canvas and the lyrics stay song only. The two stages exist only while the project has a
scene; once the release has started the scene can no longer be added, changed or removed.

## Considered Options

- **A silent extension with sound cues only**: the storyboard runs past the song and the shots play sound cues. It
  needs no new stage, but it allows no speech, no ambience and no lip-sync, and a cue never outlasts its shot.
- **Mixing the scene into one longer song file**: one audio file for the render, but the song's WAV, the analysis
  and the Shorts would all have to tell the song from the scene again.

## Consequences

- "The video lasts as long as the song" no longer holds for a music video: every rule that measures the video
  (the Reel up to 3 minutes, three Shorts over 3 minutes, the release shape) measures the render.
- A Short must not reach into the scene; YouTube gets a chapter for a scene of 10 seconds or more.
