# Acceptance – ST-075: The queue run stops when the vast GPU is gone
Date: 2026-11-29 · Tests run: `npx vitest run tests/queue-vast.test.ts` and `tests/queue*` → 24 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-075` 2/2 covered · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A vanished rental puts the item back and stops the run | tests/queue-vast.test.ts | Given: real vast item in a queue, real `runBatch` with the vast provider; rental answers 530 after the prompt is taken. When: `runQueue`. Then: item is `pending`, `attempt: 1`, `attempts: []`; run rejects with `GpuNotReadyError`, whose message is the G11 text. The literal message is not asserted in the test, only the error class (minor). | pass |
| No ComfyUI restart for the vast GPU | tests/queue-vast.test.ts | A restart dep is passed with `tries: 2`; both a `GpuNotReadyError` and a generic 502 failure give 0 restarts. A real `COMFYUI_RESTART_COMMAND` is not set, but the restart dependency is the injection point of that command. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from the message catalog / one source | yes | `GPU_NOT_READY` constant reused via `GpuNotReadyError` | OK |
| Docs | yes | `docs/providers.md` "Rental gone" | OK |
| Journal entry | no new command | existing `EVT-QueueRunStopped` path (ConfigError branch in queue.ts) | OK |
| Logs without personal data | yes | error text logged is the hint only | OK |
| Typecheck / no regressions | yes | typecheck green, queue tests green | OK |
| UI / list performance | no (ui: false) | – | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Rental not ready before the item starts (no `VAST_COMFYUI_URL`) | Context: "not ready ... goes back to pending" – `readVastServer` throws `GpuNotReadyError` (ConfigError), same path | question: no queue test for it, only the vanished case |
| Cloudflare 530 matched by `/ 530: /` on the message text | no | question: fragile string match; other tunnel errors (502/503/504) are only retried as ordinary failures and spend attempts |
| Vast item whose provider comes from `--provider` override | queue uses `itemProvider` with `entry.provider`; CLI override of the run not passed | question |
| Concurrent items of the same run when the rental vanishes | no rule | question: remaining generating items end up pending via the thrown ConfigError? not tested |
| Malformed/null input | no new input surface | none found |

No merge blockers found.

Verdict: accepted with remarks
