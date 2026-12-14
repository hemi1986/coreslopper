---
id: ST-195
title: Give a clip a new soundtrack with a clip dub
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: should
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-185]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md, docs/research/h3-ideogram-prompting.md]
status: ready-for-human-review
---

## Story
As a user, I want a clip whose picture is good to get a new generated soundtrack, so that garbled speech or a
wrong ambience does not cost the take.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). The **Clip Dub** is the new generation operation
`dubVideo` (catalog operation `video_dub`, ST-179) on `tela/minimax-h3`, tela only.

- **Item.** `source` (a clip or footage of the same project, as in ST-192) and a prompt that says what is heard:
  speech with its speaker and language, sounds, ambience. A dub of at most 27 seconds.
- **How.** Tela generates sound for the picture and leaves every frame as it is (`--dub`, F20, F27: the video is
  not decoded again). The result is the source's picture with the new soundtrack; the source file is never changed.
- **Through the CLI** where the server takes no dub over HTTP, with the loopback Tela, as for the clip extension
  (ST-194); a remote server that refuses it fails the item with that reason.
- **Tela version.** `--dub` is not in Tela 0.5.20 (HS-288); the operation needs the minimum version of ST-182.
- **Not for lip-sync shots.** A dub does not move mouths: a shot whose words changed is a lip-sync shot again
  (ST-189). `generate` refuses a dub whose item belongs to a lip-sync shot.
- **Music videos.** The song is the master audio of a music video; a dubbed clip's sound is used only where the
  storyboard takes clip sound.
- **Prompt form.** F27 found no prompt form for a dub in Tela's guides; the prompt is passed as written and the
  guide of ST-203 says to describe the sound as the soundscape and speech fields of an H3 prompt do.
- Checks before the first call, GPU handover and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A clip gets a generated soundtrack and keeps its picture
  Given a project clip of 4 seconds and a dubVideo item with the prompt "Rain on a tin roof, a door closes in the next room"
  When the generation batch runs on tela/minimax-h3
  Then Tela is asked to dub the clip with generated sound
  And the filed clip has the source's frames, size and length and a soundtrack that differs from the source's
  And the source clip's file is unchanged

Scenario: A dub of a lip-sync shot is refused
  Given a dubVideo item whose shot is a lip-sync shot
  When the generation batch runs
  Then the batch is refused with "dubVideo does not move mouths: generate the lip-sync clip again with the new audio"
  And nothing is sent to Tela

Scenario: A source without a picture stream is refused
  Given a dubVideo item whose source is a WAV file
  When the generation batch runs
  Then the batch is refused with "dubVideo needs a clip as its source"
  And nothing is sent to Tela

Scenario: A project without a dub model names where one is
  Given a project with model_choice.video comfyui/ltx and a dubVideo item
  When the generation batch runs
  Then the batch fails with a message that says comfyui has no video_dub model and names tela as the provider that offers one
  And nothing is generated

## Out of Scope
- Dubbing with a given audio file: mixing a file under a clip is the assembly's job
- Translating speech and keeping the voice
- Lip-sync to new words (ST-189)

## Open Questions
- none
