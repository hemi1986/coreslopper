# Acceptance – ST-129: The upload data names each Short's hook
Date: 2026-12-06 · Tests run: `npx vitest run tests/upload-short-hook.test.ts` → 5 passed, 0 failed; `npm run typecheck` green; `npm run schema` leaves no diff · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Short entry with its hook validates | tests/upload-short-hook.test.ts | When goes through `validateChangedFile` (the hook's entry point). Then: validates, and the loaded Short holds the hook (`toEqual` literals). The fixture's line is "l1", not "l24"; same behaviour. | pass |
| A hook line that is not in the timing is refused | same | Real entry point; asserts the exact message `shorts.0.hook.line: "l99" is no line of the timing`. | pass |
| A hook without its frame-0 sentence is refused | same | Frame-0 of only spaces; asserts the message names `shorts.0.hook.frame0`. | pass |
| Upload data without hooks still validates | same | The fixture holds three Shorts with no hook, no length reason and no note. Asserts it validates, 3 Shorts, no `shorts_note`. | pass |

Traceability: 4/4 scenarios covered (`check-scenarios.ts`).

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Schema regenerated | yes | `schema/upload.schema.json` is in the diff; `npm run schema` leaves the tree clean | OK |
| Optional fields, so released projects validate | yes | Scenario 4 | OK |
| Trim and 1–300 / 1–500 limits | yes | Extra test covers the bounds, only-spaces and trimming | OK |
| Journal entry | no | Validation only, no state change | n/a |
| Texts from message catalogs | no | The validator's error texts are as specified by the story | n/a |
| Personal data in logs | no | Messages quote only the line id | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `hook: null`, a number or a missing `why_stop` in YAML | Not named | Handled by Zod as a validation error, not a crash; no fix |
| Project without timing and a hook set | Story: line must be in the timing | Every hook is refused, since the id set is empty; conservative; no fix |
| Hook line id with other case or spaces (" L1 ") | Not named | The id is trimmed and compared exactly, so "L1" is refused; no fix |
| Misspelt key (`hok`) is silently stripped | Pre-existing Zod behaviour for the whole upload file | no fix – existing debt; QA (ST-130) requires the hook |
| Hook line check only in `validate-file`, not in `loadUploadData` | Story context names the hook validation | no fix – QA compares in ST-130 |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
