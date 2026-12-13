# Acceptance – ST-160: ask puts a board question into the project
Date: 2026-12-13 · Tests run: `npx vitest run tests/board-question.test.ts` → 20 passed, 0 failed · Preview: none

Traceability: `check-scenarios.ts ST-160` → 4/4 scenarios covered.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| An agent asks which of three stills to keep | tests/board-question.test.ts | Given: project with the three stills on disk. When: `ask()` with the key, title, picker surface and wait 0. Then: file holds key, title, surface, `asked_by: terminal`, status `open`. Output is exactly one JSON line with status, address and the "not running" text, and the exit code is 0. | pass |
| A surface with two faults is refused and both are named | tests/board-question.test.ts | The Tabs component is the third component (index 2) and the Image url is `state.json`. Asserts one line per pointer, exit 1, nothing on stdout, and no question file. | pass |
| Asking an open question with another surface replaces it | tests/board-question.test.ts | The open question is asked 20 minutes ago with three candidates. Asserts two candidates (`a`, `c`), `asked_at` now (fixed clock) and one file. | pass |
| Asking an answered question returns its answer and asks nothing | tests/board-question.test.ts | Asserts status `answered`, action `use` and context `candidate: b`. Asserts the file is byte-identical, so surface and answer are unchanged. | pass |

Extra tests cover input limits, a series, asking again with the same input, a dismissed key, an unreadable file and a hosted session.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size, UI | no (`ui: false`) | CLI only | n/a |
| Lists fast with realistic data | no | one file per question | n/a |
| Journal entry | no | conventions: "There is no event journal" | n/a |
| Texts from the message catalogs | no | CLI error messages are literals from the story; no catalog applies | OK |
| No personal data in logs | yes | stderr holds only pointers and reasons; no content echoed | OK |
| Question lock | yes | `withFileLock(questionLockPath)` wraps read and write; atomic write | OK |
| Documentation | yes | `workspace/AGENTS.md` row for `ask`; CLI help text | OK |
| Security advisories | no | no new dependency | n/a |

Merge-blocker probes, all OK:
- Surface `null`, `5`, `{}`, `[]`, `[null]` and `"x"` are each refused with exit 1 and a reason line. No crash, and nothing is written.
- A key with uppercase letters, a leading hyphen or more than 64 characters is refused, so there is no path traversal through the key.
- Title and wait inputs are rejected as the story says.
- A corrupt question file is refused rather than replaced.

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Same key asked with the same input twice at once | Question lock invariant; covered by the lock | no fix – the lock serializes them |
| Answered key asked with a surface that is invalid | Not stated; ask returns the answer without validating the new surface, because the surface is checked first and so an invalid one is refused | no fix – refusal first is conservative and consistent |
| `--wait` default 540 before ST-161 exists | Story: waiting is ST-161 | no fix – ST-161 |
| Refusal of the whole document prints an empty pointer (`: reason`) | Story: `<JSON pointer>: <sentence>`; the root pointer is an empty string | no fix – valid JSON pointer for the root |
| Another-language UI texts | CLI only | no fix |

## Verdict
accepted

Findings: blocker 0, major 0, minor 0, question 0. Merge blockers: 0.
