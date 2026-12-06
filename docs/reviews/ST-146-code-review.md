# Code review – ST-146: Import a run file's shell calls as a terminal recording
Base: marathon/2026-12-06-5 · Commits: 2 · Date: 2026-12-06

Bug and security pass included: path handling, untrusted run-file JSON, name/slug, output overwrite. The edge cases
below were probed against `importRunRecording` with a throwaway test (not committed). `check-language.ts`: OK.
`tests/import-run.test.ts`: 6 passed.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | blocker | fixed in round 2 – was a server-error merge blocker | packages/core/src/terminal-import.ts:59-61 | A shell call with a large but finite `durationMs` (e.g. `1e16`, which passes `z.number().nonnegative()`) makes `new Date(time + ms).toISOString()` throw `RangeError: Invalid time value`. That is an unhandled crash, not the refusal that names the file. Probed: `durationMs: 1e16` gives `RangeError`. | Story "Refusals name the file and write nothing"; merge-blocker rule (crash on input a client can send) | Check the sum: when `new Date(time + ms)` is invalid, throw a `ValidationError` that names the file and the event's `seq`. Or bound `durationMs` in `ShellCallSchema`. Add a refusal test. |
| 2 | major | Bug: path handling | packages/cli/src/import-run.ts:30,43-46; packages/cli/src/index.ts:1467 | `import-run` never loads the project. `projectDirFromArg` returns any path, and `writeTextAtomic` creates the missing folders, so a mistyped project (or an omitted one, which defaults to `projects/demo`) quietly creates `<typo>/terminal/<name>.yaml` outside every project. The other import commands (`footage`, `pose-extract`) go through `loadProject`, which refuses an unknown project. | conventions.md "Commands and events" (`loadProject` first); story "writes `terminal/<name>.yaml` of the project" | Resolve the project with `loadProject(projectRoot)` (or check `project.yaml`) before writing, and write under its root. Add a refusal test for an unknown project. |
| 3 | question | Domain rule: input contract | packages/core/src/terminal-import.ts:31-36,85-86 | Every event must carry `seq`, `at`, `durationMs` and `type`, or the whole file is refused. Thinking, prompt, wait and commit events (ST-147) are only skipped, yet a missing `durationMs` on any of them blocks the import. The story does not say whether version 2 guarantees these four fields on every event. | Story "Which events become entries"; CMD-ImportTerminalRecording rules | Recommendation: require `seq` and `type` on every event (the range and the filter need them). Check `at` and `durationMs` only on the events that become entries (shell calls now, commits in ST-147), so a file is refused only for what the import actually reads. |
| 4 | minor | Bug: time form | packages/core/src/terminal-import.ts:59-61 | The output's `at` is always written in UTC (`Z`). A file with an offset (`10:00:00+02:00`) gets command `10:00:00+02:00` and output `08:00:04.000Z`. A local time without an offset (`10:00:00`) is read in the machine's time zone, so the YAML depends on where it was imported. Playback gaps stay correct, but the doc comment ("in the form of the file's own times") is not true, and the same file gives different recordings on different machines. | Doc comment at :58; determinism (ADR 0007, render inputs) | Keep the command's offset form: for a time without an offset, add the duration on the wall-clock fields. Or refuse an `at` without an offset, the way the conservative path would. |
| 5 | minor | Bug: output text | packages/core/src/terminal-import.ts:53 | `cutOutput` strips one trailing `\n` only to count lines. An output that is not cut keeps its trailing newline (`"a\n"`), so playback counts an extra empty line. A cut output loses the newline. `\r\n` outputs keep `\r` in every line. | Story "Cutting"; terminal.ts `terminalPlayback` line count | Normalise once: `\r\n` to `\n`, drop trailing newlines. Then cut and write the normalised text in both branches. |
| 6 | minor | Bug: lax input | packages/core/src/terminal-import.ts:42-45,94 | `commandChars` accepts negative and fractional numbers, so the entry can read `# command cut, -3 characters` (probed). `withheld: false` and `withheld: null` count as withheld. A shell call with an unknown `status` or without `command` is dropped silently instead of refused. | Story input rules; Primitive Obsession (unchecked number) | `commandChars: z.number().int().nonnegative()`. Treat a present, truthy `withheld` as withheld. Refuse a `kind: shell` call that fails `ShellCallSchema`, naming the file and its `seq`, rather than skipping it. |
| 7 | minor | Message | packages/core/src/terminal-import.ts:106-108 | With no range given and an empty event list, the refusal reads "has no shell call to import (no event lies in it)". The parenthesis speaks of a range that was never given. | Story "Refusals name the file" | Add the parenthesis only when a range was given. |
| 8 | minor | Duplicated Code | packages/cli/src/index.ts:1455 | The default limit `'20'` is repeated as a CLI option default, while core exports `DEFAULT_MAX_OUTPUT_LINES` for the same value. The core default is never reached from the CLI. | Duplicated Code smell | Use `String(DEFAULT_MAX_OUTPUT_LINES)` as the option default, or leave the option without a default so core applies its own. |
| 9 | minor | Overwrite check | packages/cli/src/import-run.ts:43-46 | The existence check and the rename are not atomic, so two parallel imports of the same name can both pass the check. | conventions.md (shared writes take `withFileLock`) | no fix – a single user runs one CLI command; a recording has one writer. |

