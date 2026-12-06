# Acceptance – ST-133: A storyboard of a project that cuts Shorts marks three Short openers
Date: 2026-12-06 (round 2, head a805b0e) · Tests run: `npx vitest run tests/short-opener-count.test.ts` → 13 passed; `-t "ST-133"` → 4 passed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Three openers on three lines validate | tests/short-opener-count.test.ts | Temp-dir public music video with a 9:16 derivative and the storyboard stage running. Openers on l8, l24 and l40. The When is `validateProject`. Then: no "Short openers" warning. | OK |
| Fewer openers fail while the storyboard is being written | same | Same project with l8 and l24 only. `validateProject` rejects with the literal text for 2 openers on 2 lines. | OK |
| A finished storyboard only warns | same | Stage done, no opener. Resolved warnings equal exactly the literal 0/0 text. Validation succeeds. | OK |
| An internal project needs no opener | same | Created with distribution internal, and the test asserts the config. The stage is running and no opener is marked. No warning. | OK |

Further tests cover the n-versus-m case (2 openers on 1 line), `cutsShorts` and `shortOpenerPolicy`.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | no (read-only validation) | – | n/a |
| Texts from message catalogs | yes | Story literal; no personal data in the message | OK |
| Existing projects keep validating | yes | Full suite green in round 1; round 2 changed only tests | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Episode 180 s threshold uses the track duration | Context: "an episode over 180 s" | no fix – the track duration is the video's duration |
| Opener with a non-line/word anchor | ST-132 rejects it first | no fix – unreachable |

Round 1 blocker (scenarios not run through `validateProject`) is resolved.

## Verdict
**accepted.**

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
