---
id: ST-165
title: The skills ask on the board where the user has to look or listen
type: task
ui: false
priority: must
size: null
risk: null
depends_on: [ST-160, ST-161, ST-162, ST-163, ST-164]
labels: [feature:a2ui-board]
feature: a2ui-board
sources: [docs/research/a2ui.md]
status: in-progress
---

## Context
Decided by the user on 2026-12-13 (feature `a2ui-board`, Q14: first the choice between candidates and the grilling's
questions with options; HS-283, delegated: the skills say where a question is asked). `ask` exists (ST-160, ST-161)
and the board answers (ST-162 to ST-164); no skill uses them yet. Workspace payload only. Load `writing-for-agents`
before editing.

## Task
- **New skill `workspace/.claude/skills/board-questions/`** (`name`, `description`, `license` only):
  - when to ask on the board: the user decides by looking at or listening to files (2 to 12 candidates), or picks
    among options whose difference a still, clip or sound shows; when not: an answer in the user's own words, a yes or
    no, a fact the agent can look up;
  - how: write the surface as a JSON file under the workspace's `.cache/`, run `npm run cli -- ask …` with the Bash
    tool's `timeout` set to 600000 (without it Claude Code cuts the call after 120 seconds, ST-161), and act on the
    result: `answered` → go on with `action`, `context`, `data`; `open` → run the same command again; `left-open` →
    tell the user that the question waits on the board, with its address, and end the step; `dismissed` → do not ask
    this key again, and go on only if the calling skill names what holds without an answer;
  - keys: `<what>-<subject>` (`still-s012`, `voice-mara`), with `-r2`, `-r3` for a later round on the same subject;
  - the surface catalog as a reference file, and three example surfaces that validate: a choice between stills with
    a note, a choice between voices with audio players, a ChoicePicker question with a text field.
- **Skills that ask** (each names the question, the key form and what holds when the user dismisses):
  - `assembly-render`, fix pass of a review round: when the user's note asks for options, or a fix left two or more
    candidates the art director passed, the agent asks which to keep instead of choosing; dismissed → the art
    director's best stays.
  - `new-series` and `character-bible`, finding a voice: the designed voices are asked as one question with an audio
    player each; dismissed → ask in the conversation.
  - `new-meme`, a moment's sound: the one to three proposed library sounds are asked with an audio player each and
    the reason from `use_when`; dismissed → ask in the conversation.
- **`workspace/AGENTS.md`**: one rule under the interactive stages – a question of the grilling whose options are
  files to compare goes to the board (`board-questions`), every other question stays in the conversation – and `ask`
  in the command list. The vendored `grilling` and `grill-me` skills stay untouched.
- **No autonomous stage asks.** The `stage-runner` agent and `ai-clips` keep deciding with the art director; the
  stage runner's rules say so in one line.
- `docs/board.md`, `docs/pipeline.md` and both board guides name where an agent asks on the board.

## Acceptance Criteria
- [ ] The three example surfaces pass `validateSurface` in a test, so the skill's examples cannot drift from the catalog
- [ ] `tests/runtime-files.test.ts` is green with the new skill classified as shipped
- [ ] In a sandbox workspace (`npm run dev:workspace`), a demo project gets each example asked with `ask`, answered on the board, and the printed answer matches the click; the three results are pasted into the story's `## Evidence`
- [ ] Each of `assembly-render`, `new-series`, `character-bible` and `new-meme` names its question, its key form and what holds when the user dismisses
- [ ] `stage-runner.md` and `ai-clips` name no `ask` call
- [ ] `npm test` and `npm run typecheck` are green

## Out of Scope
- Asking from OpenCode-specific wiring: `ask` is a CLI command and needs none
- New questions in the autonomous stages; a helper that builds a surface from file names
