# Acceptance – ST-138: The user records a YouTube Short's numbers on its post card
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-measurements.test.ts tests/board-short-numbers.test.ts tests/board-release.test.ts tests/board-shell-characterization.test.ts tests/runtime-files.test.ts` → 41 passed, 0 failed; `-t "ST-138"` → 6 passed; `npm run typecheck` green; `lint-story ST-138` green; `check-scenarios ST-138` 4/4 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user saves a YouTube Short's 48-hour numbers | `tests/short-measurements.test.ts` | Given: calendar event at 2027-01-08 18:00+01:00 with done mark, now 2027-01-10 19:10+01:00 (fixed clock). When: `recordShortMeasurement` with the typed strings `38,9` and `26,5 %`. Then: literals 748 / 38.9 / 26.5 / 512 / 4 asserted, `by: user`, 49 h. The board route is covered separately in `tests/board-short-numbers.test.ts` (200, same literals). | pass |
| A wrong number is named and nothing is saved | `tests/short-measurements.test.ts` | Both texts asserted as literals, in order; the file stays absent. The route answers 400 with the refusal in `board-short-numbers.test.ts`. | pass |
| Numbers for a post that is not marked posted are refused | `tests/short-measurements.test.ts` | `Mark the post as posted first.` asserted as a literal, the file stays absent. The route is covered too. | pass |
| Saving a point again replaces it and keeps the real hours | `tests/short-measurements.test.ts` | The earlier 7d point (900 views, engaged 500) is seeded, now 2027-01-17 02:00; asserts 1204, no engaged views, 200 h. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size (G1 desktop), G9 no refresh | yes | The Numbers block shows only once the post is done. A save fills `entry.numbers` from the answer and re-renders, so the card shows the saved numbers as the answer. The form is not re-rendered on a refusal, so it keeps what was typed. Read in the code, not run in a browser. | ok |
| Lists fast with realistic data | yes | One extra file read per board load, a `.catch` for an unreadable file, one record read per Short. | ok |
| Command writes its journal entry | n/a | conventions.md: "There is no event journal". | n/a |
| Texts from the message catalogs, English and German | yes | `release.js` `addStrings` has `de` and `en` for every text, including the German field errors with a decimal comma. `docs/board.md` is updated. | ok |
| Write under the release lock, schema generated | yes | `withReleaseLock`, atomic write, `schema/short-measurements.schema.json` regenerated, `runtime-files` test green. | ok |
| No personal data in logs | yes | Only numbers are stored; nothing is logged. | ok |
| Security advisories | n/a | No dependency change. | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| Malformed JSON, `null`, `[]`, wrong types, an unknown post, a wrong point, an unknown project | Merge blocker class "5xx on client input". Tested in `answers bad requests with 400`; the shared body reader is wrapped so a malformed body answers 400. | ok, no finding |
| Same post id with other case or spaces | Rule-bypass class. The id is matched exactly against the calendar, so `Short:Z1-works:YouTube` and ` short:…` answer 400 and create no second key. | ok, no finding |
| Input typed as a number, array, object or boolean in a field | Merge-blocker class. Named as a wrong field, never an error (tested). | ok, no finding |
| Numbers with other digits or formats (`1e2`, `-5`, `1.204`, fullwidth digits) | Story: "digits only". Refused (tested for `1e2`, `-5`; `\d` is ASCII only). | ok, no finding |
| Unreadable `short-measurements.json` | None. The board shows no points; a save answers 400 via `ValidationError`, and the file's path is in the message. | no fix – local board, a hand-damaged file |
| TikTok and Instagram posts | The story's Out of Scope; the route refuses them (`no-measurements`) and the page shows no block. The refusal text is English only, but the UI never sends it. | no fix – the block comes with a later story |
| Un-ticking the done mark after a measurement | The Done Mark is a fact, but the card hides the saved numbers while it is unticked. The data stays in the file. | question – recommend: no fix, the numbers return when it is ticked again |
| The browser page itself (hidden before done, the form keeps the typed text, German decimal comma) | Only the text helpers `refusalLines` and `savedLines` have a test; the DOM wiring has none. | no fix – no browser-test setup for the release view exists, and the wiring is small |
| The 60 s limit for a Short without a record | Story: "0 to the Short's length". `shortLength` falls back to the Short's 60 s maximum from the glossary. | no fix – a defensible default |

## Verdict
accepted with remarks

No blocker, no major, no merge blocker. The remarks are minor and none needs a fix.
