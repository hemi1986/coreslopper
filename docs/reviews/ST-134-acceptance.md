# Acceptance – ST-134: A Short names the Short opener it starts on
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-hooks.test.ts` → 17 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Short on an opener names it | tests/short-hooks.test.ts | Storyboard with openers at 61.5 s is written, `cutShort` with --from line:l24 --to downbeat:40; record `opener: 'shot-012'` and no "Short opener" warning asserted. | OK |
| A Short beside the openers warns | tests/short-hooks.test.ts | Line l30 at 66 s inside shot-015 (64 s), openers 004/012/020; asserts no `opener`, the Short file exists, and the exact warning text. Remark: test uses `downbeat:40`, the scenario says `downbeat:52`; irrelevant to the rule. | OK |
| A storyboard without openers gives no warning | tests/short-hooks.test.ts | No shot is an opener; asserts no `opener` and no warning. The Short being written is implied by `recordOf`. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios: 3/3 covered | OK |
| Record schema and JSON schema updated | yes | `opener` optional in `ShortRecordSchema`, `schema/short-record.schema.json` | OK |
| Journal entry / events | yes | EVT-ShortCut record carries `opener`; refusals unchanged | OK |
| Messages from catalog | n/a | CLI warning, text literal as in the story, same pattern as the existing warnings | OK |
| No personal data in logs | yes | only shot ids | OK |
| Tolerance of one frame | yes | `1/fps + 1e-9` in `shortOpenerOf` | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| A start exactly one frame from an opener (boundary) has no test | Context: "within one frame" | no fix – the code is straightforward, the epsilon is covered by the tolerance |
| An opener whose start anchor does not resolve is silently skipped | Not stated; ST-132 validation rejects it earlier | no fix – validation owns it |
| Two openers within one frame of the start: the first in storyboard order wins | Not stated | no fix – cannot occur with valid openers |
| Malformed or missing storyboard or timing | `shortOpenerOf` returns `{}` for undefined, so no crash | no fix |

Merge blockers: none found.

## Verdict
accepted with remarks (minor: scenario 2 test uses downbeat:40 instead of 52).
