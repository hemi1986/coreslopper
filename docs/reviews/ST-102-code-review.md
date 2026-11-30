# Code review – ST-102: A script line's spoken text is text, in the project's language
Base: marathon/2026-11-30-3 · Commits: 13 · Date: 2026-11-30 · Round 4 (fix pass 7af9963)

## Round 4

I checked findings 16-18 against 7af9963, and did a short bug pass over it (partial writes, links, data loss). I probed
the edge cases in a scratch test outside the repository and deleted it afterwards. The story tests (43 in
`migrate-spoken-text`, `update`, `spoken-text-field`), `typecheck` and `check-language.ts` pass.

These hold:
- **#17 fixed.** A `script.yaml` that is not UTF-8 and holds no old name is now decoded as the loader reads it
  (`bytes.toString('utf8')`, replacement characters) and goes through the record check with `count` 0. The script is
  never written: `writeTextAtomic` runs only when `count` is not 0, and the `outcome` of this path is always 0. The new
  test checks the scenario's "Then" at the seam: refused once, renamed by hand keeping Latin-1, the second run carries
  both records, the bytes of the script are unchanged, the scene loads, `assertRecordedScene` accepts it, and a third run
  is a no-op. Its expected hash is built by hand from `LEGACY_PARSED`, so it is not tautological. **Probed** a linked
  Latin-1 `script.yaml` renamed by hand: `state.json` is carried, the link's target is unchanged byte for byte, and the
  scene loads.
- **#18 fixed.** `FILES` runs `project.yaml` first. A recorded music video with `subtitles: de` migrates in one real run
  (tested, including the no-op second run). The "does not load" reason now has the loader's details and
  workspace-relative paths (tested with `not.toContain(workspace)`). `update` passes a `resolve`d target and the command
  passes `repoRoot()`, so the prefix strip matches.
- **#16 resolved: the reasoning holds.** In `updateWorkspace` (`update.ts:236-276`) a path under `projects/` that exists
  locally either equals upstream (`continue`) or hits the `USER_OWNED_PREFIXES` check (`continue`) before any
  `updated`, `overwritten` or `conflict` branch, also with `--force`. A missing one is only ever `added`, and upstream
  ships the renamed names, so an added file has nothing to rename. So no file the migration reads is replaced by the
  real run, and the removed `skip` set was unreachable for the rename. The new test pins dry run = real run for a
  legacy demo script that upstream ships renamed: no change, the dry run says "would rename", the real run renames.
- **Partial writes with the new order.** A real run cut off after `project.yaml` finds the script and its records on the
  next run as before. A script refused after `project.yaml` was renamed loses nothing: the loader refused `text_de`
  anyway, and the next run carries the records.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 19 | major | bug | packages/cli/src/migrate-spoken-text.ts:188-189, 228, 287 | The #18 fix makes a dry run differ from the real run. A dry run does not write the planned `project.yaml`, so `loadProject` in `sceneRecords` still reads `subtitles: de` and fails. **Reproduced** with a recorded music video that has `subtitles: de`. `--dry-run` plans `project.yaml` and refuses `script.yaml` with "its project does not load: Invalid projects/neon-rain/project.yaml; subtitles: subtitles: de was renamed to spoken (ADR 0064); run `npm run cli -- migrate-spoken-text`" and the remedy "fix what that names". The real run right after it migrates both with no refusal. So `migrate-spoken-text --dry-run` exits 1, `update --dry-run` shows a warning, and the warning sends the user to the command they just ran. That contradicts the doc comment at :228 ("A dry run reports the same plan") and the dry run = real run claim `update.ts:298-299` now rests on. The reason also says "subtitles:" twice. Nothing is written, so this is not a merge blocker. | ADR 0064 (the command migrates in one run, and a dry run shows that plan); round-1 #4 (dry run = real run) | Make the load check in a dry run see the planned `project.yaml`, or leave a refusal that only the planned rename resolves out of the dry run. Add a dry-run case to the test "migrates a recorded music video with subtitles: de in one run". |
| 20 | minor | bug | packages/cli/src/migrate-spoken-text.ts:258-261 | The non-UTF-8 path still decides by the raw `LEGACY_HINT`, not by keys. A Latin-1 recorded scene renamed by hand that still has `text_de` in a comment or in its words is refused again as "it is not UTF-8 text", and its records are not checked (probed with `# was text_de`). This is not #17 again: the user can find the leftover `text_de` and remove it, and the next run then carries the records. But the refusal names neither the comment nor the way out. | ADR 0064 (the rename invalidates nothing); same loop as #12/#17 | Decide the non-UTF-8 case with `renameSpokenText` on the replacement-decoded text. Refuse only when it finds a key to rename (`count` > 0 or a reason). Otherwise run the record check as for #17. |

