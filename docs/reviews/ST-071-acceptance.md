# Acceptance – ST-071: Rent a GPU on vast.ai for MiniMax H3
Date: 2026-11-28 · Tests run: `npx vitest run tests/gpu-up.test.ts` → 12 passed, 0 failed; `npm run typecheck` green; `check-scenarios.ts ST-071` 4/4 · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A GPU under the price cap is rented and becomes ready | tests/gpu-up.test.ts | Yes. Fake vast.ai with a 1.20 offer, no instance. `gpuUp` is the function behind `gpu up`. Asserts label `coreslopper:demo-workspace`, price 1.2, a probe with the token, and a final probe without it. Token randomness checked. | pass |
| No offer under the price cap rents nothing | tests/gpu-up.test.ts | Yes. Cap 1.50, offers 1.89 and 2.40. Message asserted by substring (the code adds the G11 suffix). `created` is empty. | pass |
| An active rental is not rented twice | tests/gpu-up.test.ts | Yes. A running instance with the label is faked. Message and "no instance created" asserted. | pass |
| A rental not ready within 20 minutes is shut down | tests/gpu-up.test.ts | Yes. A fake clock, ComfyUI never ready. Asserts destroy of 4242, the failure message and the log line with "boot timeout". | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts exactly as in G11 | yes | Rejection texts match `ux-guidelines.md` G11 | OK |
| Config errors before vast.ai is asked | yes | Tests for a missing key and `VAST_DISK_GB` of abc, 0, -1 assert zero requests | OK |
| 429 waited out | yes | Test with 3 times 429 | OK |
| Journal entry per command | no | `conventions.md` line 62: there is no event journal | n/a |
| No personal data or secrets in logs | yes | The log lines carry GPU, price, instance ID and label. The token and API key are not logged. | OK |
| Tests without a key in CI | yes | Mocked API | OK |
| Design size, list speed | no | CLI only (`ui: false`) | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| An exited or stopped instance with the label left behind counts as active (the label query ignores its state) | Story: "a rental left behind by a crash counts as active" | Question: acceptable and conservative. |
| Create answers with a network error or 5xx and the instance may exist (it is not retried, correct). The next `gpu up` is then refused as already active. | Covered by the label rule | Question, no action. |
| Workspace folder name containing odd characters or very long (label) | No | Question |
| Two parallel `gpu up` calls race between the label check and the create | One per workspace (Context) | Question: no lock. Vast.ai-side only. |
| Malformed vast.ai answers (a non-object offer element) would throw a TypeError. This is not client input, and the error is shown as a CLI error. | No | Question |
| `VAST_GPU` set to only commas falls back to the default | No | Question |

No merge blockers found. Security: the token is random (32 bytes), is sent only over the portal and HTTPS, and is never logged. The portal call goes over plain HTTP to the instance IP, as designed in F12.

Verdict: accepted with remarks (the remarks are the questions above).

Findings: blocker 0, major 0, minor 0, question 6. Merge blockers: 0.
