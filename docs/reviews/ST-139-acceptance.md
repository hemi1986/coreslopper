# Acceptance – ST-139: The user records TikTok and Instagram numbers and a note per Short
Date: 2026-12-06 · Tests run: `npx vitest run tests/short-measurements-platforms.test.ts tests/board-short-numbers.test.ts tests/short-measurements.test.ts tests/board-release.test.ts` → 47 passed, 0 failed; `npx vitest run -t "ST-139"` → 4 passed; `tests/schema.test.ts` 3 passed; `npm run typecheck` clean · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user saves a TikTok Short's numbers | `tests/short-measurements-platforms.test.ts` | Given: the TikTok post has its done mark. When: `recordShortMeasurement` with the typed strings "2300", "6,4", "18 %" at "48h" (the command's real entry point; the route is covered in `board-short-numbers.test.ts`). Then: literals 2300 / 6.4 / 18 are read back from the file; `by: user` and the hours are asserted too. | pass |
| A skip rate over 100 is refused | same | Given: Instagram post done. When: views "640", skip rate "120" at "7d". Then: the exact message "Skip rate: a percentage from 0 to 100." and the field name are asserted; "measurements unchanged" is asserted as no file written. | pass |
| A note belongs to the Short on every platform | `tests/board-short-numbers.test.ts` | Given: YouTube and TikTok done. When: POST to the board's real `/measurements` route with TikTok, "7d", views "2500" and the note. Then: the note is in the response and in `notes` of the file; the board data of the YouTube card and the TikTok card both carry it, and another Short has none. "The board shows it" is checked on the page data, not the DOM; the page code that draws it (`renderNumbers`) is a small step from there. | pass |
| The measure event is done once every posted platform has the point | `tests/short-measurements-platforms.test.ts` | Given: YouTube and TikTok done, Instagram not, a YouTube 48h measurement, the event is open (asserted undefined before). When: TikTok "48h" with views "2300". Then: `measure:Z1-works:48h` is `{done: true, at, by: 'user'}`; the "7d" event stays open. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size | yes | The note field and the new fields reuse the `.number-field` styles; the form is the one of ST-138 | OK |
| Texts from the message catalogs, both languages | yes | `release.js` has en and de strings for every new field, error text, the note label and the per-platform empty hints; a test checks the German texts | OK |
| Command writes its journal entry / events | yes | `EVT-ShortMeasured` and `EVT-ShortMeasurementRefused` are the saved and the refused answer; the measure event's done mark is written in the same release-lock write (`updateStatusHeld`) | OK |
| Locking | yes | Every write runs inside `withReleaseLock`; the lock is not reentrant and the held variant avoids a deadlock | OK |
| Schema contract | yes | `schema/short-measurements.schema.json` is regenerated; a file of ST-138 without `notes` still reads (tested) | OK |
| No personal data in logs | yes | Nothing is logged | OK |
| Lists fast with realistic data | n/a | one file read per save, the board reads one file | OK |
| Security advisories | n/a | no dependency change | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Malformed body: a note that is a number or an object, `numbers` null or an array | Merge-blocker check: no 5xx. A non-text note is refused with the field named "note" (tested); a bad `numbers` gives 400 (tested). | no fix – covered |
| Note of 500 emoji, 501 characters, only spaces | Context rule (500 characters, trimmed, empty removes it) | no fix – tested |
| The same Short with other case or spaces in the id | A post id must be in the calendar exactly, otherwise 400; the note is keyed by the calendar's name | no fix – no bypass |
| Fields of another platform sent for TikTok or Instagram (e.g. `skip_rate` on TikTok) | AGG invariants: each platform has its own fields | no fix – silently ignored and not stored (tested); the file schema is strict |
| A platform is posted after the measure event was already done | Rule says "when every platform the Short has a done mark on has a measurement"; the done mark is never withdrawn (a fact) | no fix – the event keeps its mark; a later post does not reopen it |
| The "YouTube measurement without a viewed percentage does not count" rule (`isComplete`) has no test, since the file schema still requires `viewed` and the pull is ST-145 | Context of the story | no fix – ST-145 must test it when it allows an incomplete YouTube point |
| X refusal text "X has no Short numbers." is English in the German board | the page shows `refusal.message` as is; an X post has no Numbers block, so the user cannot reach it | no fix – unreachable from the page |
| An open form of another card keeps an old note after a save | the page re-renders the project after every save and updates the note on all cards of the Short | no fix |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0 (the remarks above are all `no fix`), question 0. Merge blockers: 0.
