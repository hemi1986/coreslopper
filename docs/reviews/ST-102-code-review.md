# Code review – ST-102: A script line's spoken text is text, in the project's language
Base: marathon/2026-11-30-2 · Commits: 6 · Date: 2026-11-30 · Round 2 (fix pass 9859f89)

## Round 2

I checked every round-1 finding against 9859f89. I also did a bug and files pass over the fix: the carry-over, a cut-off
run, and the refusals. I probed edge cases in a scratch script outside the repository and deleted it afterwards.
The story tests (29), `typecheck` and `check-language.ts` pass.

These hold:
- **The carry-over moves only the accepted scene.** It moves a record only when the record equals the hash of the
  renamed script mapped back to `text_de`. That hash matches only when the parsed scene on disk is the scene the hook
  accepted. The test "leaves the records of another scene alone" covers an unaccepted edit. The mapping is right for
  every legacy kind: the base schema had `text_de` on exactly `dialogue`, `voiceover`, `announcement` and `chat`, which
  is `SUBTITLED_LINE_KINDS`. A scene with a chat line carries over too (probed). `canonicalJson` sorts keys, and the
  loader and the migration parse YAML the same way (plain `parseYaml`, BOM kept by both).
- **The independent expected value.** The test's `LEGACY_PARSED` is written by hand, so it is not tautological.
- **A cut-off run can be repeated.** It writes the records first, then the script. I probed a run cut off after both
  records and one cut off between `timing.post-credits.json` and `state.json`. In both cases a second run ends with the
  scene accepted and the track current. Between the two runs the loader refuses `text_de` anyway.
- **Other recorded hashes stay current.** Render input hashes take subtitle cues, not the subtitle setting.
  `withPostCredits` does not copy the track's `meta`. No other recorded hash covers the script's key names.
- **The refusals.** A `subtitles` that does not parse, or is nested, is left to the loader's own error, so it does not
  loop back to the command.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 12 | blocker | merge-blocker: rule-bypass | packages/cli/src/migrate-spoken-text.ts:223, 246; docs/onboarding.md:214 | Finding 1 is still open for a recorded scene the migration refuses. The refusal line tells the user to "rename text_de to text … by hand". After a hand rename the file holds no old key, so a second run has `count` 0 and never reaches `sceneRecords`. The record keeps the old-key hash, and the scene drops out. **Reproduced** with a released, recorded scene where one line has a stray `text` next to `text_de` (refused: "Map keys must be unique"). After the hand rename and a second run: `rewrites: []`, `loadProject(...).script` is undefined. The hook throws "the release has started … Restore script.yaml as it was", and the loader refuses the restored `text_de` file. That is the same dead end as round 1. A linked or non-UTF-8 `script.yaml` of a recorded scene leads to it the same way. | ADR 0064 (the rename invalidates nothing), ADR 0063 (scene recorded by hash; immutable once the release started) | Conservative: run the record check for every `script.yaml` with a `state.json`, not only for a renamed one. A record that equals the old-key hash of the file's current words moves, also when the file has nothing left to rename. End the refusal line with "then run `migrate-spoken-text` again". Add a test: a refused recorded scene, renamed by hand, then a second run leaves the scene accepted and the track current. The alternative is round 1's other option: compare the scene hash in a key-stable form in `acceptedScene` and in the hook. |
