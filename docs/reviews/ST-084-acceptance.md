# Acceptance – ST-084: Add a shot note with numbered marks and changes in the shot modal
Date: 2026-11-29 · Tests run: `npx vitest run tests/board-shot-notes.test.ts` → 9 passed, 0 failed; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Marks are numbered in the order they are drawn | tests/board-shot-notes.test.ts | Real modal on the board handler; two drags, comments typed, "Add" clicked. Literals asserted: marks 1/2 with texts, draft (no round), storyboard.yaml byte-identical, card count | pass |
| A prompt edit becomes a change of the note | same | Modal prompt edit; the file holds change.prompts.video "fast whip pan to the left" with no other keys; storyboard still "slow push in"; draft diff shown | pass |
| A model outside the catalog is rejected | same | Over the HTTP route and through the modal: 400 with `fal has no clip model "unknown/model"`, no file written, marks, prompt and model picks still in the modal | pass |
| An empty note is rejected | same | Through the modal and the route: exact message, no file, drawn text kept | pass (the modal case does not draw marks first; the route case covers the empty body) |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios: 4/4 | OK |
| Journal entry per command | n/a here | The note is the record in review/notes; no journal convention found for review notes | OK |
| Texts from message catalogs | yes | Messages are literals as in the story; the board has no catalog elsewhere | OK |
| No personal data in logs | yes | No logging added | OK |
| Malformed input gives 4xx | yes | Test sends `{"action":`, `null`, `[]`, `"add"`, a wrong-typed prompt, 10 marks, x=1.5, an unknown shot: all 400 | OK |
| Injection/XSS | yes | Modal code only clears with innerHTML; no user text goes into it | OK |
| Locking | yes | Written under the review lock with an atomic write | OK |
| Typecheck | yes | green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Prompt changes are neither trimmed nor length-capped (only non-blank text is checked); the story limits text and mark comments to 1–4000 characters | Not named for prompts | question |
| An unchanged prompt or model pick sent as a change | none | question: does the modal send only edited fields? |
| Notes on a shot while the storyboard is invalid or missing: refused with a 400 | consistent with "shot must be in the resolved storyboard" | none |
| Concurrent adds | lock plus atomic write | none |
| Other language, long texts in the card | none | question |

Verdict: accepted with remarks (two questions, no blockers, no merge blockers).

Findings: blocker 0, major 0, minor 0, question 3, merge blockers 0.
