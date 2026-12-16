---
id: ST-230
title: A blockout shot goes from the storyboard to the render with its control video
type: feature-check
ui: false
priority: should
size: null
risk: medium
depends_on: [ST-220, ST-221, ST-222, ST-223, ST-224, ST-225, ST-226, ST-227, ST-228, ST-229]
labels: [feature:blockout-control]
feature: blockout-control
status: ready-for-human-review
---

## Task
Check what only the finished feature shows (`docs/features/blockout-control.md`, FLOW-Blockout): a shot that plans a
blockout travels through validation, the blockout render, the queue, the generation and the render with no hand
edit, and a change of the plan stops it until the blockout is rendered again. Runs on the mock provider in a sandbox
workspace made by `npm run dev:workspace`, without keys and without a GPU.

## Acceptance Criteria

Scenario: A blockout shot reaches the render on the mock provider
  Given a fresh sandbox workspace with a music video whose AI clip "shot-004" of 3 seconds plans a blockout with two characters
  And the blockout of "shot-004" is written with depth control
  When the stage runner validates the storyboard, renders the blockout, adds the clips to the queue, runs the queue and renders the 16:9 format
  Then the clip of "shot-004" was generated with the depth video of its blockout as its control video
  And the 16:9 render shows the clip of "shot-004" from its in-point

Scenario: A changed cast stops the clip until the blockout is rendered again
  Given the blockout of "shot-004" was rendered
  When the storyboard gives "shot-004" a third character on screen and the stage runner adds the clips to the queue
  Then the queue refuses "shot-004" because its blockout changed since its render
  And after the blockout gains a mannequin for the third character and is rendered again, the clip is added

Scenario: The contact sheet follows the blockout through the flow
  Given the AI clip "shot-004" plans a blockout
  When the user opens the contact sheet before the render, after the render and after the blockout file changed
  Then the card of "shot-004" says "Blockout not rendered yet", then shows the preview, then says "Blockout changed since its render"

## Out of Scope
- Judging on a real GPU whether the clip follows the blockout: the spike (ST-220) and the art director in production

## Open Questions
- none
