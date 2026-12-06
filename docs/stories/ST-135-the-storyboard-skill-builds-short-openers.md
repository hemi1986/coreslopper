---
id: ST-135
title: The storyboard skill builds Short openers and the art director judges their keyframes
type: task
ui: false
priority: should
size: null
risk: null
depends_on: [ST-131, ST-132, ST-133, ST-134]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Task
Teach the storyboard stage to choose the hook lines and build their shots as openers, and the release skill to cut
there. Load `writing-for-agents` first (user, 2026-12-06, HS-272, HS-273, HS-275, Q7; ADR 0066, proposed).

- **`workspace/.claude/skills/storyboard/SKILL.md`:** a section "Short openers". Before writing shots, pick at least
  three hook lines (title, punchline, strongest image) on three different lines; the shot that starts on each gets
  `shortOpener: true`. The rules `validate` checks (ST-132, ST-133) and the composition rule it cannot check: the
  subject fills about 60 % of the 9:16 frame height, there is motion from the first frame, no fade-in, no title
  card, no establishing shot; for an AI shot the keyframe prompt frames the subject large and says so; `focus` keeps
  the subject in the 9:16 crop of a 16:9 master. `storyboard.md` gets a "Short openers" table: shot, hook line, why
  a stranger stops. Completion criteria and common failures name the openers.
- **`workspace/.claude/agents/art-director.md`:** for a keyframe or clip frame of a shot with `shortOpener: true`,
  judge the 9:16 crop: an opener framed as a wide or establishing shot or as a title card, with the subject clearly
  under half the frame height, fails. The 60 % is the aim and stays a verdict note between half and 60 %
  (decided by recommendation, not reviewed by the user: a miss is cheap at the keyframe and costly at the opening
  check). Add the blocking defect to the glossary's **Blocking Defect** list and wherever the list is repeated.
- **Contact sheet:** a Short opener's tile shows the mark "Short opener" (`contact-sheet`, the board's contact
  sheet).
- **`video-qa/release.md` section 2:** when the storyboard marks Short openers, the three windows start on them; a
  start elsewhere needs a reason and still has to pass the opening check. When no opener passes, `shorts_note` says
  that the storyboard has no opener.

## Acceptance Criteria
- [ ] The storyboard skill has the "Short openers" section with the pick, the mark, the checked rules and the composition rule, and names them in its completion criteria
- [ ] The art director's instructions name the opener rule, and the glossary's blocking defects include it in the same words
- [ ] The contact sheet marks a shot with `shortOpener: true` (test), and a shot without the mark is unchanged
- [ ] `release.md` section 2 picks its windows from the marked shots
- [ ] `docs/pipeline.md` (storyboard stage) mentions the Short openers
- [ ] `npm test` is green

## Out of Scope
- A measured subject height (HS-275)
- Reading the Short learnings when choosing hook lines (ST-141)

## Open Questions
- none
