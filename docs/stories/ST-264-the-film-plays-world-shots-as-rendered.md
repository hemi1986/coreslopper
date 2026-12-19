---
id: ST-264
title: The film plays a world shot as it was rendered
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: should
size: null
risk: medium
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-260]
touches: ["packages/remotion/src/**", "packages/cli/src/render.ts", "packages/cli/src/contact-sheet-stills.ts", "packages/core/src/**", "tests/**"]
labels: [feature:meridian]
feature: meridian
sources: [docs/research/meridian-studio.md]
status: ready-for-human-review
---

## Story
As a user, I want world shots in my film exactly as Meridian framed them, in landscape and in portrait, so that a derivative is a composed picture and not a crop.

## Context
Feature `meridian`, ADR 0075 decision 6, rule of CMD-RenderFormat. A shot of source `world` plays its clip from
`assets/worlds/` from the clip's first frame for the shot's length – the clip has exactly the shot's frames (F11 in
`docs/research/meridian-studio.md`). A format taller than wide plays `<shot>.9x16.mp4`, every other format `<shot>.16x9.mp4`; where the format's
shape differs from the clip's (1:1, 4:5) the clip covers the frame, cropped around the shot's `focus`, the centre
without one. When only one of the two clips exists, every format plays that one. The media layer's slow zoom and
colour overlay (`MediaLayer`) are not applied: the camera and the light are Meridian's. The shot's text and overlays
and the composition's global effects stay. Without a clip the shot shows the pending card every missing asset shows.
The render reaches the clips the way it reaches other project media (`withPublicAssets`), and the contact sheet's
still of a world shot is a frame of the same composition. Technical decisions are recommendations, not reviewed by the user (delegated, 2026-12-19).

## Acceptance Criteria

Scenario: A landscape format plays the landscape clip as rendered
  Given a world render of "shot-003" with both clips
  When the project is rendered in 1920x1080
  Then the render plays "assets/worlds/shot-003.16x9.mp4" for "shot-003" from its first frame
  And the clip is shown without the slow zoom and without the colour overlay

Scenario: A portrait format plays the portrait clip
  Given a world render of "shot-003" with both clips
  When the project is rendered in 1080x1920
  Then the render plays "assets/worlds/shot-003.9x16.mp4" for "shot-003"

Scenario: A square format crops the landscape clip around the focus
  Given a world render of "shot-003" with both clips and a focus at the left third of the shot
  When the project is rendered in 1080x1080
  Then the render plays the landscape clip of "shot-003", filling the frame around the left third

Scenario: A world shot without a clip shows the pending card
  Given the world shot "shot-003" has no world render
  When the project is rendered in 1920x1080
  Then "shot-003" shows the pending card

## Out of Scope
- Grading or stabilising a world clip
- A world clip as a layer of a mixed shot

## Open Questions
- none
