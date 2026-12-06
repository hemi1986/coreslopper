---
id: ST-128
title: The opening judge agent sees only a Short's opening frames
type: task
ui: false
priority: must
size: null
risk: null
depends_on: [ST-127]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Write the agent `workspace/.claude/agents/opening-judge.md` that `short-opening` (ST-127) runs headless. Load
`writing-for-agents` first. Decided by the user on 2026-12-06 (HS-273, Q5, Q7); ADR 0066 (proposed).

The judge is a stranger scrolling a feed: it does not know the channel, the song, the brief, the treatment or the
rest of the video, and it reads no file but the four frames it is given (tools: `Read` only). It answers:

- what a stranger sees, in one sentence (`SEES`);
- the concrete element that stops the scroll, or `none` (`STOPPER`);
- whether the frames are understood without sound (`WITHOUT_SOUND: yes|no`);
- whether the first on-screen line is a hook or a setup (`FIRST_LINE: hook|setup|none`);
- whether the text the joke needs is readable at 360 px (`TEXT_READABLE: yes|no|no text`);
- the subject's height as a share of the frame, the empty or near-black share of the frame (it is given the measured
  near-black share per frame), and what lies in the bottom 15 % where the Shorts UI sits (`SUBJECT_HEIGHT`,
  `EMPTY_OR_DARK`, `BOTTOM_15`);
- `VERDICT: STAY` or `VERDICT: SWIPE` with one sentence of reason (`REASON`).

Reassurance, calm, a setup, or "it gets good later" is `SWIPE`. In doubt it is `SWIPE`. The numbers (about 60 %
subject height, the dark share, the bottom 15 %) are advice for the reason, not gates: no official safe zone exists
for the Shorts player (F14), and the thresholds are unmeasured (HS-275).

## Acceptance Criteria
- [ ] `workspace/.claude/agents/opening-judge.md` exists with the frontmatter the other agents use, `tools: Read`, the answer lines of ST-127 in their order, and the rules above
- [ ] The agent text names no project file to read and says to judge only the frames it is given
- [ ] `workspace/CLAUDE.md` (Agents) and the workspace map in `workspace/AGENTS.md` name the opening judge
- [ ] The glossary entry **Opening Check** matches the agent's verdict rules
- [ ] `npm test` is green (`tests/runtime-files.test.ts` covers the new file)

## After the merge (user)
In a workspace with the released Short "It works on my machine", `npm run cli -- short-opening <project> --name <its name>`
should answer `SWIPE`: it opens on "And everything is looking fine". If it answers `STAY`, the agent is too soft
and gets a follow-up task. This check needs the user's media and is not part of the checklist.

## Out of Scope
- An opening axis for the art director; it keeps judging images against the bibles
- Judging memes, short episodes or vertical versions

## Open Questions
- none
