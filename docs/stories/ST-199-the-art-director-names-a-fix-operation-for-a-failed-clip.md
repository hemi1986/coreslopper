---
id: ST-199
title: The art director names a fix operation for a failed clip
type: task
context: BC-Review
ui: false
priority: could
size: null
risk: null
depends_on: [ST-192, ST-195]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Task
Let the art director say how a failed clip can be repaired: with a clip edit for a defect inside an otherwise good
clip, with a clip dub for a clip whose picture is good and whose sound is not. Feature `tela-provider`, decided by
the user on 2026-12-14 (Q12; CMD-GiveVerdict rule). The verdict gets one optional field; the queue acts on it in
ST-200.

## Acceptance Criteria
- [ ] The verdict schema takes an optional `fix_operation` for a failed clip: `{ type: edit, edit: prompt | mask |
      face_fix, box? }` or `{ type: dub }`. `box` is `x`, `y`, `width`, `height` as fractions of the frame, each
      from 0 to 1, as a Region Patch names its box. `mask` and `face_fix` need a box. A `fix_operation` on a pass,
      on an image or on an audio verdict is a validation error; `npm run schema` regenerates `schema/`.
- [ ] The art director agent's instructions (`workspace/.claude/agents/`, load `writing-for-agents` first) say when
      to name one: a clip edit with a mask for a local defect that stays in one place of the frame (a hand, an
      object, a sign); a face fix for a soft or drifting face; a prompt-only edit for a defect of the whole frame
      that keeps the motion (colour, weather, time of day); a clip dub for wrong, missing or garbled sound under a
      good picture. A clip that fails as a whole – wrong action, wrong character, broken motion – gets none.
- [ ] The fix prompt of a verdict with a fix operation says what the edited part shows (edit) or what is heard
      (dub), not what was wrong.
- [ ] The art director names a fix operation only when the project's `video_edit` (or `video_dub`) resolves to a
      model; the verdict request tells it whether one does.
- [ ] `verdicts.jsonl` keeps the field; the board's verdict view shows it as one line under the fix prompt ("Fix:
      clip edit, mask" / "Fix: clip dub").
- [ ] Tests: the schema accepts and refuses as listed; a verdict with a fix operation round-trips through
      `verdicts.jsonl`.
