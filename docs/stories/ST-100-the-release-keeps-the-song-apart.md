---
id: ST-100
title: The release keeps the song apart from the post-credits scene
type: domain
context: BC-Release
aggregate: AGG-ReleasePackage
command: CMD-BuildReleasePackage
ui: false
priority: should
size: null
risk: null
events: [EVT-ReleasePackageBuilt, EVT-ReleaseRulesBroken, EVT-ReleaseCalendarPlanned]
depends_on: [ST-099]
labels: [feature:music-video-outro]
feature: music-video-outro
status: in-progress
---

## Story
As a user, I want the videos of my release to carry the post-credits scene and the song's files to stay the song,
so that the distributor gets the song and the platforms get the whole video.

## Context
ADR 0063. Every video file in the release folder carries the scene; the song's WAV and the lyrics are
song only (the canvas and the Shorts too, ST-101). Every rule that measures the video – the Reel up to 3 minutes
(ST-045), three Shorts over 3 minutes, the release shape – measures the render. A scene of at least 10 seconds is
the last YouTube chapter (YouTube's minimum chapter length); a shorter one runs in the last song chapter. The
chapter's label is the glossary's UI word in the upload language: "Post-Credits-Szene" / "Post-Credits Scene".

## Acceptance Criteria
Scenario: The song's WAV is song only
  Given a music video of 180 seconds with a 12-second post-credits scene
  When the user runs release for the project
  Then the song's WAV in the release folder lasts 180 seconds
  And every video in the release folder lasts 192 seconds

Scenario: A scene of 10 seconds or more is the last chapter
  Given a music video of 180 seconds with a 12-second post-credits scene and German upload texts
  When the user runs release for the project
  Then the YouTube description's last chapter is "3:00 Post-Credits-Szene"

Scenario: A shorter scene runs in the last song chapter
  Given a music video of 180 seconds with a 6-second post-credits scene
  When the user runs release for the project
  Then the YouTube description has no chapter at 3:00

Scenario: The Reel counts the scene
  Given a music video of 175 seconds with a 10-second post-credits scene
  When the user runs release for the project
  Then the release plan has no post "instagram-post"

## Out of Scope
- Upload texts that announce the scene

## Open Questions
- none
