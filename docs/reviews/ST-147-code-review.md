# Code review – ST-147: Import a run file's commits as git show entries
Base: marathon/2026-12-06-5 · Commits: 4 · Date: 2026-12-06

This review includes a bug and security pass over the untrusted `commit` events. I probed edge cases against
`importRunRecording` with a throwaway script (not committed). The format's own contract is
`.claude/skills/metrics/schema/run-export.schema.json` (`$defs/commit`, `commitStats`, `commitFile`).
`tests/import-run.test.ts`: 20 passed. `check-language.ts`: OK.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Bug: lax input | packages/core/src/terminal-import.ts:48,44 | `stats` accepts any number, so the output can read `-3 files changed, 1e+300 insertions(+), 0.5 deletions(-)` (probed). The format says each count is a non-negative integer (`$defs/count`). This is the same class as ST-146 #6 (`commandChars`). | ST-146 review #6; run-export schema `commitStats` → `count`; Primitive Obsession | `stats: z.looseObject({ files, additions, deletions })` with `z.number().int().nonnegative()` for each count. Add a refusal test that names `commit <seq> stats.files`. |
| 2 | minor | Bug: lax input / CRLF | packages/core/src/terminal-import.ts:46,53-54,75 | The single-line fields are taken as they are. A `hash` with a line break gives a two-line command (`git show abc\nrm -rf /`, probed). A `path` with `\r\n` keeps the `\r` in the file list (`A x\r\ny`, probed). The format restricts `hash` to `^[0-9a-f]{7,40}$`. The text is only displayed, never executed, so this is no injection. It does break the layout of the terminal, which is the same CRLF class as ST-146 #5. | ST-146 review #5; run-export schema `commit.hash` pattern | Refuse a `hash` that does not match `/^[0-9a-f]+$/`. Out of Scope keeps the length as the file gives it, so do not check the length. Refuse a `path` or `previousPath` that contains `\r` or `\n`. Either step goes through the existing `describeIssue` refusal. |
| 3 | minor | Bug: blank subject | packages/core/src/terminal-import.ts:79,150 | A subject of only whitespace (`"   "`) counts as a subject. A commit without a hash then gives `git show` with an output of three spaces (probed). The story leaves out a commit with "neither hash nor subject", and a blank subject holds no subject. | Story Context "A commit without a hash … with neither hash nor subject is left out" | Take the subject as `normalised(subject).trim()` (or test `.trim() === ''`) before deciding whether there is a head. |
| 4 | minor | Message / doc | packages/core/src/terminal-import.ts:6-7,179 | A file whose only events are empty commits is refused with "has no shell call to import" (probed). Commits are now imported too, so the message is wrong. The module comment still says "made from the shell calls". | Story Context (commits are entries); CMD-ImportTerminalRecording | Say "has no shell call or commit to import". Update the module comment to "shell calls and commits". |
| 5 | minor | Test quality | tests/import-run.test.ts:345-356 | The Context bullet "a commit without diffs … shows the subject and the stats line the event holds" is not tested. Scenario 2's Given holds no `stats`, so the stats-without-files path (`s\n\n1 files changed, …`, probed) has no test. A regression that drops the stats line of a commit from a no-repo export would pass. | tdd ("the test checks the scenario's Then"); story Context | Add a small test (no scenario title) with `match: 'no-repo'`, a subject and `stats`. Expect the literal `'fix: typo\n\n1 files changed, 1 insertions(+), 0 deletions(-)'`. |
| 6 | minor | Duplicated Code | packages/core/src/terminal-import.ts:146-156,173-175 | The commit branch repeats the shell branch's cut-count-push sequence (`cutOutput`, `cut += 1`, `entries.push`). The loop of `importRunRecording` now holds two inline event translators. | Duplicated Code; codebase-design (locality) | One helper `pushOutput(at, text, tone?)` inside the function, or a `commitEntries(commit, maxLines)` beside `commitOutput` that returns the pair and whether it cut. Then the loop only dispatches. |
| 7 | question | Scope: truncated diffs | packages/core/src/terminal-import.ts:50-57 | `commitFile.truncated` (the diff holds only its first `--max-diff` lines) is ignored. A diff the exporter cut is shown as if it were complete. If the import then cuts it again, the `…` covers only the import's cut. The story does not mention the field. | run-export schema `commitFile.truncated`; story Context | Recommendation: leave it in this story (not asked for, and the output is still honest about the import's own cut). A marker like ST-146's `# command cut` is a separate decision. |

Security pass, no finding: the commit text reaches the recording only as data, through `yaml.stringify` and
`parseTerminalRecording`. It is never passed to a shell, a query or HTML, and the Terminal component renders it as
text. `null` or wrongly typed `at`, `hash`, `files`, `files[n]`, `files[n].diff` and `status` (also an unknown status
like `copied`) are refused as `ValidationError`s. Each refusal names the file, the commit's `seq` and the failing field,
and is not a crash. An `at` that is no date is refused by the recording's validation. A commit adds no duration, so
the huge-number class of ST-146 #1 (`after`) does not apply. A 100 000-character hash is kept as given (Out of Scope)
and causes no crash. Commit events carry no `withheld` in format version 2, so no withheld rule is missed. A refusal
still writes nothing.

Domain rules: each commit becomes its own pair at its `at`, in the file's order. The command is `git show <hash>` as
given, or `git show` without a hash. The output starts with the subject, a blank line, the stats line and the list
(`A`/`M`/`D`, `R <previousPath> -> <path>`), then the diffs. A binary file shows its list line and
`Binary file <path>`. An empty diff shows only the list line. The output is cut by `--max-lines`. A commit with
neither hash nor subject is left out. A commit is held by its own `seq` in the range. Everything matches the story
and CMD-ImportTerminalRecording.

Tests: all four scenarios have tests with the exact titles. Each runs through `importRun` and checks its "Then"
against literal expected values, with no implementation coupling. The test file keeps single quotes (ST-146 #11).

Verdict: ready to merge
Most important: #1 – `stats` counts accept negative, fractional and huge numbers, the same lax-input class as ST-146 #6; make them non-negative integers like the format says.
