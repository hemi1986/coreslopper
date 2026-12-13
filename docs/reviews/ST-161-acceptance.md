# Acceptance – ST-161: ask waits for the answer and hands it to the agent
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-question.test.ts` → 34 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The answer arrives while ask waits | `tests/board-question.test.ts` | Yes. Virtual clock writes the answer at 10 s, `--wait 60`. Asserts the whole JSON line (action `use`, context `b`), print time between 10 and 12 s, polls of at most 1 s, and `delivered_at` and `delivered_to` in the file. | pass |
| A question without an answer stays open for the next call | `tests/board-question.test.ts` | Yes. `--wait 5` prints `open` with `waited_seconds` 5 and the address, at 5 s. The file is byte-identical, still open and not delivered. | pass |
| After 30 minutes the question is left open | `tests/board-question.test.ts` | Yes. Asked 31 minutes ago, `--wait 540`. Prints `left-open` at 0 s with no sleeps. The file is byte-identical and `asked_at` is unchanged. | pass |
| A dismissed question tells the agent not to ask again | `tests/board-question.test.ts` | Yes. Prints `dismissed` at 0 s without sleeping, and the file holds `delivered_at` and `delivered_to` `ask`. | pass |

Extra tests cover delivery once, left-open at 25 minutes (printed at 300 s), a question removed while ask waits (exit 1), and refusal of inconsistent delivery fields.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | `check-scenarios.ts`: 4/4 covered | OK |
| Journal entry for the command | n/a | The event is the delivery record in the question file; `EVT-BoardAnswerDelivered` is recorded as `delivered_at` and `delivered_to` | OK |
| Delivery written under the question lock, read again inside the lock | yes | `deliver()` re-reads under `withFileLock`, so it cannot overwrite a concurrent change | OK |
| Docs | yes | `workspace/AGENTS.md` and the CLI help describe the four results and `timeout: 600000` | OK |
| No personal data in logs | yes | Output holds only the key, the address and the answer | OK |
| UI / list performance | n/a | CLI only, `ui: false` | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `--wait` malformed, 0 or above 540 | Handled by `checkAskInput` (ST-160 validation, `BOARD_QUESTION_WAIT_MAX`); I found no 5xx or crash path | no fix – already rejected by the existing invalid path |
| The question file is removed or corrupt while ask waits | Exits 1 with a clear message, and a test covers it | no fix – sensible |
| A re-ask with another surface restarts the 30 minutes | Documented in `workspace/AGENTS.md` | no fix – consistent with replace semantics |
| Two asks wait on the same key at once | The first to deliver records it and the second prints the same result without a new record | no fix – covered by the delivery-once test |

No merge blockers.

## Verdict
accepted
