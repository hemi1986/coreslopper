---
id: ST-194
title: Continue a clip with a clip extension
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
As a user, I want a clip to be continued seamlessly from where it ends, so that a shot can run longer than one
generation allows and a good take can be given the seconds it lacks.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). The **Clip Extension** is the new generation
operation `extendVideo` (catalog operation `video_extension`, ST-179) on `tela/minimax-h3`, tela only.

- **Item.** `source` (a clip or footage of the same project, as in ST-192), a prompt that says what happens next
  (plain sentences, F24), and `durationSeconds`: how many seconds are added, from 1 to 27.
- **How.** Tela continues the clip from its last frames (`--extend`, F19, F24); motion, light and sound carry on.
  The adapter passes the source's last 39 frames as the bridge, Tela's example value.
- **Result.** One new clip: the whole source followed by the new part, at the source's size and frame rate, with
  the source's sound and the generated sound of the new part. The source file is never changed.
- **Through the CLI.** Tela's server documents no extension over HTTP (F19); on a Tela version whose server refuses
  it the adapter runs `tela render` on the same machine with the server's GPU memory freed first, and needs the
  loopback Tela (`TELA_BIN`). With a remote `TELA_URL` whose server refuses the extension, the item fails with that
  reason.
- **Tela version.** `--extend` is not in Tela 0.5.20 (HS-288); the operation needs the minimum version of ST-182.
- **Cache.** The cache key includes the source clip's content.
- Checks before the first call, GPU handover and cost 0 are as in ST-185.

## Acceptance Criteria

Scenario: A clip is continued by the seconds the item asks for
  Given a project clip of 5 seconds and an extendVideo item with durationSeconds 4 and the prompt "She turns to the window as the rain stops"
  When the generation batch runs on tela/minimax-h3
  Then Tela is asked to extend the clip from its last 39 frames
  And the filed clip is about 9 seconds long, starts with the source's frames and has the source's size
  And the source clip's file is unchanged

Scenario: An extension on a Tela without it is refused with the version
  Given an installed Tela 0.5.20, a minimum version above it and an extendVideo item
  When the generation batch runs
  Then the batch fails with the too-old message of ST-182
  And nothing is generated

Scenario: An extension by more than 27 seconds is refused
  Given an extendVideo item with durationSeconds 40
  When the generation batch runs
  Then the batch is refused with "extendVideo adds 1 to 27 s; this item asks for 40 s"
  And nothing is sent to Tela

Scenario: A remote server that refuses the extension fails the item with the reason
  Given a remote TELA_URL whose server refuses an extension and an extendVideo item
  When the generation batch runs
  Then the item fails with "This Tela server takes no clip extension over HTTP; extendVideo needs the Tela of this machine (a loopback TELA_URL)"

## Out of Scope
- Extending backwards or joining two clips (Tela's `at=`)
- Storyboard shots longer than their slot: the storyboard decides lengths; an extension is a tool for a retake
- Tela's long-clip windows for one generation above 27 seconds

## Open Questions
- none
