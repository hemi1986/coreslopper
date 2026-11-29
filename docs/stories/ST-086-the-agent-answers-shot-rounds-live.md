---
id: ST-086
title: The agent answers shot rounds, also in a running session
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-085]
labels: [feature:shot-workbench]
feature: shot-workbench
status: in-progress
---

## Task
Feature `shot-workbench`, decided by the user on 2026-11-29 (a hook brings a new round into the running session;
CMD-AnswerReviewRound rules of the same date). Workspace payload: load `writing-for-agents` before editing the skills,
the command and the hook.

- **Fix pass for a shot round** (`assembly-render` "Review rounds", `ai-clips`, `/video-next`): write each note's
  `change` into the shot in `storyboard.yaml` verbatim (prompt text, `model_choice`); look at the annotated image of a
  note with marks and repair each marked region (the region repair of `ai-clips`), or regenerate the keyframe when the
  note asks for it; regenerate the clip of a changed shot; answer every note in `<NNN>.replies.json` with a status per
  note as today. A round from the contact sheet does not need a re-render of the video unless a shot changed that is
  already in a render; then it re-renders like a render round.
- **Live:** a new `PostToolUse` hook in `workspace/.claude/settings.json` (any tool) runs a small script: when an open
  round exists that this workspace has not announced yet, it prints one `additionalContext` line ("Review round 3 from
  the contact sheet is open: answer it after your current step, as /video-next describes") and records the round as
  announced in `.claude/state/announced-rounds.json`. A subagent's tool step does not announce (the hook input's
  agent id); only the main session does. Nothing open, nothing printed; the script stays under 100 ms.
- `scripts/runtime-files.mjs` classifies the new hook script.

## Acceptance Criteria
- [x] A fixture shot round with a prompt change and two marks: the fix pass writes the prompt into the storyboard verbatim and the replies answer both notes (tested with the mock provider)
- [x] The hook prints the round once in the main session and nothing on the next tool step
- [x] The hook prints nothing for a subagent's tool step and nothing without an open round
- [x] `npm test` covers the hook script; `tests/runtime-files.test.ts` is green

## Out of Scope
- Interrupting the agent in the middle of a tool step or a running queue
- Notifying a session on another machine

## Open Questions
- none
