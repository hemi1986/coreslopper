# Acceptance – ST-147: Import a run file's commits as git show entries
Date: 2026-12-06 · Tests run: `npx vitest run tests/import-run.test.ts` → 20 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A commit shows subject, file list and diff | tests/import-run.test.ts | Yes. Event with hash, subject, two files and diffs go through `importRun`. The test asserts the exact command and output as literals: subject, blank line, stats line, `A`/`M` lines and both diffs in order. | pass |
| A commit without diff shows only subject and stats | tests/import-run.test.ts | Yes. `match: no-repo` with subject and hash gives `git show 9f8e7d6` and the output `fix: typo`. There is no file list. The stats branch is not tested here, but scenario 1 covers the stats line. | pass |
| A long diff is cut like any output | tests/import-run.test.ts | Mostly. The test uses 20 lines and asserts 21 lines, the `…` at index 10, the first line, the last line and `cut` = 1. It does not assert lines 1–9 or 11–19. The input has 301 lines instead of 300. | pass (minor) |
| A commit without a hash | tests/import-run.test.ts | Yes. The output is `git show` with `wip`. The test also checks that a commit with neither hash nor subject is left out. | pass |

Traceability: `check-scenarios.ts` reports 4/4 scenarios covered.
Extra tests cover rename, binary file, `--from` by seq and a refusal naming `commit 4 files`.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Journal entry / event | Yes (CLI command) | The command is unchanged. The commit entries feed the same `EVT-TerminalRecordingImported` data. | OK |
| Texts from message catalogs | n/a | Refusals use the same `ValidationError` pattern as ST-146. The CLI description is updated. | OK |
| Docs | Yes | `workspace/AGENTS.md` and the CLI description name the commits. | OK |
| No personal data in logs | Yes | Nothing is logged. | OK |
| Usability and list speed | n/a | No UI. | OK |
| Refusal writes nothing | Yes | A malformed commit throws before the write. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| Commit event with a wrong type (`files: "x"`, `hash: null`, an unknown `status` such as `copied`, a missing `at`) | The command's rules say a refusal writes nothing. | Handled: it returns a `ValidationError` and not a crash. Tested for `files`. No fix. |
| Whitespace-only subject with a hash | No rule. | The command gets no output entry. No fix. |
| A file with `binary` set and a non-empty diff | The story says a binary file shows its path and `Binary file`. | Handled: the diff is dropped. No fix. |
| A rename with no `previousPath` | No rule. | It shows `R path`. No fix, cosmetic. |
| A run file with commits but no shell call | ST-146 covers the "no shell call" refusal. | Not checked. Question: the story does not say whether a commit-only file is accepted. No fix, as it is a rare case. |

No merge blockers found.

## Verdict
accepted with remarks
- Minor: the "long diff" test asserts only the edges and the `…` line, not the full kept lines.
- Minor: the input has 301 lines instead of the 300 the scenario names.
