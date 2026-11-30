---
id: ST-097
title: A music video takes a post-credits scene, and loses it again
type: domain
context: BC-ScriptedAudio
aggregate: AGG-Script
command: CMD-WritePostCreditsScene
ui: false
priority: should
size: null
risk: null
events: [EVT-PostCreditsSceneWritten, EVT-PostCreditsSceneRemoved, EVT-PostCreditsSceneRefused]
depends_on: []
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Story
As a user, I want my music video to end with a short scene after the song, with its own sounds and speech, so that
the video can close on a joke or a twist after the music is over.

## Context
ADR 0063. A music video's `script.yaml` is its post-credits scene: the same schema and hook checks as a
meme's script (library sounds exist, known lengths – pauses, effects, library sounds – fit in 30 seconds, speakers
and sets are of the music video's bibles once `style-character` wrote them). Only a music video has one, and it is
optional.

- `new-video` writes it with the user at the end of the treatment; later the agent changes or removes it when the
  user asks (ST-101). Removing goes through a CLI command, so the stages follow it; deleting the file by hand is
  noticed on the next project load the same way.
- With a scene the music video's stages are `… audio-analysis, style-character, voice-track, post-credits-track,
  storyboard …`; without one the two stages do not exist (not skipped: a stage skip is the user's decision,
  HS-3). Adding, changing or removing it returns every stage from `storyboard` on to `pending`; the
  generation cache keeps unchanged shots cheap.
- Locked once the release has started – a calendar event ticked off or with a live URL – like the release shape
  (ST-051).
- A scene id must not be a section id of the song's lyrics.
- Speech is in the song's language (`release.language`); the scene has no subtitles. No music is generated.

## Acceptance Criteria
Scenario: A post-credits scene adds its two stages
  Given a music video whose stages up to storyboard are done
  When the agent writes a script.yaml whose known lengths add up to 12 seconds
  Then the hook accepts the edit
  And status lists voice-track and post-credits-track between style-character and storyboard
  And every stage from storyboard on is pending

Scenario: A scene over 30 seconds is refused
  Given a music video without a post-credits scene
  When the agent writes a script.yaml whose pauses and library sounds add up to 31 seconds
  Then the hook blocks the edit with a message naming 31 and 30 seconds
  And the project's stages are unchanged

Scenario: The scene is locked once the release has started
  Given a music video with a post-credits scene and a calendar event that is ticked off
  When the agent changes a line of its script.yaml
  Then the hook blocks the edit with a message that the release has started

Scenario: Removing the scene removes its stages
  Given a music video with a post-credits scene whose stages are all done
  When the post-credits scene is removed
  Then status lists neither voice-track nor post-credits-track
  And every stage from storyboard on is pending

## Out of Scope
- Text credits rolling over a picture
- A post-credits scene for an episode or a meme
- Subtitles for the scene

## Open Questions
- none
