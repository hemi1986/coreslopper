# Acceptance – ST-072: Shut down the rented GPU and record its cost
Date: 2026-11-28 · Tests run: `npx vitest run tests/gpu-down.test.ts tests/gpu-up.test.ts` → 46 passed, 0 failed; typecheck clean · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Shutting down destroys the rental and records its cost | tests/gpu-down.test.ts | Given: gpuUp against the fake, clock advanced to 90 min at 1.20. When: `gpuDown`. Then: destroyed `['4242']`, reason "user", record cost 1.8 and 5400 s (literals). Entry is the function behind the CLI action, not the commander command. | OK |
| A rental left behind by a crash is shut down | tests/gpu-down.test.ts | Given: instance labelled `coreslopper:demo-workspace` on the fake, no local record. Then: destroyed `['77']`, reason "user", a record is created. | OK |
| Without an active rental nothing is shut down | tests/gpu-down.test.ts | Given: only a rental of another workspace exists. Then: the output is exactly "no vast GPU is active", there is no DELETE request and no record. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Destroy, never stop (invariant) | yes | `destroyInstance` only; asserted by the DELETE requests | OK |
| Journal entry per command | no | conventions.md: there is no event journal | n/a |
| Texts from message catalogs | yes | `GPU_NONE_ACTIVE` lives in core, the other texts in the gpu module as for `gpu up` | OK |
| No personal data or token in logs/records | yes | test asserts the record does not contain the access token | OK |
| Extra failure paths (failed destroy, unknown cost, a second run) | yes | 5 additional tests, all passing | OK |
| Lists/UI/design size | no | CLI only | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Several instances with the same label | The invariant allows at most one, and the code shuts all of them down | question (none needed) |
| Local record unwritable after destroy | The text says the cost could not be recorded and the exit is non-zero; the destroy has happened | OK, no action |
| Missing VAST_API_KEY on `gpu down` | Configuration error from `readVastConfig` before vast.ai is asked, not a 5xx | OK |
| `--json` output of the CLI command | Not tested through commander | question: a minor remark |
| Cost with the running time clamped at 0 on a clock skew | Not in the story | question |

No security, privacy, authorization, injection, server-error or rule-bypass gap found. The label is derived from the folder name and only compared by the vast.ai query.

Verdict: accepted with remarks (minor: `--json` and the commander wiring are untested).
