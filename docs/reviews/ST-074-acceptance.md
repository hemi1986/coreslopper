# Acceptance – ST-074: The vast provider generates MiniMax H3 clips on the rented GPU
Date: 2026-11-28 · Tests run: `npx vitest run` (whole suite) → 1317 passed, 2 skipped, 0 failed; `tests/vast-generation.test.ts` 11/11; `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A reference-to-video clip runs on the rented GPU at no project cost | tests/vast-generation.test.ts | Given: project with video vast, rental env set. When: `runBatch`. Then: every request goes to the tunnel with `Bearer <token>`, local ComfyUI never called, `cost: 0`, `spentUsd` stays 1.25, manifest line `vast`/0 | pass |
| A Flex prompt is rejected on vast | tests/vast-generation.test.ts | Message "vast takes a plain-text prompt" asserted, no call to vast or local, no manifest line | pass |
| Without a ready rental nothing is queued | tests/vast-generation.test.ts | Exact message asserted; keyframe and clip in one batch, neither server called, no manifest | pass |
| Stills of a vast project stay on the local ComfyUI | tests/vast-generation.test.ts | Keyframe runs as comfyui on 127.0.0.1:8188, no token sent locally, vast not asked | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry per command | yes | manifest line asserted (scenario 1); a refusal writes none, as intended | OK |
| Texts from message catalog | yes | messages are literals from the story | OK |
| No personal data / secrets in logs | yes | token is in the gitignored `.env` (0600), not in `rentals.json`; token is sent only to the rental origin (origin check in `VastProvider`) | OK |
| Cost not billed to project | yes | asserted | OK |
| Cache key includes workflow hash | yes | inherited from the ComfyUI adapter | OK |
| Lists / design size / security advisories | no | no UI, no new dependency | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `VAST_COMFYUI_URL` that is not a trycloudflare HTTPS URL | yes, rejected as ConfigError (`isQuickTunnelUrl`) before any call; no token leak | none |
| A rental shut down in another process while a batch runs | no rule | question |
| `fl2va` prompt on vast | rejected with the same message (code) | none |
| Concurrent batches outside a queue and the watchdog | handled by running markers | none |

Merge blockers: 0.

Verdict: accepted
