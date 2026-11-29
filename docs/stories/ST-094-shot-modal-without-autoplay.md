---
id: ST-094
title: The shot modal does not autoplay and hides prompts for motion shots
type: chore
ui: true
priority: should
size: null
risk: null
depends_on: []
labels: [feature:model-catalog]
feature: model-catalog
status: in-progress
---

## Task
Two fixes in the shot modal (ST-083):

- Videos in the modal do not start when it opens; the user presses play.
- A motion shot has no prompts, so the modal shows no prompt section for it.

## Acceptance Criteria
- [x] Opening the modal of an AI shot with a clip: the video is paused at its first frame
- [x] The modal of a motion shot shows no prompt section; an AI shot still shows it

## Out of Scope
- Other changes to the modal

## Open Questions
- none
