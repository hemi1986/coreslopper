# Acceptance – ST-164: The user dismisses a board question
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-dismiss.test.ts tests/board-agent` → 3 files, 48 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The user dismisses an open question | `ST-164: The user dismisses an open question` (tests/board-agent-panel.test.ts) | Given: open question file plus chip "Agent: 1 waiting" asserted. When: click on the card's Dismiss button, which goes through the real route. Then: card gone, file `status: dismissed` with `dismissed_at`, the exact empty text, summary 0 and no Agent in the top bar. All asserted with literals. | OK |
| An answered question cannot be dismissed | `ST-164: An answered question cannot be dismissed` (tests/board-dismiss.test.ts) | Given: answered file with action "use". When: POST to the dismiss route through `boardHandler`. Then: 400 with "This question was already answered.", the file is byte-identical and still answered with "use". | OK |
| A question file the board cannot read is moved aside | `ST-164: A question file the board cannot read is moved aside` (tests/board-agent-panel.test.ts) | Given: invalid JSON `s013-still.json`. When: click on Dismiss of its card. Then: the original is gone, `unreadable/s013-still.json` has the same content, the panel reads empty and the chip count is 0. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from the message catalogs, both languages | yes | `agentDismiss`, `agentRefusedAnswered` and `agentRefusedDismissed` exist in de and en; a test covers a German refusal. | OK |
| Authorization and CSRF guard on the write route | yes | Origin and content-type refusals (403) are tested with nothing written. | OK |
| Input safety | yes | The key is checked against `BOARD_QUESTION_KEY`, so traversal such as `..%2F..%2Fproject` and `Not a key` return 404 (tested). The slug goes through `scopeDir`. | OK |
| Concurrency and lock | yes | Runs under the project's question lock, like answer. | OK |
| Domain rule breaks (case or whitespace variants) | yes | The key is a strict lowercase regex, so no variant bypasses it. A moved-aside file replaces an earlier one of the same key (tested). | OK |
| No 5xx on malformed input | yes | Unknown key, bad key, folder or link under a question name, and an invalid surface are all handled (tested). | OK |
| Docs | yes | `docs/board.md` and both board guides are updated. | OK |
| Journal entry | n/a | A question's state lives only in its file (aggregate invariant). | OK |
| No personal data in logs | yes | Nothing is logged. | OK |
| Design size, large-list performance | yes | Dismiss moves the next card up when more than 5 exist (tested). | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Dismissed already in another tab, then click | Story "Refused": "This question was dismissed." | Covered by a test; no fix. |
| Dismiss in series scope | Context says a project or series | Covered by a test; no fix. |
| Dismissal while an agent ask is waiting | ST-161 returns `dismissed` | Covered by ST-161; no fix. |
| Dismiss error on a network failure | none | no fix – the error shows on the card and the card stays. |

No gaps found. No merge blockers.

## Verdict
accepted
