---
id: ST-123
title: The render plays a terminal recording in each format's own layout
type: domain
context: BC-Render
aggregate: AGG-Render
command: CMD-RenderFormat
ui: false
priority: should
size: null
risk: null
events: [EVT-FormatRendered, EVT-RenderFailed]
depends_on: [ST-122]
labels: [feature:terminal-motion]
feature: terminal-motion
status: in-progress
---

## Story
As a user making an explainer episode, I want a Terminal shot to play its part of my recorded session readably in
every format, so that the terminal carries the picture between the speaker's shots.

## Context
Feature `terminal-motion`. Prototype: prototype/terminal-motion – Does a recorded terminal session carry the picture
of a 12-minute explainer, in 16:9 and 9:16? – Yes: full window by default in both formats, a camera that follows the
cursor now and then in 16:9, an inset only for short passages (user, 2026-12-05). The prototype's component
(`packages/remotion/src/components/Terminal.tsx` on that branch) is a reference, not code to merge.

- **Data path**: the CLI passes the recording that validation read (ST-122) to the component as props, like a
  ChatWindow's chat lines; the browser loads no file. The render record's inputs hash covers it, so an edited
  recording makes the render stale.
- **Retiming**: commands type at `cps` (default 18), outputs appear at 24 lines a second, a recorded gap is kept but
  clamped between 0.3 s and `maxPause` (default 1.5 s), 0.4 s lead-in. A finished command shows a bare cursor until
  its output comes; after the range a new prompt with a blinking cursor. Past the shot's end the shot cuts off.
- **Look**: the style bible's mono font with ligatures off (`===` stays three characters), dark terminal surface, the
  prompt in the palette's primary colour, the recorded time (hh:mm:ss) dimmed before each prompt, tones `ok`, `error`
  and `muted` as green, red and grey.
- **Layouts**:
  - `full`: a window with a title bar (the recording's `title`), the newest lines at the bottom as they scroll.
    Landscape about 84 columns, portrait 40.
  - `camera`: no window. The camera eases to the cursor line and pulls back on long output (about 64 columns
    close up, about 72 % scale pulled back). In a portrait format it is drawn as `full`.
  - `inset`: the window over the media layer below it. Landscape on the left 64 % of the frame, portrait in the
    lower half above the platforms' bottom controls.
- **Portrait**: the prompt shrinks to `$`, the time loses its brackets, and long lines wrap instead of the type
  shrinking.

Render tests stay opt-in (`CORESLOPPER_RENDER_TESTS=1`); the playback model (rows on screen at a time) is a pure
function and tested without a render.

## Acceptance Criteria
Scenario: A full Terminal shot types commands and shows their output with the recorded time
  Given a Terminal shot with entries [3, 7] of terminal/notes-app.yaml, whose entry 3 is the command "npm test" recorded at 14:02:20
  When the stage runner renders a still of the shot after the command was typed and its output came
  Then the still shows "14:02:20", the prompt and "npm test", followed by the output lines of entries 4 to 7
  And the entries 1 and 2 above them as scrollback

Scenario: Portrait shortens the prompt and wraps long lines
  Given a project with the master 16:9 and the derivative 9:16
  And a full Terminal shot whose output has a line of 60 characters
  When the stage runner renders a still of the shot in 9:16
  Then the prompt shows as "$" after the time without brackets
  And the 60 characters wrap onto two lines at the same type size as every other line

Scenario: A camera shot is drawn as a full window in portrait
  Given a Terminal shot with layout camera
  When the stage runner renders stills of the shot in 16:9 and in 9:16
  Then the 16:9 still shows the terminal without a window frame, close up on the cursor line
  And the 9:16 still shows the full window as for layout full

Scenario: An inset leaves the media below it visible
  Given a mixed shot with a footage layer of the speaker and a Terminal layer with layout inset
  When the stage runner renders stills of the shot in 16:9 and in 9:16
  Then the 16:9 still shows the terminal window on the left and the footage on the right
  And the 9:16 still shows the footage in the upper half and the terminal window below it

## Out of Scope
- Synchronising entries with single words of the takes
- Several terminals in one shot
- ANSI colours

## Open Questions
- none
