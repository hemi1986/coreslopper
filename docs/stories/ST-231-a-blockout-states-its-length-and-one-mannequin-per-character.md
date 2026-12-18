---
id: ST-231
title: A blockout states its length and has one mannequin per character
type: domain
context: BC-Render
aggregate: AGG-Blockout
command: CMD-RenderBlockout
ui: false
priority: should
size: null
risk: low
events: [EVT-BlockoutRendered, EVT-BlockoutRefused]
depends_on: [ST-224, ST-229]
touches: ["packages/core/src/blockout.ts", "packages/cli/src/blockout.ts", "workspace/.claude/skills/ai-clips/**", "tests/helpers/blockout-project.ts"]
labels: []
status: ready-for-human-review
---

## Story
As a stage runner, I want `blockout <project> <shot>` to refuse a blockout whose `seconds` is not its length or that
gives one character two mannequins, so that the file says what is rendered and every character has one place in the
shot.

## Context
Two rules the reviews of ST-224 found open, decided by the user (`docs/stories/OPEN_QUESTIONS.md`, ST-224, 2026-12-18)
and now invariants of AGG-Blockout. Both are checks of CMD-RenderBlockout, which the artifacts hook runs on edit too
(ST-224); a refusal names every broken rule at once and leaves an earlier render in place, as before.

- **`seconds` is the blockout's length.** The length still comes from the shot: its length rounded up to 17n+5 frames
  at 24 fps (a 3 s shot is 73 frames, a 5 s shot 124). The file's required `seconds` states that length: it is right
  when `seconds × 24`, rounded to the nearest whole number, is the frame count – so within half a frame, about
  0.02 s. Today the field is ignored, and `seconds: 10` on a 3 s shot passes. The refusal names the value to write,
  the frame count divided by 24 with four decimals.
- **One mannequin per character.** Every character on screen is exactly one named mannequin. Today two mannequins
  that name the same character pass, and the render record lists the character once. Extras are not counted: a
  blockout may have several mannequins without a character.

The reference the ai-clips agent writes from, `workspace/.claude/skills/ai-clips/blockout.md`, says today "Write the
shot's own length in `seconds`" and shows `"seconds": 5`. It changes with the check, or every blockout written from it
is refused: it tells the agent to write the rounded length and its example states `5.1667`. The test fixture of
ST-224 (`seconds: 3` on a 3 s shot) states `3.0417`.

The default length of ST-223's composition is `seconds × 24` rounded; with a right `seconds` it is the rendered frame
count, and nothing changes there.

## Acceptance Criteria

Scenario: A blockout that states its length is rendered
  Given the AI clip "shot-004" of 3 seconds plans a blockout and shows "mara" and "teo"
  And its blockout states seconds 3.0417 and has one mannequin for "mara" and one for "teo"
  When the stage runner renders the blockout of "shot-004"
  Then the preview and the depth video of "shot-004" are written with 73 frames each

Scenario: A blockout whose seconds is not its length is refused
  Given the AI clip "shot-004" of 3 seconds plans a blockout and was rendered before
  And its blockout now states seconds 3
  When the stage runner renders the blockout of "shot-004"
  Then the render is refused with "shot-004: seconds is 3 but the blockout lasts 3.0417 s (73 frames at 24 fps)"
  And the files of an earlier render of "shot-004" are unchanged

Scenario: A second mannequin for the same character is refused
  Given the AI clip "shot-004" shows "mara" and "teo" and its blockout has two mannequins for "mara" and one for "teo"
  When the stage runner renders the blockout of "shot-004"
  Then the render is refused with "shot-004: the character mara has 2 mannequins, a character on screen has exactly one"

Scenario: The artifacts hook names both broken rules on edit
  Given the AI clip "shot-004" of 3 seconds shows "mara" and "teo"
  When the ai-clips agent saves a blockout of "shot-004" that states seconds 3 and has two mannequins for "mara" and one for "teo"
  Then the artifacts hook blocks the edit with "shot-004: seconds is 3 but the blockout lasts 3.0417 s (73 frames at 24 fps)"
  And the same message holds "shot-004: the character mara has 2 mannequins, a character on screen has exactly one"

## Out of Scope
- How the length is derived: it stays the shot's length rounded up to 17n+5 frames
- A blockout file written before this story: it is refused until its `seconds` is corrected, and the message names the
  value
- More than one extra, and the limits of 3 named mannequins and 6 in all (ST-224)

## Open Questions
- none