## Round 3, re-checked

| # | Severity | Area | File:line | Finding | Source | Suggested direction |
|---|---|---|---|---|---|---|
| 16 | resolved | test | packages/cli/src/update.ts:298-300; tests/update.test.ts:309 | Resolved: `update` never replaces an existing file under `projects/`, so the `skip` set was unreachable. It is removed, and dry run = real run is pinned (see above). | – | – |
| 17 | fixed | rule-bypass | packages/cli/src/migrate-spoken-text.ts:255-268 | Fixed and tested: a non-UTF-8 recorded scene renamed by hand is carried on the next run, and the script is never written. The leftover-comment case is #20. | – | – |
| 18 | fixed | bug | packages/cli/src/migrate-spoken-text.ts:189, 201-205, 218-222 | Fixed for the real run and tested. The dry run regressed, see #19. | – | – |

Open after round 4: blocker 0 (merge blockers 0), major 1 (#19), minor 4 (#7, #9, #10 from round 1; #20), question 0. Closed in round 4: #16 (resolved), #17, #18.

Verdict: ready to merge.
Most important: finding 19. A dry run of a recorded music video with `subtitles: de` refuses the script and exits 1, while the real run migrates it cleanly. Fix it in this story before the merge.

## Round 3

I checked findings 12-16 against c73f21e, and did a second, bug-focused pass over the files code: data loss, partial
writes, links. I probed the edge cases in a scratch test outside the repository. The story tests (42 in
`migrate-spoken-text`, `update`, `spoken-text-field`), `typecheck` and `check-language.ts` pass.

These hold:
- **The decided fix for #12 is in.** `sceneRecords` now runs for every UTF-8 `script.yaml` of a project with a
  `state.json`, also with nothing left to rename (`count` 0). Every refusal line ends with "then run
  `migrate-spoken-text` again". The new test "stays recorded when the migration refused its script and the user renamed
  it by hand" checks the scenario's "Then" at the seam: the scene loads, the track is current, no stage reset, the hook
  accepts it, a third run is a no-op. **Probed** a linked `script.yaml`: refused as "a link", target renamed by hand,
  second run carries `state.json` and the scene loads.
- **#13 fixed.** A linked project folder that holds an old name is named with a remedy; tested.
- **#14 fixed.** A carried record that is a link refuses the script, and nothing is written (tested with `state.json`).
- **#15 fixed.** The state record moves through `loadProject` → `carryPostCreditsScene` (state.ts) → `saveState`; the
  rule doc names the new writer. `timing.post-credits.json` is still patched raw, which is fine: it is a build artifact,
  not state.
- **Partial writes.** The records go first, then the script. A run cut off after the track, after the state, or
  before the script ends right on the next run: a moved record no longer equals the old hash and is skipped, and the
  script is renamed. A dry run calls `loadProject` but writes nothing.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 17 | blocker (fixed in round 4) | rule-bypass | packages/cli/src/migrate-spoken-text.ts:248-253; docs/onboarding.md:214 | The #12 dead end is still open for a recorded scene whose `script.yaml` is not UTF-8. Round 2 named this case in #12. The fatal decode fails, the file holds no old name after the hand rename, and the loop `continue`s before `sceneRecords`. So the record check does not run for this `script.yaml` with a `state.json`. The loader and hook read the file as `utf8` with replacement characters, so they accepted and recorded such a scene. **Reproduced**: a recorded music-video scene saved as Latin-1 (`text_de: Grüße`) is refused with "it is not UTF-8 text; rename … by hand, then run … again". The user renames the key and keeps the encoding, then runs again: `rewrites: []`, `refused: []`, the record keeps the old-key hash, and `loadProject(...).script` is undefined. Once the release has started, the scene is lost, the same way as in #12. | ADR 0064 (the rename invalidates nothing), ADR 0063 (scene recorded by hash, immutable once the release started) | Conservative: when the fatal decode fails and the file holds no old name, still run the record check on the text decoded the way the loader reads it (`bytes.toString('utf8')`). Write only the records and never the script. Add a test: a Latin-1 recorded scene, refused, renamed by hand, then run again, and the scene stays accepted. |
| 18 | minor | bug | packages/cli/src/migrate-spoken-text.ts:186-188, 212-215 | `script.yaml` is processed before `project.yaml`. In a recorded music video whose `project.yaml` still holds `subtitles: de`, `loadProject` fails, so the first run refuses the script. **Probed**: the first run renames `project.yaml`, refuses the script with "its project does not load: Invalid /abs/path/project.yaml; fix what that names, then run … again" and exits 1. The second run carries the scene. Nothing is lost, but one run is not enough, which contradicts "A second run changes nothing" (onboarding.md:214). The reason holds only the first line of the error, so it names neither the cause nor a workspace-relative path. | ADR 0064 (the command migrates in one run); same loop as round-1 #5 | Process `project.yaml` before `script.yaml` in `FILES`. Alternatively, also put the error's detail lines into the reason, with a workspace-relative path. |

## Round 2, re-checked

| # | Severity | Area | File:line | Finding | Source | Suggested direction |
|---|---|---|---|---|---|---|
| 12 | fixed | rule-bypass | packages/cli/src/migrate-spoken-text.ts:162-199, 266-276 | Fixed for a UTF-8 `script.yaml`: the record check runs on every run, and every refusal line names the next run. The non-UTF-8 rest is #17. | – | – |
| 13 | fixed | files | packages/cli/src/migrate-spoken-text.ts:201-210, 236-239 | Fixed and tested. | – | – |
| 14 | fixed | files | packages/cli/src/migrate-spoken-text.ts:178-184 | Fixed and tested. | – | – |
| 15 | fixed | design | packages/core/src/state.ts:461-472; packages/cli/src/migrate-spoken-text.ts:185-198 | Fixed: a transition in `state.ts`, through `loadProject`/`saveState`. | – | – |
| 16 | minor | test | tests/update.test.ts:309 | Still open. The new test ships the script as `added`, so the dry-run target has no `projects/demo/script.yaml` at all. `migrateSpokenText` would not list it even without `skip`, which means the test passes with the `replaced` set removed. | tdd skill (the test must fail when the behaviour breaks) | As in round 2: the workspace holds the legacy `text_de` script, and upstream ships the renamed one as `updated`. The dry run lists it once, as `updated`, and not as a migration line. |

Open after round 3: blocker 1 (merge blockers 1: #17), major 0, minor 6 (#7, #9, #10 from round 1; #16; #18), question 0.

Round-3 verdict (superseded by round 4): fix blockers first.
Most important: finding 17. A recorded post-credits scene in a non-UTF-8 `script.yaml` that the user renames by hand, as the refusal line tells them to, is never carried over, and once its release has started there is no way back.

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
| 12 | blocker (fixed in round 3) | rule-bypass | packages/cli/src/migrate-spoken-text.ts:223, 246; docs/onboarding.md:214 | Finding 1 is still open for a recorded scene the migration refuses. The refusal line tells the user to "rename text_de to text … by hand". After a hand rename the file holds no old key, so a second run has `count` 0 and never reaches `sceneRecords`. The record keeps the old-key hash, and the scene drops out. **Reproduced** with a released, recorded scene where one line has a stray `text` next to `text_de` (refused: "Map keys must be unique"). After the hand rename and a second run: `rewrites: []`, `loadProject(...).script` is undefined. The hook throws "the release has started … Restore script.yaml as it was", and the loader refuses the restored `text_de` file. That is the same dead end as round 1. A linked or non-UTF-8 `script.yaml` of a recorded scene leads to it the same way. | ADR 0064 (the rename invalidates nothing), ADR 0063 (scene recorded by hash; immutable once the release started) | Conservative: run the record check for every `script.yaml` with a `state.json`, not only for a renamed one. A record that equals the old-key hash of the file's current words moves, also when the file has nothing left to rename. End the refusal line with "then run `migrate-spoken-text` again". Add a test: a refused recorded scene, renamed by hand, then a second run leaves the scene accepted and the track current. The alternative is round 1's other option: compare the scene hash in a key-stable form in `acceptedScene` and in the hook. |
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

Round-2 verdict (superseded by round 3): fix blockers first.
Most important: finding 12. A recorded post-credits scene that the migration refuses and the user then renames by hand, as the refusal line tells them to, drops out, and once its release has started there is no way back.
