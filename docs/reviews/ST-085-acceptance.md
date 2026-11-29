# Acceptance – ST-085: Send the contact sheet's shot notes to the agent as one round
Date: 2026-11-29 · Tests run: `npx vitest run tests/board-shot-round.test.ts --reporter=verbose` → 6 passed, 0 skipped; full `npx vitest run tests` → 1432 passed, 2 skipped (thumbnail-render, unrelated); `npm run typecheck` green · Preview: none

ffmpeg note: `ffmpeg` is not on PATH, but `.tools/ffmpeg/ffmpeg` exists, which `resolveBinary` prefers. So the `skipIf(!ffmpeg)` guard was false and the annotation test ran (verbose output shows it as passed, not skipped). Without `.tools/ffmpeg` or a PATH ffmpeg (for example a clean CI checkout) that scenario's test is skipped.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Every draft shot note goes into one round | `tests/board-shot-round.test.ts` | Yes. Rounds 1 and 2 are set up, notes are added on shot-004 and shot-009, and the click goes through the tab module to the real board handler. It asserts `003.json` with `source: contact-sheet`, no `video`, both notes with shot and section, and `round: 3` in `contact-sheet.json`. It also asserts that sent notes are immutable, the round shows in the tab, the `Review:` line, `validate-file`, and the replies display. Literals are used throughout. | pass |
| A note with marks gets an annotated copy of its keyframe | same | Yes. The test decodes the PNG and checks the grey background, the circle colour at the radius, and the digit pixels for 1 and 2 against the glyph. The round folder holds only that file, and the original keyframe is unchanged. It is helper-derived geometry rather than a pure literal, but it checks real pixels. | pass (ran, not skipped) |
| Nothing to send | same | Yes. The button is disabled with "(0 notes)", and a click shows "No draft notes to send.". The direct POST returns 400 with the same text, no rounds folder exists, and the button stays disabled. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | n/a (the board writes the round file itself) | none | OK |
| Round and notes under the lock, atomic writes | yes | `withFileLock`, `writeTextAtomic`; a failed send removes its folder | OK |
| Schema (`ReviewRoundSchema` without `video` only with `contact-sheet`) and `validate-file` | yes | covered by the test "accepts a round without a video only from the contact sheet" and `validateChangedFile`; `schema/` regenerated | OK |
| UI texts | yes | button and error text appear in the tab; board.md updated | OK |
| No personal data in logs | yes | none logged | OK |
| Same-origin guard for POST | yes | the new route sits behind the board's existing guard | OK |
| Typecheck and full suite | yes | green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Note on a shot removed from the storyboard, or marks on a shot whose picture is gone | invariant "a round holds every draft"; the code rejects it and writes no round (tested) | covered |
| Sent notes stay out of the next round | invariant "a note is sent in exactly one round" (tested) | covered |
| Crash between the round write and the notes write | gap register (invariant noted as broken) | question, known gap |
| Double click or concurrent sends | the lock serialises them; the second send finds no drafts and shows the rejection | OK |
| The annotated-copy test is skipped without ffmpeg, so a CI without ffmpeg has no coverage | none | question, whether CI installs `.tools/ffmpeg` |
| Round's render version (HS-26) is not recorded; there is no render | gap register | question, out of scope |
| Annotated copies use circles with a bitmap font, tested only on a 200×100 image | none | question |

Verdict: **accepted**

Findings: blocker 0, major 0, minor 0, question 4. Merge blockers: 0.
