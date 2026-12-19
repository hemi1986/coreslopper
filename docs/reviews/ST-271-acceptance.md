# Acceptance – ST-271: A set import brings the set world into the library
Base: staffellauf/2026-12-19 · Round: 1 · Reviewed commit: c876db733fcf · Date: 2026-12-19

_Rendered by `kataster staffellauf` from the run's state; the findings in it are the reviewer's JSON._

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| AT-1 | minor · fix now | library set validation | packages/cli/src/validate-file.ts:368 | `validateLibrarySet` checks that refs and plate images exist but ignores `world_files`. A set.yaml that names a set world file which is not on disk (hand edit, deleted file) still validates as a library set. | AGG-LibrarySet invariant: every file the entry names is a plain file of its folder and exists; story Context: the set world files are named in set.yaml as that invariant asks | Add `...(entry.world_files ?? [])` to the list of files checked for existence, with a test that removes one world file and expects the 'names files that are missing' refusal. |
| AT-2 | minor · fix now | import history | packages/cli/src/set-library.ts:88 | The history row gets `world: kept` whenever the imported set names a `world`, even if its venue file does not exist. In that case the import reports the venue as missing and held no set world, yet the row says one was passed over. | Story scenario 'A library set with a set world keeps its own'; schema comment on `history.world` ('the import held a set world and the entry kept its own') | Set `context.history.world = 'kept'` only when `incoming.world` was found. |
| AT-3 | minor | board set page | packages/cli/src/board/sets.js:389 | The board's history list shows only date, source and added files, so `world: kept` is visible in set.yaml alone. An import that only kept the set world appears there as a row with nothing after the source. The story is `ui: false`, so this is a remark. | Story scenario 'A library set with a set world keeps its own' (history row says so); exploratory check from the user's view | Leave as is for this story; if wanted, show a short 'set world kept' note in the history line, with its text in the board's language tables. |

Verdict: accepted with remarks

Pass on reading the code: all three scenarios have exactly titled tests that set up the Given, import through `importSets` and assert each Then with literal values, and I found no merge blocker. I could not run the tests (both `npx vitest` and `npm test` were denied by the permission mode), so confirm the story's tests and the gate are green before merge. The most important finding is that set.yaml validation does not check that the set world files it names exist.
