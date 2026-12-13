# Acceptance – ST-163: The user answers a board question
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-answer.test.ts tests/board-agent-panel.test.ts tests/board-agent.test.ts` → 3 files, 44 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user chooses a still and adds a note | `tests/board-agent-panel.test.ts` | Given: real question file with picker, "Note" field and "use" action. When: picks "b", types "warmer light" in the page DOM, clicks "Use this still", and the request goes through the real `boardHandler`. Then: the file holds action "use", context candidate "b" and note "warmer light", `answered_at`, and the surface is unchanged. The card reads `Answered <time>: Use this still`, has no Button, and the Agent chip is read again. All literals come from the scenario. | OK |
| A second answer is refused | `tests/board-answer.test.ts` | Answered file, POST through the handler with candidate "c". Asserts 400, the exact text, the stored answer still "b" and the file byte-identical. | OK |
| An answer without a required choice is refused | `tests/board-answer.test.ts` | POST with missing, empty and null candidate. Asserts "Still is required.", status stays open, file unchanged. | OK |
| An action the surface does not offer is refused | `tests/board-answer.test.ts` | POST with "delete". Asserts the exact text with the quotes, status open, file unchanged. | OK |

Traceability: `check-scenarios.ts ST-163` → 4/4 covered.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Write guard (origin, content type) | yes | Test "refuses an answer the board page did not send": 403 for a foreign origin and for text/plain. | OK |
| Authorization, input hardening | yes | Malformed JSON, `null`, `[]`, a missing `data`, a wrong type and 20,000-deep nesting each give 400 with nothing written. A bad key gives 404. `__proto__` keys are handled by `hasOwn`/`fromEntries` in `surface-model.ts`. | OK |
| Journal entry | no | The question file is the record. No journal is defined for this command in the story or in the context pack. | OK |
| Concurrency | yes | Read, check and write all happen under the project's question lock, and the write is atomic. | OK |
| Texts from catalogs, English and German | yes | `agentAnswered` exists in both languages. The refusal texts come from the server in English only (see the edge case below). | OK, with a remark |
| Docs | yes | `board.md`, `board-guide.md` and `board-guide.de.md` describe answering. | OK |
| Personal data in logs | yes | Nothing is logged. | OK |
| Usable at design size, performance | yes | The card is the existing panel card, and one small request. Not run in a browser, because no preview exists. The page tests use a fake DOM. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| The German board shows a refusal in English, because the server sends the text. | Story: "The board's own texts exist in English and German". The refusals are listed only in English, and they were not reviewed by the user. | no fix – the refusal texts name the surface's own labels, and the story fixes them verbatim. Question for the user whether a German variant is wanted. |
| The surface became invalid (a file was deleted) and the user answers. | Context: a surface the board can no longer show has Dismiss only. | Covered by a test. The response is a 400 naming the reason. No change needed. |
| A double click, or an answer from two tabs. | AGG-BoardQuestion: answered at most once. | The lock plus the status check refuse the second answer, and `pending()` guards the button. No change needed. |
| A series question, and a 404 for an unknown key. | Context. | Covered by a test. |
| A very long note, or a note with HTML. | The surface's data is limited by `surfaceTooLarge`. The card builds DOM nodes and never HTML. | no fix – covered by the limit. |

No merge blockers found.

## Verdict
accepted