| 13 | minor | files | packages/cli/src/migrate-spoken-text.ts:194 | The run skips a linked project folder without a word, so the fix for finding 3 is only partly done. Nothing is written outside any more. But a linked folder that holds `text_de` is neither renamed nor named (probed: `rewrites: [], refused: []`). The loader then refuses the script and names `migrate-spoken-text`, which says "nothing to rename". `docs/onboarding.md:214` promises that "a file that is a link … is left as it is and named". | ADR 0064 (the loader names the command that migrates it); same loop as round-1 finding 5 | List a linked project folder whose `script.yaml` or `project.yaml` holds an old name (`LEGACY_HINT`) in `refused` with "a link". |
| 14 | minor | files | packages/cli/src/migrate-spoken-text.ts:151-161, 227 | The carried records skip the link check the script gets. The atomic rename replaces a linked `state.json` or `timing.post-credits.json` with a regular file that holds the new hash, and the link's target keeps the old one. Probed with `state.json -> state.real.json`: the link is gone afterwards. That contradicts the doc comment at :196 ("a linked file … is never written"). | rules/workspace.md (the one rewrite under `projects/` is the spoken-text rename) | Run `outsideReason` on each record before writing it. If one is a link, refuse the script with "a link", so that the script and its records stay together. |
| 15 | minor | design | packages/cli/src/migrate-spoken-text.ts:157-161 | The CLI writes the post-credits record into `state.json` itself, as a raw JSON patch. It skips `state.ts` and `saveState`, so the knowledge of how a scene is recorded now lives in two places. The raw write is a deliberate choice: no stage reset. | rules/pipeline.md (change a state rule in `state.ts`; route state writes through core's transitions and `saveState`); Feature Envy | A transition in `state.ts` that only moves the scene record from one hash to another, with no reset, used through `loadProject`/`saveState`. |
| 16 | minor | test | tests/migrate-spoken-text.test.ts:135-140; packages/cli/src/update.ts:299-301 | The fix for finding 4 is tested only at `migrateSpokenText`, with a `skip` set built by hand. No test covers the `replaced` set that `update` builds from its `changes`, for example a dry run where a shipped demo file is `updated`. | tdd skill (the scenario's "Then" at the seam) | Add an `update --dry-run` test where upstream already ships the renamed demo file: it is listed once, as `updated`. |

## Round 1, re-checked

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | fixed | rule-bypass | packages/cli/src/migrate-spoken-text.ts:143-164, 223-228 | Fixed for every file the migration renames. `state.json`'s `post-credits-scene:hash` and the track's `meta.scene` move to the renamed scene's hash only when they equal the old-key hash of the same words. The test shows that a released scene stays accepted: it validates, the hook writes nothing, no stage resets, and a second run is a no-op. The refused path is still open as finding 12. | ADR 0064, ADR 0063 | – |
| 2 | fixed | files | packages/cli/src/migrate-spoken-text.ts:199-207 | Fixed: the file is decoded with `TextDecoder('utf-8', { fatal: true })`. A non-UTF-8 file that holds an old name is refused, and nothing is written. | – | – |
| 3 | fixed | files | packages/cli/src/migrate-spoken-text.ts:166-171, 194, 218 | Fixed: nothing is written outside `projects/`. A linked file is refused, and a linked folder is not entered. The unnamed linked folder is finding 13, and the records are finding 14. | – | – |
| 4 | fixed | bug | packages/cli/src/update.ts:299-301 | Fixed: a dry run leaves out `added`, `updated` and `overwritten` paths. The test gap is finding 16. | – | – |
| 5 | fixed | bug | packages/cli/src/migrate-spoken-text.ts:96-108 | Fixed: the rename is checked by parse-back, and a `subtitles: de` the pattern cannot see is refused. Tested, including exit code 1. | – | – |
| 6 | fixed | files | packages/cli/src/migrate-spoken-text.ts:228 | Fixed: the file is written with `writeTextAtomic`. | – | – |
| 7 | minor | test | tests/migrate-spoken-text.test.ts | Not changed, on purpose; still open as in round 1 (the "takes stay current" test generates its takes with the new code). | tdd skill | As in round 1. |
| 8 | fixed | test | tests/update.test.ts:297-307; tests/migrate-spoken-text.test.ts:182-343 | Fixed: the update tests now cover a refused file (a warning, nothing written), the exit code, and findings 1-3. | – | – |
| 9 | minor | design | packages/cli/src/migrate-spoken-text.ts:238 | Not changed, on purpose; the output text is still chosen by `file.endsWith('project.yaml')`. | Primitive Obsession, Repeated Switches | As in round 1. |
| 10 | minor | design | packages/core/src/episode.ts; packages/cli/src/* | Not changed, on purpose; the project language is still a trailing optional parameter. | Data Clumps, Shotgun Surgery | As in round 1. |
| 11 | fixed | language | workspace/.claude/skills/new-meme/SKILL.md:9 | Fixed: it now says "speech in the project's language (ADR 0051, ADR 0064)". | – | – |

Open after round 2: blocker 1 (merge blockers 1), major 0, minor 7 (#7, #9, #10, #13, #14, #15, #16), question 0.

Verdict: fix blockers first.
Most important: finding 12. A recorded post-credits scene that the migration refuses and the user then renames by hand, as the refusal line tells them to, drops out, and once its release has started there is no way back.
