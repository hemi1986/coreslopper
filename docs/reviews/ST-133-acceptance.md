# Acceptance – ST-133: A storyboard of a project that cuts Shorts marks three Short openers
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-opener-count.test.ts` → 8 passed; full `npx vitest run` → 1992 passed, 23 skipped, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Three openers on three lines validate | tests/short-opener-count.test.ts | Then is asserted. Given and When are not: the test calls `resolveStoryboard` with a hand-passed `shortOpeners: "fail"`. No project, no 9:16 format, no `storyboard: running` state, no `validateProject`. | Fail – wrong entry point |
| Fewer openers fail while the storyboard is being written | same | The literal message is asserted for 2/2 and 1/1. The When is again `resolveStoryboard` with the flag set by hand. The real wiring (`shortOpenerPolicy` fed from the config, the track duration and `state.stages.storyboard.status` in `packages/cli/src/validate.ts`) is not exercised. | Fail – wrong entry point |
| A finished storyboard only warns | same | The warning text is asserted. The "stage is done" to `warn` mapping is only unit-tested on `shortOpenerPolicy`. Nothing runs it through `validateProject`. | Fail – wrong entry point |
| An internal project needs no opener | same | The test simply omits the flag. It never sets `distribution: internal`. The exemption is covered only by a `cutsShorts` unit test. | Fail – wrong entry point |

The traceability check passes (4/4 titles). The helper unit tests (`cutsShorts`, `shortOpenerPolicy`) are sound. The 8 tests pass. Two other post-credits tests were adjusted to a finished storyboard, which is correct.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | no (read-only validation) | – | n/a |
| Texts from message catalogs | yes | The text is the story's literal and matches the other validation errors | OK |
| No personal data in logs | yes | Only counts are in the message | OK |
| Existing projects keep validating | yes | Full suite green. The finished-storyboard case warns. The demo is exempt via `releasedPublicly`. | OK |
| Performance | yes | A single pass over the shots | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Wiring in `validateProject` (status, duration, config) is untested. A typo there, such as a wrong status or the wrong duration for the 180 s episode threshold, would pass every test. | Yes – scenario When is "the stage runner validates the project" | Fix now: drive the 4 scenario tests through `validateProject` or the real project fixture. See the finding below. |
| An opener whose start is neither a line nor a word anchor counts as the "" line in the set | ST-132 already rejects such an opener before the count | no fix – unreachable |
| Two openers on one line count once; the 1/1 case is tested | Story Context | OK |
| An opener in a post-credits scene | ST-132 rejects it | OK |
| Episode duration: `effectiveTiming.audio.duration` is used for the 180 s threshold. For a music video with a scene this is the song track. | Context: "an episode over 180 s" | Question: recommend no fix, the duration is the track's |
| Failed or reset storyboard stage becomes `fail` (`status !== 'done'`) | Story Context | OK, unit-tested |

## Findings
- **Blocker:** all four scenario tests go through `resolveStoryboard` with the `shortOpeners` flag passed by hand. The *When* ("the stage runner validates the project") is `validateProject`, and the Given states (9:16 format, public, stage running or done, distribution internal) are never set up. The only new production wiring (`validate.ts` and `shortOpenerPolicy`) is untested end to end. No `merge-blocker` tag: this is a test-fidelity gap, not a security, privacy, authorization, injection, server-error or rule-bypass gap.

## Verdict
**not accepted.** The behaviour looks correct by reading, and the suite is green. But the scenarios are not checked through the real entry point, as the process requires. Fix now: write the four `ST-133:` tests against a project fixture (public music video, 9:16 derivative, `state.json` storyboard status running or done, one with `distribution: internal`) that calls `validateProject`.

Findings: blocker 1, major 0, minor 0, question 1. Merge blockers: 0.
