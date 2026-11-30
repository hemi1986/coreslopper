---
id: ST-098
title: The post-credits track follows the song, as loud as the song
type: domain
context: BC-ScriptedAudio
aggregate: AGG-PostCreditsTrack
command: CMD-BuildPostCreditsTrack
ui: false
priority: should
size: null
risk: null
events: [EVT-PostCreditsTrackBuilt]
depends_on: [ST-097]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Story
As a user, I want the post-credits scene's sound to start right where the song ends and to sound as loud as the
song, so that the scene does not feel tacked on.

## Context
ADR 0063. `voice-track` makes the scene's takes as for a meme (generated speech and effects, library
sounds, imported takes); every speaker has a reference voice from `style-character` – voice design from the
character's description or a recording the user gave as a user reference, never the song's vocal stem.

- `post-credits-track` builds the scene's track from the takes like the episode track (lines one after another,
  ambience under its scene) and writes the speaker stems for lip-sync beside it, apart from the song's stems
  (e.g. `audio/post-credits.wav`, `audio/stems/post-credits/<character>.wav`).
- The song's `timing.json` and `audio/song.wav` stay as they are; the effective timing appends the scene's sections
  and lines after the song's last section, so anchors and coverage reach the scene's end.
- Loudness: the song's integrated loudness within 1 LU, true peak under `render.true_peak_dbtp`.
- Over 30 seconds is a hard stop, as for a meme's track (HS-264).
- The song and the scene never overlap in the effective timing: no section or line of the scene starts before the
  song's end, and no section or line of the song ends after it (as "outside the audio duration" before the scene).
  An override that breaks this is refused by `post-credits-track` before it mixes, and by `validate`.
- Decision of the user (2026-11-30): a post-credits scene of pauses only is allowed. Its track is silence; the
  levelling to the song's loudness is skipped when the track has no measurable loudness, without an error.
- Decision of the user (2026-11-30): skipped stages stay skipped. When a post-credits scene is added, changed or
  removed (ST-097's transition), every stage from storyboard on returns to pending, a running one too, except the
  stages the user skipped, which keep `skipped`.

## Acceptance Criteria
Scenario: The scene's track follows the song
  Given a music video of 180 seconds with a post-credits scene whose takes are current
  When the stage runner builds the post-credits track
  Then the scene's first section starts at 180 seconds in the effective timing
  And the effective timing ends at 180 seconds plus the track's length
  And the song's timing.json is unchanged

Scenario: The track is as loud as the song
  Given a song of -9 LUFS integrated loudness
  When the stage runner builds the post-credits track
  Then the track measures -9 LUFS within 1 LU
  And its true peak stays under the render's true-peak target

Scenario: A track over 30 seconds stops the pipeline
  Given a post-credits scene whose takes add up to 34 seconds
  When the stage runner builds the post-credits track
  Then the stage fails as a hard stop with a message naming 34 and 30 seconds
  And no track is written

Scenario: A speaking character gets a stem for lip-sync
  Given a post-credits scene with spoken lines of the character "mila"
  When the stage runner builds the post-credits track
  Then a speaker stem of "mila" exists with the track's length

## Out of Scope
- Crossfading the song into the scene; a pause line gives silence before it
- Generated music

## Open Questions
- none
