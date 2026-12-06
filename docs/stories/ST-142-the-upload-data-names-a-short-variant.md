---
id: ST-142
title: The upload data names a Short variant
type: domain
context: BC-Release
aggregate: AGG-ReleasePackage
command: CMD-WriteUploadData
ui: false
priority: could
size: null
risk: null
events: [EVT-UploadDataWritten]
depends_on: [ST-129]
labels: [feature:short-hooks]
feature: short-hooks
sources: [docs/research/shorts-retention-analytics.md]
status: ready-for-human-review
---
## Story
As a user who wants to learn which opening works, I want to mark a fourth Short as a variant of another one, so that
two Shorts of the same song and the same hook line differ only in how they open.

## Context
Decided by the user on 2026-12-06 (HS-277, Q4, Q8): a variant comes on top of the three hook lines, and since a
Short stays a cut of the one 9:16 render, it differs by its start point: a line earlier, or a word later.

`variant_of: <Short name>` on a Short entry of `review/upload.yaml` (`UploadShortSchema`; `npm run schema`):

- it names another Short of the same file: not itself, not an unknown name
  (`shorts.<i>.variant_of: "<name>" is no other Short of this file`);
- the Short it names is no variant itself (`shorts.<i>.variant_of: "<name>" is itself a variant`);
- the variant is listed after the Short it varies, so the release calendar gives it a later slot
  (`shorts.<i>.variant_of: list "<variant>" after "<name>"`).

A variant's `hook.line` is the hook line of the Short it varies; QA compares them (ST-143).

## Acceptance Criteria

Scenario: A variant of an earlier Short validates
  Given an upload file with the Shorts "Z1-works", "Z2-deploy", "Z3-friday" and then "Z4-works-b" as a variant of "Z1-works"
  When the agent writes review/upload.yaml
  Then the file validates
  And the upload data names "Z4-works-b" as a variant of "Z1-works"

Scenario: A variant of an unknown Short is refused
  Given an upload file whose Short "Z4-works-b" is a variant of "Z9-none"
  When the agent writes review/upload.yaml
  Then the file is refused with 'shorts.3.variant_of: "Z9-none" is no other Short of this file'

Scenario: A variant of a variant is refused
  Given an upload file whose Short "Z5-works-c" is a variant of "Z4-works-b", which is a variant of "Z1-works"
  When the agent writes review/upload.yaml
  Then the file is refused with 'shorts.4.variant_of: "Z4-works-b" is itself a variant'

Scenario: A variant listed before its original is refused
  Given an upload file that lists "Z4-works-b", a variant of "Z1-works", before "Z1-works"
  When the agent writes review/upload.yaml
  Then the file is refused with 'shorts.0.variant_of: list "Z4-works-b" after "Z1-works"'

## Out of Scope
- A variant with another first frame at the same start (it would need a second render, HS-277)
- QA's comparison of the two cuts and the skill text (ST-143)

## Open Questions
- none
