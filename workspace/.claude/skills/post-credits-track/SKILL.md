---
name: post-credits-track
description: Use when a music video's post-credits scene has its takes and needs its track after the song, or after a timing override, a pause change, or a new take that must move the scene's sound and picture together.
license: MIT
---

# Post-Credits Track

Stage `post-credits-track` of a music video with a post-credits scene (ADR 0063). It is deterministic and uses no speech recognition: it places the scene's takes one after another as `episode-track` does, mixes `audio/post-credits.wav` at the song's loudness, and writes one speaker stem per character into `audio/stems/post-credits/`. The song's `timing.json` and `audio/song.wav` stay as they are; the effective timing carries the scene's sections and lines after the song's end, so anchors and coverage reach the scene's end.

## Inputs

- `script.yaml`: the scene the hook accepted; scenes become sections, script lines become lines, in playing order.
- `takes.json`, `audio/lines/*.wav`, `audio/ambience/*.wav` from `voice-track`; every take must be current.
- `timing.json` and `audio/song.wav`: the song the track follows and is levelled to.
- `timing.overrides.json`: user-owned; read, never written.

## Process

1. Run `npm run cli -- post-credits-track projects/<slug>`.
2. Read the summary: the track's length after the song's, the scene and line counts, its loudness next to the song's, the true peak, and the speaker stems written. A scene of pauses only is silent and says so.
3. Validate: `npm run cli -- validate projects/<slug>`.
4. Mark the stage: `npm run cli -- stage-done <project> post-credits-track --outputs audio/post-credits.wav,timing.post-credits.json`.

## How the track is built

- Placement, speech levelling, and ambience beds follow `episode-track` (`.claude/skills/episode-track/SKILL.md`, "How the timing is built" and "How the mix is levelled"), except the last step: the finished track is levelled to the song's integrated loudness, under `render.true_peak_dbtp`, so the video has no jump in loudness.
- `timing.post-credits.json` holds the track's timing from 0; `timing.effective.json` holds the song and then the scene.
- A lip-sync shot of the scene is driven by its speaker's stem `audio/stems/post-credits/<character>.wav`, which starts at 0 where the song ends.

## Re-timing

Change `pause_after` in `script.yaml` (the hook records the changed scene) or add a scene's section or line to `timing.overrides.json`, then run `voice-track` and this stage again; takes come from the cache. An override that lets the song and the scene overlap is refused: the scene starts where the song ends.

## Hard stops

- A missing, stale, replaced, or unregistered take stops the stage with the affected lines: run `voice-track` (or `import-takes`); a stale imported take needs the user.
- A track over 30 seconds stops before anything is written: the scene must get shorter, which is the user's call (`/new-video <slug>`, post-credits scene).
- An override that lets the song and the scene overlap: `timing.overrides.json` is the user's to change.

## Completion criteria

- `audio/post-credits.wav` exists, lasts at most 30 seconds, and its loudness sits within 1 LU of the song's (or it is silent).
- `validate` passes, and the effective timing's first scene section starts at the song's end.
- `timing.json`, `audio/song.wav`, and `timing.overrides.json` are unchanged.
