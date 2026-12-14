---
id: ST-185
title: The tela provider generates MiniMax H3 clips from text, a keyframe, or a first and last frame
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: must
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-179, ST-180, ST-182, ST-184]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want a project whose video model is a tela model to generate its clips on the Tela server, so that I
get MiniMax H3 clips on my own GPU without ComfyUI workflows.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q2, Q3; ADR 0071 proposed). This story brings the Tela
**Provider Adapter** and its first three operations: `textToVideo`, `imageToVideo`, `firstLastFrameToVideo` on
`tela/minimax-h3` (and its `-quality` and `-anyflow` variants from the catalog, ST-179).

- **One path.** The adapter is reached only through `runBatch`: budget check, **Generation Cache**, **Manifest** and
  `out` filing work as for every provider. The cache key includes the catalog entry's checkpoint and params.
- **HTTP, uploads only.** The adapter sends the request to `TELA_URL` with `TELA_API_KEY` when set. The keyframe,
  the last frame and every other input file travel inside the request; the server never gets a path (F1; the spike
  showed the server refuses paths, "local file paths are not allowed over HTTP"). The clip is fetched from the
  server and the server's copy is deleted.
- **Before the first call** the batch checks, in this order: the server answers (a loopback `TELA_URL` without a
  server is started as in ST-182); its version is at least the minimum (HS-288); every file of the model sets the
  item's catalog operation requires is installed (ST-180). A failed check is a configuration error before anything
  is generated. The file check runs only for a loopback `TELA_URL`; a remote server is trusted to hold its files.
- **GPU Handover** (ST-184) runs before each generation.
- **Start settings.** What a request cannot carry – the text encoder, the GPU memory budget, and on a Tela that
  refuses it per request the LoRA – comes from the server's start. When the item's model needs other start settings
  than the managed server has, the adapter restarts the managed server with them; a server the user started is never
  restarted, the item fails with the settings it needs (ADR 0071).
- **Length.** 24 fps; the frame count is the duration rounded up to the next `17k+5` (F3): 4 s is 107 frames. A clip
  on tela is at most 27 seconds (651 frames); a longer one is refused before any call.
- **Size.** From the master format's aspect and the catalog entry's megapixels, both sides multiples of 32.
- **Sound.** A clip keeps the sound MiniMax H3 generates unless the item says `params.audio: none`.
- **Prompt.** A plain prompt, or an **H3 Prompt** (ST-186). A Flex or FL2VA prompt is refused: those are for the Pika
  workflows of ComfyUI.
- **Cost.** 0 per generation; the project's spend does not change.
- **One job at a time, grouped by checkpoint.** The adapter sends one job and waits for it. A batch runs its tela
  items grouped by checkpoint and start settings, in their order within a group: a change of checkpoint took six to
  eight minutes each way in the spike, a restart for another LoRA about twelve (HS-299).
- Progress of a running generation is logged from the server's job status. A generation the adapter gives up on is
  deleted on the server; the adapter then waits until the server's health answer shows no job in progress before it
  sends the next one (spike: a job deleted while it started was still rendered later on 0.5.20).

## Acceptance Criteria

Scenario: An image-to-video clip runs on Tela at no cost
  Given a project with model_choice.video tela/minimax-h3, a ready Tela server, the installed model set "minimax-h3" and an image-to-video item of 4 seconds with a keyframe
  When the generation batch runs
  Then Tela is asked for 107 frames at 24 fps on the model's FL2VA checkpoint with the keyframe as the first frame, sent inside the request
  And the clip is filed at the item's out path and the manifest line names the provider "tela"
  And the project's spend stays unchanged

Scenario: A missing model file fails the batch with the install command
  Given a project with model_choice.video tela/minimax-h3 and a Tela model folder without the FL2VA checkpoint
  When the generation batch runs
  Then the batch fails with "The model set \"minimax-h3\" is not installed: minimax_h3_fl2va_pruned_int8_convrot.safetensors is missing. Run: npm run cli -- tela install minimax-h3"
  And nothing is sent to Tela

Scenario: A generation starts the Tela server when none runs
  Given a project with model_choice.video tela/minimax-h3, the installed model set and no server at the loopback TELA_URL
  When the generation batch runs
  Then a managed Tela server is started with the item's checkpoint and the workspace's GPU memory budget
  And the clip is generated on it

Scenario: A clip longer than 27 seconds is refused before any call
  Given a project with model_choice.video tela/minimax-h3 and a text-to-video item of 31 seconds
  When the generation batch runs
  Then the batch is refused with "tela/minimax-h3 makes clips of at most 27 s; this item asks for 31 s"
  And nothing is sent to Tela

## Out of Scope
- Reference-to-video (ST-188), lip-sync (ST-189), stills (ST-190), the restore pass (ST-191), clip edits and the other new operations (ST-192 to ST-196)
- Clips longer than 27 seconds: a clip extension continues one (ST-194)
- Tela's `--shots` storyboards (HS-293) and dials (HS-292)

## Open Questions
- none
