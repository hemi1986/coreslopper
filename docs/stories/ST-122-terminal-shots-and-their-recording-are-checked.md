---
id: ST-122
title: A Terminal shot and its terminal recording are checked by validation
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ValidateStoryboard
ui: false
priority: should
size: null
risk: null
events: [EVT-StoryboardValidated]
depends_on: [ST-107]
labels: [feature:terminal-motion]
feature: terminal-motion
status: in-progress
---

## Story
As a user making an explainer episode, I want a Terminal shot's recording and range checked before anything
renders, so that a typo in a range or a broken recording fails with the shot's name instead of an empty window.

## Context
Feature `terminal-motion`. Prototype: prototype/terminal-motion – Does a recorded terminal session carry the picture
of a 12-minute explainer, in 16:9 and 9:16? – Yes: full window by default in both formats, a camera that follows the
cursor now and then in 16:9, an inset only for short passages (user, 2026-12-05).

`Terminal` is a built-in motion component, entered in the motion registry of ST-107 (not in the old lists). It may be
a motion shot's component or a motion layer of a mixed shot. Its props in `motion.props`:

- `recording` (required): a project-relative path of a **terminal recording** under `terminal/`, e.g.
  `terminal/notes-app.yaml`, as entered.
- `entries` (required): `[first, last]`, entry numbers of the recording, 1-based and inclusive. Entries before
  `first` are the scrollback.
- `layout`: `full` (default), `camera` or `inset`.
- `cps` (optional, default 18): typing speed of commands, a positive number. `maxPause` (optional, default 1.5 s):
  the longest recorded gap the playback keeps, a positive number.

The terminal recording (YAML): `title` and `prompt` (both optional strings), `entries` (a list, at least one): each
with `at` (an ISO 8601 date-time, required), `kind` (`command` or `output`, required), `text` (a string, required,
may hold line breaks) and an optional `tone` (`ok`, `error` or `muted`). No limit on the number of entries or the
length of a text. Times need not ascend; a negative gap counts as the shortest pause.

Validation reads the recording, checks it with its schema and keeps it for the render (ST-123). Messages name the shot
and, for the recording, the file and the entry number. The overrun is computed with the retiming of ST-123
(commands at `cps`, outputs at 24 lines a second, gaps clamped between 0.3 s and `maxPause`, 0.4 s lead-in).

## Acceptance Criteria
Scenario: A Terminal shot with a valid recording and range passes
  Given an episode with terminal/notes-app.yaml of 18 entries
  And a motion shot "shot-004" of component Terminal with recording terminal/notes-app.yaml and entries [3, 7]
  When the stage runner validates the storyboard
  Then the storyboard is valid

Scenario: A range outside the recording is refused
  Given an episode with terminal/notes-app.yaml of 18 entries
  And a motion shot "shot-004" of component Terminal with recording terminal/notes-app.yaml and entries [12, 20]
  When the stage runner validates the storyboard
  Then validation fails naming "shot-004", the range [12, 20] and the 18 entries of the recording

Scenario: A malformed recording is refused
  Given terminal/notes-app.yaml whose entry 5 has the kind "input"
  And a Terminal shot "shot-004" that names terminal/notes-app.yaml
  When the stage runner validates the storyboard
  Then validation fails naming "shot-004", terminal/notes-app.yaml, entry 5 and the kinds command and output

Scenario: An inset without media below and a range longer than its shot
  Given a motion shot "shot-005" of component Terminal with layout inset
  And a mixed shot "shot-006" with a footage layer and a Terminal layer above it whose range plays 4.2 s longer than the shot
  When the stage runner validates the storyboard
  Then validation fails naming "shot-005" as an inset that needs a mixed shot with a media layer below it
  And after "shot-005" is fixed, validation passes with a warning that "shot-006" plays 4.2 s past its end

## Out of Scope
- The render of the recording (ST-123)
- Importing asciinema `.cast` files, ANSI colours, editing a recording on the board
- Typing sounds (sound cues do that today)

## Open Questions
- none
