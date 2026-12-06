---
id: ST-146
title: Import a run file's shell calls as a terminal recording
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ImportTerminalRecording
ui: false
priority: should
size: null
risk: null
events: [EVT-TerminalRecordingImported]
depends_on: [ST-122]
labels: [feature:kataster-run-import]
feature: kataster-run-import
status: in-progress
---

## Story
As a user making an explainer episode, I want to turn a recorded agent session into a terminal recording of my
project, so that a Terminal shot can play real commands and output without me typing them into a YAML file.

## Context
Feature `kataster-run-import`. A new CLI command `import-run <file> [project] --name <name>` reads a JSON file in the
format `kataster.run`, version 2, and writes `terminal/<name>.yaml` of the project in the terminal recording format of
ST-122. No new component and no new project kind: the result is an ordinary terminal recording, and `validate`
checks it as it does a hand-written one. The product knows the file format only – not the tool or harness that wrote
it. `--name` defaults to the file's base name.

- **Which events become entries.** A `tool` event of `kind: shell` becomes a `command` entry with the text of
  `command`, at the event's `at`, and an `output` entry with the text of `output.text`, at `at` plus `durationMs`.
  Status `error` gives the output the tone `error`; `ok` gives none. A call without output gets no output entry. A
  call still `unfinished` gets its command only. Thinking, text, prompts, `wait`, `file-change`, subagent events and
  every tool call of another kind (read, search, edit, write, web, question, other) are left out, and so is any
  event with `withheld` (a call on a private file of the harness: its command is a placeholder). Commits are ST-147.
- **Cutting.** An output of more than `--max-lines` lines (default 20, a positive integer) keeps its first and its
  last lines with a line `…` for the middle, half and half (the first half rounds up). A command whose event has
  `commandTruncated` is followed by an output entry `# command cut, <commandChars> characters` with the tone
  `muted`. A text that the file already cut (`output.truncated`) is cut again only if it is still above the limit.
- **Range.** `--from <n>` and `--to <n>` keep only the events whose `seq` lies in the range, inclusive; either may
  stand alone. `--from` above `--to`, or a range with no shell call in it, is refused.
- **Refusals** name the file and write nothing: not JSON; `format` not `kataster.run`; a `version` other than 2 – the
  message names the version found and the one this command reads; no shell call to import (a file of only
  reads and thinking would write an empty recording, which validation refuses).
- **An existing file** `terminal/<name>.yaml` is not overwritten; `--force` replaces it. The command prints the path,
  the number of entries and how many outputs it cut.
- The recording's `title` is its name; `prompt` is left out.

Input rules: `<file>` required, a path; `--name` a slug of letters, digits, `-` and `_`, not trimmed or case-folded
(`Notes` and `notes` are two files); `--max-lines` a positive integer; `--from` and `--to` non-negative integers.

## Acceptance Criteria

Scenario: Shell calls become command and output entries
  Given a run file of version 2 with a shell call "npm test" at 10:00:00 lasting 4 s with the output "12 passed"
  And a read call and a thinking event between it and a second shell call "git status"
  When the user imports it as "notes-app" into the project
  Then terminal/notes-app.yaml holds the entries command "npm test", output "12 passed" at 10:00:04, and command "git status" with its output
  And the read call and the thinking event are not in it
  And validation accepts the recording

Scenario: A long output and a cut command are shown as cut
  Given a shell call whose output has 60 lines and a shell call marked commandTruncated with 3,200 characters
  When the user imports the file with --max-lines 10
  Then the 60-line output keeps its first 5 and its last 5 lines with a line "…" between them
  And the cut command is followed by a muted entry "# command cut, 3200 characters"

Scenario: Another version is refused
  Given a run file with the format "kataster.run" and the version 3
  When the user imports it
  Then the command fails naming version 3 and that it reads version 2
  And no file is written in terminal/

Scenario: An existing recording is kept, and a range picks the events
  Given terminal/notes-app.yaml exists
  When the user imports a file as "notes-app" without --force
  Then the command fails naming terminal/notes-app.yaml and --force, and the file is unchanged
  And with --force --from 12 --to 20 only the shell calls whose seq lies in 12 to 20 are in the new file

## Out of Scope
- Commits (ST-147)
- Importing asciinema `.cast` files, ANSI colours, any other run format
- Picking a range by time or by prompt, editing the result on the board
- Redacting secrets: the file is redacted by whatever wrote it; the user reads the recording before it is published

## Open Questions
- none
