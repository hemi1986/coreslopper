---
id: ST-124
title: Terminal recordings in the docs and the storyboard agent's craft
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-123]
labels: [feature:terminal-motion]
feature: terminal-motion
status: in-progress
---

## Task
Feature `terminal-motion`. Prototype: prototype/terminal-motion – Does a recorded terminal session carry the picture
of a 12-minute explainer, in 16:9 and 9:16? – Yes: full window by default in both formats, a camera that follows the
cursor now and then in 16:9, an inset only for short passages (user, 2026-12-05).

- **Docs**: the `Terminal` component in the motion component reference of the workspace docs, with its props, the
  terminal recording format (ST-122) and an example `terminal/*.yaml`; the glossary term **Terminal Recording** is in
  `docs/glossary.md` already.
- **Craft** (`workspace/.claude/`, load `writing-for-agents` first): the storyboard skill says when to use a Terminal
  shot and how – `full` by default, a `camera` shot now and then between terminal shots in landscape for variety, an
  `inset` only for short passages over a speaker's footage; cut back to the speaker between terminal shots; a range
  per spoken line rather than one long shot; check the overrun warning of validation.
- **Demo fixture**: a small terminal recording in a fixture project that the tests of ST-122 and ST-123 use (generic
  content, no personal project).

## Acceptance Criteria
- [ ] The workspace docs describe the Terminal props and the terminal recording format with an example that validates
- [ ] The storyboard skill carries the layout rule from the prototype verdict and the advice to cut per spoken line
- [ ] `scripts/runtime-files.mjs` classifies every new file; `npm test` and `npm run typecheck` green

## Out of Scope
- A command that records a terminal session or imports asciinema files

## Open Questions
- none
