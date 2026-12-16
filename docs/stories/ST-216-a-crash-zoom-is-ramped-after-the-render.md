---
id: ST-216
title: A crash zoom is ramped to three frames after the render
type: domain
context: BC-Generation
aggregate: AGG-CachedGeneration
command: CMD-RunGenerationBatch
ui: false
priority: could
size: null
risk: null
events: [EVT-GenerationBatchRefused, EVT-GenerationCompleted, EVT-GenerationReused, EVT-GenerationFailed, EVT-ClipRestored, EVT-GenerationFiled]
depends_on: [ST-215]
labels: [feature:h3-camera-shots]
feature: h3-camera-shots
sources: [https://github.com/loopforge0/minimaxh3-shots-skills/blob/main/scripts/snap.py]
status: ready-for-human-review
---

## Story
As a queue run, I want the clip of a crash zoom to snap the way an editor would cut it, so that the zoom H3 renders
over two seconds lands in a fraction of one.

## Context
Feature `h3-camera-shots`, ADR 0072 consequences. H3 takes 1.7–2.6 s over a crash zoom whatever the prompt says. Rule
of CMD-RunGenerationBatch: after the render of a camera shot the catalog marks as a crash zoom (`crash-zoom-in`,
`crash-zoom-out`), `generate` finds the zoom window – every frame compared (SSIM at 32 px wide) with the first and the
last frame, the stretch where the picture stops looking like the opening and starts looking like the closing – and
plays it in 3 frames, the audio over the same stretch sped up by the same factor with its pitch kept. Before and
after the window nothing changes; the clip gets shorter by the time saved. A port of the library's `snap.py` to the
CLI (ffmpeg through the existing media helpers); the agent calls no Python or ffmpeg. The manifest line records the
window and the factor. The ramped clip is what the art director judges and what is filed.

## Acceptance Criteria

Scenario: A crash zoom's window is ramped to three frames
  Given a rendered 124-frame clip of the camera shot "crash-zoom-in" whose zoom runs from frame 48 to frame 110
  When the queue run files the clip
  Then the filed clip plays the zoom in 3 frames and is 65 frames long
  And the manifest line records the window 48–110 and the factor 20.7

Scenario: A clip without a clear zoom is filed unchanged
  Given a rendered clip of the camera shot "crash-zoom-out" whose framing never changes much
  When the queue run files the clip
  Then the filed clip is the rendered clip
  And the log reads "crash-zoom-out: no zoom window found, clip left as rendered"

Scenario: Another camera shot is not ramped
  Given a rendered clip of the camera shot "dolly-zoom"
  When the queue run files the clip
  Then the filed clip is the rendered clip

## Out of Scope
- Clips with two zooms or a cut: the library's limit; the art director catches a wrong window

## Open Questions
- none
