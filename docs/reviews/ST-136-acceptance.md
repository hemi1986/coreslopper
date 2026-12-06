# Acceptance – ST-136: The release calendar plans two measure events per Short
Date: 2026-12-06 · Tests run: `npx vitest run tests/release-calendar.test.ts` → 20 passed, 0 failed (check-scenarios: 4/4 covered) · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Short gets its two measure events | tests/release-calendar.test.ts | Given: slot 2027-01-08 asserted, Europe/Berlin, now 2027-01-04. When: `buildCalendar`. Then: exact events with literals (10 Jan / 15 Jan 10:00+01:00, step, item, platform). Yes | pass |
| A measure time that has passed is left out | tests/release-calendar.test.ts | Given deviates: the literal "without a calendar" cannot occur (with today 2027-01-12 the Short is placed on or after 01-12, so both measures lie in the future). The test uses an existing calendar with the Short's slot (01-08) but no measure events. That checks the intent (past 48h left out, future 7d kept, slot unchanged) via the real entry point. Acceptable. Then: only `7d` present, literal. | pass (remark) |
| A planned measure event is kept | tests/release-calendar.test.ts | Calendar with 48h moved to 09:00, now 01-12; asserts the exact `at`. Yes | pass |
| A meme gets no measure event | tests/release-calendar.test.ts | Meme input, no Shorts; asserts no measure events. The "three posts" are the default meme posts; adequate | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from the message catalogs (EN + DE) | yes | `release-texts.ts` EN/DE `cal.measure`; extra test checks both labels | OK |
| ics / release-plan.md contain the events | yes | both go through `calendarEventLabel` over all events; no dedicated test | OK (minor) |
| Journal entry / events | yes | existing EVT-ReleaseCalendarPlanned path unchanged | OK |
| Personal data in logs, performance | no | none touched | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Scenario 2's Given "without a calendar" is unsatisfiable | Story scenario itself is wrong | no fix – the test intent is kept; reword the Given to "whose calendar has the Short but no measure events" when the story is next touched |
| Short with empty `platforms` gets no measure event | not stated | no fix – such a Short has no slot events either |
| Release day moved (calendar not kept) with an old measure event | Context: kept "while the release day stays" – code uses `keep` that is empty on a moved day | no fix – consistent |
| Measure event on a skipped day | Context: skip days do not move it – code does not | no fix |

Merge blockers: 0.

Verdict: accepted with remarks
