# Code review – ST-271: A set import brings the set world into the library
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: c876db733fcf · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| CR-1 | minor | domain rule | packages/cli/src/validate-file.ts:368 | validateLibrarySet checks only that refs and plate files exist. The new `world` and `world_files` are not checked against the entry's folder, so a hand-edited set.yaml can name set world files that do not exist and still pass the hook. No check notices files under world/ that world_files leaves out either, because entryFileHashes now skips world/. | AGG-LibrarySet invariants: 'every file it names is a plain file of that folder and exists' and 'Every file in the entry's folder is named by set.yaml' | Add entry.world_files to the files validateLibrarySet checks for existence. A later story can compare the files under world/ with world_files. |
| CR-2 | minor | security hardening | packages/cli/src/set-library.ts:56 | readSetWorld refuses a link at world/ or below it, but checks only the last part of the path. If the production's `sets/` or `sets/<set>/` is itself a link, the walk follows it out of the production. The existing `present` check for plates and refs also follows links, so this matches what the code already does, and the source is the user's own production. | Review criterion 4 (untrusted input); the story's own comment 'A link is refused' | Compare realpath(folder) with realpath(sourceDir) before the walk, if a later story tightens link handling across the set import. |

Verdict: ready to merge

Pass. All three scenarios have real tests at the import seam, and the import refuses links, unsafe names and an unnamed world/, leaving nothing behind when that happens. The most important point is a minor gap: the library-set check in validate-file still verifies only refs and plate files, so a set.yaml that names world files that do not exist passes the hook.
