# Acceptance – ST-097: A music video takes a post-credits scene, and loses it again
Date: 2026-11-30 · Tests run: `npx vitest run tests/post-credits-scene.test.ts` → 11 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-097` → 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A post-credits scene adds its two stages | tests/post-credits-scene.test.ts | Given: music video, stages up to storyboard (and the rest) done via state.json. When: script.yaml of 12 s (1+2+9) through `validateChangedFile` (the hook's entry). Then: accepted, stage list literal with voice-track and post-credits-track before storyboard, later stages pending. | pass |
| A scene over 30 seconds is refused | same | 1 s slam + 30 s pause. Asserts ValidationError with "at most 30 seconds … add up to 31 s", state.json byte-identical, stage list unchanged. | pass |
| The scene is locked once the release has started | same | Scene recorded, calendar event ticked off, a line changed. Asserts "the release has started" and state.json unchanged. | pass |
| Removing the scene removes its stages | same | All stages done, then `removePostCreditsScene` (the CLI command's function). Asserts neither stage listed, storyboard on pending, earlier stages still done, file gone. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | partly | Hook and `post-credits remove` write state.json; no separate journal entry seen in the diff | question (see below) |
| Texts from message catalogs | n/a | Error messages are developer/agent-facing ValidationErrors, like the other hook messages | ok |
| No personal data in logs | yes | Messages carry slug and paths only | ok |
| Typecheck | yes | green | ok |
| UI / list performance | no | `ui: false` | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| script.yaml `null`, empty, `[]`, malformed YAML, no scenes | Crash rule | Probed: all end in a clean ValidationError, no 5xx/crash. No finding. |
| Scene id with other case or surrounding spaces (`Verse_1`, ` verse_1`) vs lyrics section id | Rule "scene id is no section id" | Probed: the id schema rejects both (ValidationError). No bypass. |
| Same scene saved again, deleted by hand, removal after release start | Context | Covered by extra tests (all pass). |
| Scene on a meme/episode | Rule: only a music video | Covered (removal refuses a meme). |
| Hand deletion after release started leaves the scene recorded; `validate` names the missing file | Context | Covered by test. |
| Journal entry for write/remove | conventions: every command writes its journal entry | question: confirm whether state.json recording counts as the journal entry. |
| Concurrent hook runs on the same project | none | question: release status is read under its lock, state.json is not; low risk. |

No merge blockers found.

Verdict: accepted with remarks
