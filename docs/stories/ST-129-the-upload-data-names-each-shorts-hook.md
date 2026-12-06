---
id: ST-129
title: The upload data names each Short's hook
type: domain
context: BC-Release
aggregate: AGG-ReleasePackage
command: CMD-WriteUploadData
ui: false
priority: must
size: null
risk: null
events: [EVT-UploadDataWritten]
depends_on: []
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user releasing a music video, I want the upload data to say for every Short which line it opens on, what frame 0
shows and why a stranger would stop, so that the pick is a decision I can read and the learnings can quote it.

## Context
The agent writes `review/upload.yaml` in `qa-export`; the hook validates it on every write (`validate-file`). Decided
by the user on 2026-12-06 (HS-272, HS-274, Q3, Q6, Q12); ADR 0066 (proposed).

New fields of a Short entry (`UploadShortSchema`), all optional in the schema so that the upload data of released
projects still validates; QA requires the hook before a release starts (ST-130):

- `hook.line`: the id of the hook line. It must be a line of the project's effective timing; otherwise the file is
  refused with `shorts.<i>.hook.line: "<id>" is no line of the timing`.
- `hook.frame0`: one sentence on what frame 0 shows; `hook.why_stop`: why a viewer who does not know the channel
  stops. Both are required inside `hook`, trimmed, 1–300 characters.
- `hook.applies`: optional, 1–300 characters: the past result of the Short learnings the pick applies (ST-141).
- `length_reason`: optional, trimmed, 1–300 characters: why this Short is longer than the Short target.
- File level, `shorts_note`: optional, trimmed, 1–500 characters: why the release has fewer than three Shorts, e.g.
  that the storyboard has no opener.

A text of only spaces counts as empty. `schema/upload.schema.json` is generated again (`npm run schema`).

## Acceptance Criteria

Scenario: A Short entry with its hook validates
  Given a music video whose timing has the line "l24" and an upload file whose Short "Z1-works" has the hook line "l24", the frame-0 sentence "A laptop burns on a desk, the title line in white capitals" and the reason "Fire and a sentence every developer has said"
  When the agent writes review/upload.yaml
  Then the file validates
  And the upload data of "Z1-works" holds that hook

Scenario: A hook line that is not in the timing is refused
  Given the same music video and an upload file whose Short "Z1-works" has the hook line "l99"
  When the agent writes review/upload.yaml
  Then the file is refused with 'shorts.0.hook.line: "l99" is no line of the timing'

Scenario: A hook without its frame-0 sentence is refused
  Given the same music video and an upload file whose Short "Z1-works" has the hook line "l24", a reason, and a frame-0 sentence of only spaces
  When the agent writes review/upload.yaml
  Then the file is refused and the message names shorts.0.hook.frame0

Scenario: Upload data without hooks still validates
  Given a released music video whose upload file has three Shorts without a hook, a length reason or a Shorts note
  When the agent writes review/upload.yaml
  Then the file validates

## Out of Scope
- `variant_of` (ST-142)
- Requiring the hook, or comparing it with the Short record: QA does that (ST-130)
- Showing the hook on the release board or in `upload.md`

## Open Questions
- none
