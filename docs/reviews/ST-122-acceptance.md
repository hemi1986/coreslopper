# Acceptance – ST-122: A Terminal shot and its terminal recording are checked by validation
Date: 2026-12-05 · Tests run: `npx vitest run tests/terminal-recording.test.ts` → 32 passed / 0 failed · Preview: none

Traceability: `check-scenarios.ts ST-122` → 4/4 scenarios covered. `npm test`, verify and typecheck were not re-run
(reported green by the caller).

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A Terminal shot with a valid recording and range passes | `tests/terminal-recording.test.ts` | Yes: 18 entries, shot-004 with entries [3, 7], `validateProject`; resolves, and the recording is kept as entered | pass |
| A range outside the recording is refused | same | Yes: [12, 20] against 18 entries; message asserted literally with shot, range, file and count | pass |
| A malformed recording is refused | same | Yes: entry 5 has kind `input`; message asserted with shot, file, entry 5 and both kinds | pass |
| An inset without media below and a range longer than its shot | same | Yes: motion inset on shot-005 and footage + Terminal on shot-006; refusal names shot-005; after the fix the only Terminal warning is shot-006, 4.2 s (computed by hand in the test) | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Input a client can write is refused, not a crash | yes | Tests cover missing file, folder, invalid YAML, empty file, `null` entry, unknown key, wrong types, NUL character and `..` in the path | yes |
| Recording path stays inside `terminal/` of the project | yes | `TERMINAL_RECORDING_PATH` allows one file name below `terminal/`; traversal case tested | yes |
| No personal data in logs | yes | Messages quote only refused scalar values of `at`, `kind`, `tone` and props, never an entry's `text` by the schema messages | yes |
| Package import direction | yes | `core/terminal.ts` imports only core and zod; file access is in the CLI | yes |
| Journal entry, message catalogs, design size, list speed | no | CLI validation; the repository has no event journal and no catalog for these messages | – |
| User documentation of the component and the recording | later | ST-124 | – |
| Dependency advisories | no | No dependency change | – |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| An edit of `terminal/<name>.yaml` alone is not checked by the edit hook (`validate-artifacts.mjs` does not track it); the next validate or render refuses it | No: the story asks for a check "before anything renders", which holds | question (for ST-124) |
| `at` values with and without an offset in one recording: local times are read in the machine's time zone, so the retiming can differ between machines (bounded by `maxPause`) | No rule of this story; ADR 0007 (determinism) matters once ST-123 renders it | question (for ST-123) |
| An inset above an AI-clip layer that has only `prompts.video` and no asset passes, with nothing drawn below | Existing layer gap (HS-82), not introduced here | question |
| Until ST-123, a valid Terminal storyboard passes validation but its render throws "not rendered yet" | Out of Scope: the render is ST-123 | no action; do not release between the two |

## Verdict
**accepted** – blockers 0, majors 0, minors 0, questions 3, merge blockers 0.
