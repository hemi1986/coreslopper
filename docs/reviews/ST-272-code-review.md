# Code review – ST-272: Using a library set copies its set world
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: 9f5f148b98ab · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | domain rule | packages/cli/src/set-library.ts:371 | `merge` gives each newly added plate a `view` whenever the target set has any `world`. When the target set keeps its own world, which may have been changed since the copy as in scenario 2, those views were written for the entry's world. They can name camera targets that the target's world does not have, and `world plates` only finds that out at render time. | CMD-UseLibrarySet rule 4 (a target set with a world keeps its own); ST-271 report (a plate appended while the entry kept its own world carries a view made for another world) | Carry an entry plate's `view` only when the target's `world` is the one this use copied in (`adopts`), or is the entry's own venue path with unchanged files. Otherwise add the plate without a view, which leaves `world plates` or the set-world skill to set one. |
| CR-2 | minor | design | packages/cli/src/library-entry.ts:709 | The `inPlace` copy (staging, the overwrite refusal, the hash comparison) lives inside the generic `useIn` as a second path next to `copyByContent`. Plan mode is spread across two places: a `planOnly` option on `useIn` and a `dryRun` option on `copyByContent`. Only the set kind uses either path, so the shared library module carries set-only logic. | codebase-design (shallow module, Divergent Change) | Later on, move 'copy files with their layout, refusing foreign files' into one function next to `copyByContent` that also takes the dry-run flag, so that `useIn` only arranges the steps. |

Verdict: ready to merge

No blocker or major, so ST-272 can merge. `set use` copies the library set's world with its folder layout and names it in the set's `world`. A target set that already names a set world keeps it, and `--plan` lists the world's files and writes nothing. The one finding is a minor: on a later use, plates that are new to a target set with its own world take their plate views from the entry's world. I could not run the tests or the language check here because Bash permission was denied.
