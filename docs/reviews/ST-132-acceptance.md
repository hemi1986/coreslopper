# Acceptance – ST-132: A Short opener is checked by validation
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-opener.test.ts` → 5 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A marked shot on its hook line validates | `tests/short-opener.test.ts` | Given: line l24, shot-012 with `shortOpener`, cut, exact text. Variants for word start, case/parentheses, KineticLyrics. Then: the storyboard resolves with 3 shots. When goes through `resolveStoryboard` (core), not `validateProject` / the stage runner. | pass (remark 1) |
| An opener that starts on a section is refused | same | Section start, line with offset, line end all refused. Message literal from the scenario, plus the anchor description. | pass |
| An opener that does not show its hook line is refused | same | Other text, missing text, reordered words with KineticLyrics. Literal message asserted. | pass |
| An opener that fades in is refused | same | Dissolve 0.5 s. The literal message `its transition is dissolve.` is asserted. | pass |
| (extra) post-credits line | same | Unit case for the second rule in the Context, literal message. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | `check-scenarios.ts`: 4/4 covered | OK |
| Schema regenerated | yes | `schema/storyboard.schema.json` is in the diff | OK |
| Journal entry per command | no | validation writes no journal entry here; no new command | n/a |
| Message catalogs / UI | no | validation errors in English, like the neighbouring checks | n/a |
| Personal data in logs | no | messages contain only shot ids and song text | OK |
| Performance | yes | one O(words) check per marked shot, none for unmarked ones | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| The tests call `resolveStoryboard`, not the stage runner's `validateProject`. The scenarios say "the stage runner validates the project". `validateProject` is its only caller, so the risk is low. | Test guidance: the When goes through the real entry point | no fix – the core function is the documented single check (AGG-Storyboard evidence) |
| A `cut` with a duration above 0 gives the message "a cut of N s", which the story does not spell out. | Story: "cut with the duration 0" | no fix – the check is stricter in the same direction and the message is clear |
| Extra words in the shot text beyond the hook line (for example the line plus a title) are refused, as the rule "line or a run of consecutive words" demands. | Context rule 4 | no fix |
| A `shortOpener` shot in a meme or a short episode, which cuts no Shorts, is still checked. | events.yaml: "an opener it marks is still checked" | no fix |

No crash path found: a word or line anchor naming an unknown line goes through `findLine`, which throws a `ValidationError`. No merge blockers.

Verdict: **accepted with remarks** (remark 1 only: the tests enter at `resolveStoryboard`).
