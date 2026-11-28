# Acceptance – ST-073: The watchdog shuts down an idle or overdue GPU rental
Date: 2026-11-28 · Tests run: `npx vitest run tests/gpu-watch.test.ts tests/gpu-down.test.ts` → 30 passed, 0 failed; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A rental idle for 30 minutes is shut down | tests/gpu-watch.test.ts | Given: real gpuUp against fake vast, clock advanced 31 min, no queue. When: gpuWatch (the watchdog's GPU check). Then: destroyed `['4242']`, reason "idle" in result and in the stored record. | pass |
| A rental with pending vast items is kept | tests/gpu-watch.test.ts | Given: project with video provider vast and a pending item, 31 min idle. Then: nothing destroyed, no shutdown recorded. | pass |
| A rental that has run 8 hours is shut down while it works | tests/gpu-watch.test.ts | Given: 8 h 1 min run, queue item `generating`. Then: destroyed, reason "max runtime", running_seconds 29460 (literal). | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios: 3/3 covered | OK |
| Journal entry / production event | yes | watchRound test asserts the `gpu-shut-down` workspace event with literal detail | OK |
| Message catalogs (de/en) | yes | board production.js has both texts for `gpu-shut-down` | OK |
| No personal data in logs | yes | logs only instance id, reasons, minutes | OK |
| Typecheck | yes | green | OK |
| Failure isolation | yes | gpu errors collected in `errors`; round continues; skipped without VAST_API_KEY (tested) | OK |
| Performance, design size | no | no list or UI layout change | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Unreadable queue or project config counts as busy (kept, but capped by max runtime) | Covered by an extra test; conservative, within the story's rules | none |
| Rental found only by label, even stopped | Context rule; tested | none |
| Invalid VAST_IDLE_MINUTES or VAST_MAX_HOURS in the watchdog | readVastConfig throws; the round records the error and does not crash | question: the GPU stays up while the config is broken, and the error shows only in the round log |
| Two workspaces sharing one vast account | Label is per workspace | none |
| Shutdown fails at vast.ai (destroy error) | Error is reported in the round and retried next round | none |
| Idle counted per manifest `createdAt` (generation start, not end) | Story says "ended"; the manifest holds only the creation time, so idle runs from the start of the last generation, which is slightly earlier than its end | question: accept this approximation? |

## Verdict
accepted with remarks

Blocker 0 · major 0 · minor 0 · questions 2 · merge blockers 0
