---
id: ST-189
title: Lip-sync clips run on the tela provider
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: must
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
As a user, I want a lip-sync shot of a project whose lip-sync model is a tela model to be generated on Tela from
its keyframe and its vocal segment, so that singing and speaking shots work without a ComfyUI lip-sync workflow.

## Context
What a line calls "the spike" is measured in `docs/research/tela-serve-spike/README.md` (Tela 0.5.20, a 16 GB GPU).

Feature `tela-provider`, decided by the user on 2026-12-14 (Q10). `lipSync` on `tela/minimax-h3-lipsync` (ST-179).

- **How Tela lip-syncs** (F12 in `tela-local-provider.md`, F18 in `h3-ideogram-prompting.md`): MiniMax H3
  reference-to-video with the keyframe as an image reference, the vocal segment as an audio reference, and the audio
  forced, so the clip's soundtrack is the vocal itself. The spike ran it on Tela 0.5.20: the mouth opened with the
  vocal and closed after it; on the warm server a 3-second clip at 0.5 MP took 32 seconds.
- **Input.** The item's keyframe (a frontal face, as for every **Lip-Sync Shot**) and its audio: the vocal stem of a
  music video, the speaker stem of an episode. `audioStartSeconds` and the duration select the part of the stem that
  is sent.
- **Length.** From the audio (a lip-sync clip's length comes from its audio), rounded up to the next `17k+5` frames,
  at most 27 seconds.
- **Prompt.** The prompt names the audio as `<Audio 1>` and says the character lip-syncs it; the words are not
  written out. A prompt with a `<d>` block or a speaker id such as `(S1)` is refused: those are for speech MiniMax H3
  generates itself (F18). An H3 prompt of the reference form (ST-186) is checked the same way.
- **Provider.** `providers.lipsync: tela`, or a `model_choice.lipsync` that names the tela model. A project whose
  video provider is `tela` lip-syncs on `tela` by default, as a ComfyUI project lip-syncs locally (ADR 0053).
- Everything else – uploads inside the request, checks before the first call, GPU handover, cost 0 – is as in ST-185.

## Acceptance Criteria

Scenario: A lip-sync clip is generated from the keyframe and the vocal segment
  Given a project with providers.lipsync "tela", a ready Tela server and a lip-sync item with a keyframe, a vocal stem, audioStartSeconds 12 and a duration of 3 seconds
  When the generation batch runs
  Then Tela gets the keyframe and seconds 12 to 15 of the stem as references with the audio forced, for 73 frames
  And the filed clip's soundtrack is that part of the stem

Scenario: A prompt that writes out the words is refused
  Given a lip-sync item on the tela provider whose prompt contains "<d>[German] Guten Morgen</d>"
  When the generation batch runs
  Then the batch is refused with "A lip-sync prompt on tela names <Audio 1> and carries no <d> block or speaker id: the words come from the audio"
  And nothing is sent to Tela

Scenario: A vocal segment longer than 27 seconds is refused
  Given a lip-sync item on the tela provider whose vocal segment is 30 seconds long
  When the generation batch runs
  Then the batch is refused with "tela/minimax-h3-lipsync makes clips of at most 27 s; this item asks for 30 s"
  And nothing is sent to Tela

Scenario: A tela video project lip-syncs on tela without a lip-sync provider
  Given a project with providers.video "tela" and no providers.lipsync
  When a lip-sync item of the project is resolved
  Then it runs on tela/minimax-h3-lipsync

## Out of Scope
- Several speakers in one clip with one audio reference each
- Speech that MiniMax H3 generates itself: that is a clip with sound (ST-185, ST-188), not a lip-sync shot
- Judging lip-sync quality: the art director's verdict as for every clip

## Open Questions
- none
