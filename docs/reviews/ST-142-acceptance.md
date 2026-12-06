# Acceptance – ST-142: The upload data names a Short variant
Date: 2026-12-06 · Tests run: `npx vitest run tests/upload-short-variant.test.ts` → 5 passed, 0 failed; `npm run typecheck` green; `npm run schema` leaves the tree clean · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A variant of an earlier Short validates | `ST-142: A variant of an earlier Short validates` (tests/upload-short-variant.test.ts) | Given: Z1, Z2, Z3, then Z4 as variant of Z1, written as YAML. When: `validateChangedFile`, the hook's entry point. Then: resolves `'upload data'`; `loadUploadData` shows Z4 with `variant_of: 'Z1-works'` and Z1 without it. All asserted with literals. | OK |
| A variant of an unknown Short is refused | `ST-142: A variant of an unknown Short is refused` | Given: Z4 is a variant of "Z9-none". Then: details equal exactly `['shorts.3.variant_of: "Z9-none" is no other Short of this file']`. | OK |
| A variant of a variant is refused | `ST-142: A variant of a variant is refused` | Given: Z5 varies Z4, which varies Z1. Then: exactly `['shorts.4.variant_of: "Z4-works-b" is itself a variant']`. | OK |
| A variant listed before its original is refused | `ST-142: A variant listed before its original is refused` | Given: Z4 (variant of Z1) is listed first. Then: exactly `['shorts.0.variant_of: list "Z4-works-b" after "Z1-works"']`. | OK |

Traceability: `check-scenarios.ts ST-142` → 4/4 covered. An extra test covers a Short that varies itself and `main`.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Schema regenerated (`npm run schema`) | yes | `schema/upload.schema.json` gains `variant_of`; regenerating leaves no diff | OK |
| Rules of CMD-WriteUploadData / data model | yes | Matches the rule "another Short of the file, listed before it, that is no variant itself" | OK |
| Journal entry, message catalogs, personal data in logs, UI size, list speed | no | Pure schema validation, no UI, no new command output | n/a |
| Messages in the story's exact wording | yes | Literal match in the tests | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `variant_of` as `null`, a number, an object, an array or `""` | merge-blocker check (5xx on client input): all end in a normal validation issue, no crash (tried) | no fix – already refused |
| Other case or surrounding spaces in the name ("z1-works", " Z1-works") | merge-blocker check (rule-bypass): refused as "is no other Short of this file"; Short names are strict `[A-Za-z0-9_-]`, so there is no normalisation gap (tried) | no fix – already refused |
| Two Shorts that vary each other (A to B, B to A) | "no variant itself" | no fix – both are refused as "is itself a variant" (tried) |
| `""` yields two messages (min length and unknown name) | none | no fix – cosmetic, still refused |
| The variant's `hook.line` equal to the original's | story: QA compares them (ST-143) | no fix – ST-143's scope |
| Release calendar or layout ignoring `variant_of` | story: "a later slot" follows from the list order | no fix – the order is enforced here, and the calendar needs no change |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
