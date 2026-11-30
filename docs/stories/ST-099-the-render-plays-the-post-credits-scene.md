---
id: ST-099
title: Every render plays the post-credits scene after the song
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: should
size: null
risk: null
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-098]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Story
As a user, I want every format of my music video to run on into its post-credits scene, so that the scene is part of
the video wherever it is posted.

## Context
ADR 0063. The render's sound is the song, then the post-credits track from the song's end frame, plus
the shots' sound cues; the true-peak limiter covers the whole. The storyboard covers the song and the scene; its
shots are ordinary shots anchored to the scene's sections and lines. The render record's inputs include the track,
so a changed scene makes the render stale. Master, derivatives and previews behave alike.

## Acceptance Criteria
Scenario: The render plays the scene after the song
  Given a music video of 180 seconds with a 12-second post-credits track and a storyboard covering 192 seconds
  When the stage runner renders the master
  Then the render lasts 192 seconds
  And its sound from 180 seconds on is the post-credits track

Scenario: A storyboard that ends with the song is refused
  Given a music video of 180 seconds with a 12-second post-credits track
  And a storyboard whose last shot ends at 180 seconds
  When the stage runner renders the master
  Then the render fails with a message that the storyboard ends at 180 seconds and the video at 192 seconds

Scenario: A changed scene makes the render stale
  Given a recorded master render of a music video with a post-credits scene
  When the post-credits track is built again with a changed line
  Then release renders the master again

## Out of Scope
- A music video without a post-credits scene: it renders as before

## Open Questions
- none
