---
id: ST-200
title: A failed clip whose verdict names a fix operation is requeued as a clip edit or a clip dub
type: domain
context: BC-GenerationQueue
aggregate: AGG-GenerationQueue
command: CMD-ApplyVerdict
ui: false
priority: could
size: null
risk: null
events: [EVT-AttemptFiled, EVT-QueueItemRequeued, EVT-QueueItemNeedsFix]
depends_on: [ST-192, ST-195, ST-199]
labels: [feature:tela-provider]
feature: tela-provider
sources: [docs/research/tela-local-provider.md]
status: ready-for-human-review
---

## Story
As a user, I want a clip that fails for one local defect to be repaired by the queue itself, so that a wrong hand
or a bad soundtrack does not wait for me when the art director already said how to fix it.

## Context
Feature `tela-provider`, decided by the user on 2026-12-14 (Q12: the art director may prescribe the new operations
as a fix). Until now every failed clip leaves its item needing a fix; only failed images are requeued.

- **When.** The verdict of a failed clip names a fix operation (ST-199): `edit` with a fix prompt and a mask box, or
  with `face_fix` and a box, or without a box for a prompt-only edit; or `dub` with a fix prompt.
- **Requeue.** The item is requeued as that operation on the failed attempt: `editVideo` (ST-192) or `dubVideo`
  (ST-195) with the failed attempt's clip as `source`, the verdict's fix prompt as prompt, its box as mask, the
  blocking issues as focus, and a new order. The result is the item's next attempt and gets a verdict like any
  attempt.
- **Only with a model and attempts left.** The requeue happens when the project's `video_edit` (or `video_dub`)
  resolves to a model and the item has attempts left (`max_attempts`). Otherwise the item needs a fix, as before.
- **A clip that fails as a whole** – a verdict without a fix operation – needs a fix, as before.
- The failed attempt's file is kept; the edit never changes it (ST-192).

## Acceptance Criteria

Scenario: A failed clip with a masked edit as its fix is requeued as a clip edit
  Given a project whose video_edit resolves to tela/minimax-h3 and a clip item whose attempt 1 failed with the fix operation "edit", the fix prompt "five fingers on her left hand" and a box
  When the verdict is applied
  Then the item is requeued as editVideo with attempt 1's clip as source, the fix prompt and the box as mask
  And the blocking issues are its focus

Scenario: A clip with good picture and bad sound is requeued as a clip dub
  Given a project whose video_dub resolves to tela/minimax-h3 and a clip item whose attempt 1 failed with the fix operation "dub"
  When the verdict is applied
  Then the item is requeued as dubVideo with attempt 1's clip as source and the verdict's fix prompt

Scenario: Without a clip-edit model the item needs a fix
  Given a project whose video_edit resolves to no model and a clip item whose attempt failed with the fix operation "edit"
  When the verdict is applied
  Then the item needs a fix
  And nothing is requeued

Scenario: The attempt limit ends the repair
  Given a clip item at its max_attempts whose last attempt failed with the fix operation "edit"
  When the verdict is applied
  Then the item needs a fix
  And nothing is requeued

## Out of Scope
- Requeueing a clip that fails as a whole with a new seed
- A character swap or a clip extension as a fix
- Asking the user which fix to take: the board's Region Patch and Retry stay as they are

## Open Questions
- none
