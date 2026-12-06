---
id: ST-147
title: Import a run file's commits as git show entries
type: domain
context: BC-Storyboard
aggregate: AGG-Storyboard
command: CMD-ImportTerminalRecording
ui: false
priority: should
size: null
risk: null
events: [EVT-TerminalRecordingImported]
depends_on: [ST-146]
labels: [feature:kataster-run-import]
feature: kataster-run-import
status: in-progress
---

## Story
As a user making an explainer episode, I want every commit of a recorded session to show up as a `git show` in the
terminal recording, so that the video can show what each commit changed.

## Context
Feature `kataster-run-import`, continuing ST-146 (same command, same file, same cutting and range rules).

Every `commit` event is its own pair of entries, in the order of the file, at the event's `at`:

- a `command` entry `git show <hash>` with the `hash` of the event as the file gives it, and
- an `output` entry: the `subject`, a blank line, the list of `files` (`<status letter> <path>`, one per line –
  `A` added, `M` modified, `D` deleted, `R` renamed as `R <previousPath> -> <path>`; with `stats` a first line
  `<files> files changed, <additions> insertions(+), <deletions> deletions(-)`), then, for each file, its `diff`
  one after the other, and cut by `--max-lines` like any output (ST-146). A binary file shows its path and `Binary
  file`; a file whose `diff` is empty (a rename without a change) shows its list line only.
- **A commit without diffs** (`match` not `hash` or `subject`, so no `files`) shows the subject and the stats line the
  event holds, if any, and no file list.
- **A commit without a hash** gets the command `git show` and the subject as output; a commit with neither hash nor
  subject is left out.
- The call that made the commit stays a shell call of ST-146; the `commit` event follows it as its own entries, at
  the end of that call.
- The `--from`/`--to` range holds a commit by its own `seq`.

## Acceptance Criteria

Scenario: A commit shows subject, file list and diff
  Given a commit event with the hash "1a2b3c4", the subject "feat: add notes", two files and their diffs
  When the user imports the file
  Then the recording holds the command "git show 1a2b3c4"
  And its output starts with the subject, a blank line and the two files with their status letter and path, followed by both diffs

Scenario: A commit without diff shows only subject and stats
  Given a commit event with match "no-repo", the subject "fix: typo" and the hash "9f8e7d6"
  When the user imports the file
  Then the recording holds "git show 9f8e7d6" with the output "fix: typo" and no file list

Scenario: A long diff is cut like any output
  Given a commit whose subject, file list and diffs together have 300 lines
  When the user imports the file with --max-lines 20
  Then the output keeps its first 10 and its last 10 lines with a line "…" between them

Scenario: A commit without a hash
  Given a commit event without a hash and with the subject "wip"
  When the user imports the file
  Then the recording holds the command "git show" with the output "wip"

## Out of Scope
- Reading the repository: the diffs are those the file holds; a file exported without a repository has none
- A hash that is longer or shorter than the file gives it

## Open Questions
- none
