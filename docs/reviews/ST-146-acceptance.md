# Acceptance – ST-146: Import a run file's shell calls as a terminal recording
Date: 2026-12-06 · Tests run: `npx vitest run tests/import-run.test.ts` → 6 passed, 0 failed · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| Shell calls become command and output entries | tests/import-run.test.ts | Yes. The read and thinking events sit between the two shell calls. The test calls `importRun`, the command's entry function, and asserts the literal entries, including output at 10:00:04 and the left-out events. It then runs `validateProject` on the file as a Terminal shot's recording. | pass |
| A long output and a cut command are shown as cut | tests/import-run.test.ts | Yes. A 60-line output with `maxLines: 10` gives lines 1–5, `…`, 56–60. The cut command is followed by a muted entry "# command cut, 3200 characters". | pass |
| Another version is refused | tests/import-run.test.ts | Yes. The message matches `version 3.*reads version 2` and names the file, and `terminal/` does not exist afterwards. | pass |
| An existing recording is kept, and a range picks the events | tests/import-run.test.ts | Yes. The refusal names the path and `--force`, and the file is unchanged. With `--force` and range 12–20, the commands are exactly echo 12 to 20. | pass |

Traceability: `check-scenarios.ts` reports 4/4 scenarios covered.

The tests call `importRun` and not the commander action. The option parsing in `index.ts` (digits only, a minimum of 1 for `--max-lines`, a minimum of 0 for `--from` and `--to`) therefore has no test. The logic is small and is read as correct (see the minor remark below).

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size / lists with realistic data | No (CLI, no UI) | – | n/a |
| Journal entry | No | `conventions.md` states there is no event journal. | n/a |
| Message catalogs | No | CLI error text in English like the sibling commands. | OK |
| No personal data in logs | Yes | The command prints only the path and counts. | OK |
| Docs | Yes | The `workspace/AGENTS.md` command table lists `import-run`. | OK |
| Input rules (name slug, not trimmed or case-folded, positive and non-negative integers) | Yes | `NAME = /^[A-Za-z0-9_-]+$/` is applied before any path is built. The integer regex rejects negatives and decimals. Refusal tests cover `../x` and `maxLines 0`. | OK |
| Refusals write nothing | Yes | Parse, range, version and existence are all checked before `writeTextAtomic`. | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| Malformed JSON, `null`, an array, a wrong event type or a missing field | Rule: "not JSON" is refused. The code answers every one with a `ValidationError` naming the file, not a crash. | no fix – already refused |
| `--name ../x`, a name with a space or a different case | The input rule says a slug, not trimmed or case-folded. `../x` is refused. | no fix – OK |
| Name uniqueness bypassed by case (`Notes` against `notes`) | The story says they are two files. | no fix – by design (on a case-insensitive file system they collide, but the existing-file check still catches it) |
| An invalid `at` timestamp | Not stated. `after()` falls back to the original string and recording validation then decides. | question: the recommended answer is that it stays as is, since validation refuses it |
| A truncated command that also has output | The story says the cut note follows the command. The code writes the note first, then the output at the finished time. | no fix – matches the story |
| `withheld: false` or `null` skips the event, because the check is `!== undefined` | The story says "any event with `withheld`". | no fix – a presence check is what the story says |
| Secrets in the output | Out of Scope: the file is redacted by whatever wrote it. | no fix |
| `--from` with no event in range, a reversed range | Refused, and tested. | no fix |
| Option parsing in `index.ts` is untested | – | no fix – small, covered by the core refusals |

No merge blockers.

## Verdict
accepted