Security pass, no finding: `--name` is checked against `^[A-Za-z0-9_-]+$` before anything is read, so `../` and
separators cannot escape `terminal/`. A default name with a dot is refused with a hint to pass `--name`. The
run-file text reaches the recording only through `yaml.stringify` and `parseTerminalRecording`; it is not passed to
a shell or to HTML. JSON `null`, non-objects, a missing `events` list and a wrong `at` are refused as
`ValidationError`s that name the file. A refusal writes nothing. An existing recording is kept unless `--force` is given.

Tests: the four scenario tests use the exact titles and check their "Then" through `importRun`. Scenario 1 also runs
`validateProject`. No implementation coupling was found.

Verdict: fix blockers first
Most important: #1 – a large `durationMs` in an untrusted run file crashes the import with a `RangeError` instead of refusing it with a message that names the file.

## Round 2
Base: marathon/2026-12-06-5 · Fix commit: 482db240 · Date: 2026-12-06

`tests/import-run.test.ts`: 13 passed. `check-language.ts`: OK. Edge cases probed again with a throwaway test (not
committed), run under `TZ=America/New_York`.

Round 1 findings:

| # | Status | Evidence |
|---|---|---|
| 1 | fixed | `after` returns `undefined` when the sum is no date, and the import refuses with a `ValidationError` that names the file and the call's `seq`. Probed: `durationMs: 1e16` and `+275760-09-13T00:00:00Z` + 1 ms are refused. A sum past year 9999 is refused by the recording's validation as a `ValidationError`, not a crash. Test: "refuses a duration that leaves the range of dates". |
| 2 | fixed | `importRun` calls `loadProject(projectRoot)` before it reads or writes, and writes under `paths.root`. An unknown project gives `ValidationError: Cannot read …/project.yaml`, and nothing is created. Test: "refuses a project that does not exist". |
| 3 | fixed as decided | `RunEventSchema` requires only `seq` and `type`. `at`, `durationMs`, `command` and `status` are checked on shell calls only. Test: "needs at and durationMs only on shell calls". |
| 4 | fixed | The sum is made on the wall-clock fields, and the call's own zone (`Z`, `±hh:mm`, or none) is kept. Probed: `23:59:59.999-05:00` + 4 s gives `2026-12-07T00:00:03.999-05:00`. A local time gives the same result in any time zone. |
| 5 | fixed | `normalised` turns `\r\n` into `\n` and drops trailing newlines before the cut, for both branches. An output of only newlines writes no output entry. |
| 6 | fixed | `commandChars` is a non-negative integer. A truthy `withheld` skips the call (`false`, `0`, `null` do not). A `kind: shell` call that fails the schema is refused with its `seq`. |
| 7 | fixed | The parenthesis appears only when a range was given. |
| 8 | fixed | The option default is `String(DEFAULT_MAX_OUTPUT_LINES)`. |

New findings in the fix:

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 10 | minor | Message | packages/core/src/terminal-import.ts:103 | The refusal of an unreadable shell call always says "is not a command with at, durationMs and status". It says the same when the cause is `output: null`, `output.text` that is no string, or a `commandChars` like `-3` or `1e300` (all probed). The user is pointed at fields that are fine. | Story "Refusals name the file"; round 1 #6 | Name the first failing field from the Zod issue path, e.g. `shell call 4: output.text must be a string`. |
| 11 | minor | Test quality / style | tests/import-run.test.ts (whole file) | The fix pass reformatted the whole test file to double quotes and 80-column wraps. The rest of `tests/` uses single quotes (188 files against 3), and the reformatting turns the diff of four lines into 400. The new test "refuses a project that does not exist" checks only `.rejects.toThrow()`, so a `TypeError` crash would pass it too. | Repository style; tdd "test checks the Then" | Restore the file's single-quote style. Check the refusal message, e.g. `.rejects.toThrow('project.yaml')` or `toBeInstanceOf(ValidationError)`. |

Bug and security pass over the changed code, no further finding: the `after` regex is anchored and linear (a lazy
group followed by an optional, anchored zone), so it cannot backtrack badly on a long `at`. Times it cannot split
(`+0200`, lowercase `z`, a date without a time, `foo`) stay as they are and are refused by the recording's validation as
a `ValidationError` that names the file. `null` events, a string `seq`, `output: null` and a non-integer
`commandChars` are refused, not crashes. `loadProject` runs after the name check and before any read of the run file,
so a refusal still writes nothing. The write path is built from `paths.root` and the checked name only.

Verdict: ready to merge
Most important: #10 – the refusal of an unreadable shell call names fields that may be fine; name the failing field instead.
