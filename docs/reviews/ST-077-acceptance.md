# Acceptance – ST-077: The vast GPU chip and panel in the board
Date: 2026-11-29 · Tests run: `npx vitest run tests/board-gpu.test.ts tests/gpu-status.test.ts` → 29 passed, 0 failed · Preview: none

## Checklist (task)
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| Chip shows the four G11 states, read from a mocked vast.ai | tests/gpu-status.test.ts (off/starting/ready/stopping, rental left behind), tests/board-gpu.test.ts "shows each of the four states" | Yes: texts asserted as literals against a mocked vast.ai fetch and the chip element | OK |
| Rent GPU streams rented → booting → ready; refusal shows its G11 text | gpu-status.test.ts "Rent GPU streams …" and "… a refusal", board-gpu.test.ts "streams …", "shows a refusal …" | Yes: route (real handler, NDJSON lines) and client rendering | OK |
| Shut down with two pending items asks "2 vast items are waiting. Shut down anyway?" before gpu down | board-gpu.test.ts "with two pending vast items asks before it calls gpu down", "asks nothing when no vast item is waiting"; gpu-status.test.ts "counts the vast items" | Yes | OK |
| Production page of a vast project shows the notice with Rent GPU while no rental is ready, not once one is | board-gpu.test.ts notice tests (3) | Yes | OK |
| `gpu status` prints state, price, running time, cost so far, idle time left | gpu-status.test.ts "gpu status prints …", "--json runs as a command" | Yes: also run as a command | OK |
| No polling (G9) | board-gpu.test.ts "loaded on the first load and on Refresh only, and nothing redraws on a timer" | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Write path guarded | yes | `/api/gpu/up|down` sit behind `trustedWrite`; test "a write from another page is refused" | OK |
| Texts from catalogs / shared frames | yes | gpu.js uses `addStrings`/`t` and the nav frame; en only (see minors) | OK with minors |
| Docs | yes | docs/board.md, workspace/AGENTS.md (`gpu status`) updated | OK |
| No personal data in logs | yes | logs only rental id, label, price | OK |
| Journal entry | n/a (read model; Rent/Down existing commands from ST-071/072) | – | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| vast.ai unreachable | Chip shows "vast GPU: unknown", not in G11's four texts; panel names the error, no action | question: add the text to G11 |
| Notice on a vast project while the rental is `starting` or `stopping` shows its own Rent GPU button, though the panel never offers Rent GPU while a rental is active | Story: notice "while no rental is ready"; panel: "not offered while a rental is active" | question: hide the button in the notice while starting/stopping (gpuUp's refusal handling not exercised in the notice) |
| Notice shown with a status error (unknown state) offers Rent GPU | not covered | question |
| German UI: gpu.js registers English strings only; the rest of the nav has `de` | ux-guidelines: UI language | minor |
| Malformed or wrong-method requests to `/api/gpu*` | falls through to the shell's existing handling; no input is read from the body | no blocker found |

## Findings
- Minor 1: gpu.js has no `de` strings (nav.js has them); chip texts are hard-coded English in gpu-status.ts (G11 words them exactly, so acceptable).
- Minor 2: `/api/gpu/down` has no local try/catch; relies on the shell's guarded handler for a throwing `gpuDown`.
- Questions: 3 (unknown chip text, notice during starting/stopping, notice on status error).
- Merge blockers: 0.

Verdict: accepted with remarks
