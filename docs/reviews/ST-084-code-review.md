# Code review – ST-084: Add a shot note with numbered marks and changes in the shot modal
Base: marathon/2026-11-29 · Commits: 3 · Date: 2026-11-29

Passes: architecture and domain rules (CMD-AddReviewNote, AGG-ProjectReview invariants), language
(`check-language.ts`: OK), a security pass over the new write route (body parsing, mark geometry, prompt text,
slug/shot/note-id handling, `trustedWrite`, `review/.notes.lock`, text vs. HTML rendering), and a bug pass over the
shared code (the `ReviewNotesSchema` union and every reader of review notes, `reviewCounts`, the review view). The
story's tests pass (`tests/board-shot-notes.test.ts`, `tests/board-review*.test.ts`: 15/15).

I sent the route the probe requests below against a copy of `projects/demo`:
- `change.model_choice.clip.provider` set to `constructor`, `__proto__`, `toString` or `hasOwnProperty` gets a **500**
  with `(catalog.purposes[purpose][pick.provider] ?? []).map is not a function`.
- A 60 000-character `prompts.video` gets a 200, and the prompt is stored.
- A `contact-sheet.json` that holds render notes (`video`, `fps`) gets a 400 that names the absolute path of the file.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | blocker (fixed in round 2) | server-error, fixed | packages/cli/src/board-shot-notes.ts:105-111 (via packages/core/src/models.ts:240) | A client can send a provider name that is an `Object.prototype` key (`constructor`, `__proto__`, `toString`, `hasOwnProperty`, …) in `change.model_choice.<purpose>.provider`. The catalog's `byProvider` is a plain `{}`, so `catalog.purposes[purpose][provider]` returns a function or `Object.prototype`, not `undefined`. The `?? []` does not catch it, and `.map` throws a TypeError, so the route answers 500 instead of 400. I reproduced it with all four keys. The typeof check on line 107 lets any string through. | Merge blockers: "a 5xx answer or a crash on input a client can send"; CMD-AddReviewNote rule "a model outside config/models.yaml is rejected" | Reject the pick unless the provider is an own key: `Object.hasOwn(catalog.purposes[purpose], provider)`. Do the check in `modelPickProblem`, so every caller gets the fix, and answer with the existing `ValidationError` message. Add the 400 case to the route test. |
| 2 | minor | Domain rules / input | packages/cli/src/board-shot-notes.ts:97-98 | Changed prompts are stored as sent: not trimmed and with no length limit (a 60 000-character prompt was accepted; only the 64 KB body limit stops it). The client compares the raw field against the storyboard (`contact-sheet.js` `change()`), so a stray trailing space or newline turns into a "change" the agent will apply. The story's 1–4000 rule names only the text and the mark comments, so this is a judgement call. | Story Context "Input"; Primitive Obsession (a prompt as a bare string) | Trim the prompts and cap them like the note text, or document why prompts are exempt. Compare a trimmed copy on the client. |
| 3 | minor (fixed in round 2) | Test quality | tests/board-shot-notes.test.ts:249-260 | Scenario "An empty note is rejected" ends with "And the drawn marks are still in the modal", but its test draws no marks and only checks that the text field kept `'   '`. The scenario contradicts itself as written (a note with a mark is not empty). The nearest real case, marks with empty comments, is covered by the separate test "refuses marks without a comment…", not by the ST-084 test. | tdd: "the test does not actually check the scenario's Then" | Either draw a mark with a blank comment in this test and assert the mark is kept (the refusal message then differs), or reword the scenario's last line. The story is the developer's call. |
| 4 | minor (fixed in round 2) | Design | packages/cli/src/board-contact-sheet.ts:180 | `contactSheet` loads `board-shot-notes.js` with a dynamic `import()` because `board-shot-notes.ts` imports `sheetSource` from `board-contact-sheet.ts`. That is a hidden import cycle. Also, the shot-notes module reads the storyboard through the contact sheet just to check that a shot exists and to get the catalog. | codebase-design: leaking module; Feature Envy | Give the shot-notes side the resolved shots and models as input (or move `sheetSource` into a small module both import), so the cycle goes away. |
| 5 | minor | Duplicated Code | packages/cli/src/board-shot-notes.ts:29,56-62; packages/cli/src/board-review.ts:46,~180; packages/core/src/schema.ts:1724,1741 | The 4000-character limit and the trim-and-check text helper are written out again in both board modules and as literals in three schemas (`ReviewNoteSchema`, `ShotMarkSchema`, `ShotNoteSchema`). The client's `MAX_MARKS` copies `MAX_SHOT_MARKS`. The client copy is unavoidable (plain JS); the server copies are not. | Duplicated Code; Shotgun Surgery | Export one `MAX_NOTE_TEXT` (and the text check) from core next to `MAX_SHOT_MARKS`. |
| 6 | minor | Contract (ADR 0004) | schema/review-notes.schema.json; packages/core/src/schema.ts:1750-1762 | The regenerated JSON Schema loses the shot notes' refines: no `video` key on the file, "text, a mark or a change" on each note, and marks numbered 1..n. Other languages and tools that read `schema/` would accept files that the Zod schema rejects. Nothing reads this schema file today (grep). | ADR 0004 (JSON Schema is the cross-language contract) | Note the gap in the schema's `description`, or express what JSON Schema can express (`not: { required: ['video'] }`, `anyOf` over text/marks/change). |
| 7 | minor | Bug pass – reviewCounts | packages/cli/src/board-review.ts:94-98 | `reviewCounts` now reads `contact-sheet.json` through the union and counts shot drafts. The project page then shows "N note(s) not sent to the agent yet", but the review view lists only renders and cannot send shot notes until ST-085. The count is correct, but for now nothing on the board lets the user act on it. | Scope (sending is ST-085); CONTEXT term Review Note | Accept it as the intended count. Otherwise leave shot drafts out until ST-085 adds the send. |
| 8 | minor (fixed in round 2) | Security (local) | packages/cli/src/board-shot-detail.ts:161-163; board-shot-notes.ts:36 | A broken or old-format `contact-sheet.json` (for example render notes of a former `contact-sheet.mp4`) gets the `readJsonFile` error back to the page, and that error contains the absolute filesystem path. The board is loopback-only and other routes do the same today, so this is not a privacy blocker. | Security criterion: no internal details in responses | Map the error to a path relative to the project (`review/notes/contact-sheet.json`) at the shot-notes call sites. |

Checked and fine:
- The write goes through `trustedWrite` (loopback Host, same Origin, JSON content type), and a non-object or malformed
  body gets a 400.
- Slugs are resolved through `workspaceDir`. The shot id only filters and is compared against the resolved
  storyboard, never used in a path. Note ids are compared with `===` and scoped to the shot.
- Changes take the shared `review/.notes.lock`. Validation runs before the lock, and the read and write happen inside it.
- A sent note is refused for update and delete.
- Mark numbers are recomputed by the server; the geometry is finite and in [0,1], with r > 0.
- Every comment, prompt, diff and error is rendered with `text` (textContent). The only `innerHTML` uses clear an element.
- `reviewable()` keeps `contact-sheet.*` renders out of the review list, `editNote` and `submitRound`.
- `loadNotes` now parses with `RenderNotesSchema`, so a shot-notes file never reaches the render path. The union
  accepts an empty `{}` as shot notes, which is harmless for counting.
- The clock is injected from the board's `now()`.

Round 1 verdict: fix blockers first (#1).

## Round 2
Base: marathon/2026-11-29 · Commits: 7 (4 after e3ace22: 614103a, 0f48d83, b34164c, 6ddd5f3) · Date: 2026-11-29

Fixes checked:
- **#1 fixed.** `offeredModels` (packages/core/src/models.ts:190-193) looks a provider up only with
  `Object.hasOwn`, and both `modelChoiceProblems` and `modelPickProblem` use it, so every caller gets the fix. The
  one remaining direct lookup, `resolveRolePick` (models.ts:266), runs only after `modelPickProblem` has passed, so
  it cannot see a prototype key. The route test sends `constructor`, `__proto__`, `toString` and `hasOwnProperty`
  and expects a 400 with `<provider> offers no clip model` (tests/board-shot-notes.test.ts:321-325). The tag is removed.
- **#3 fixed.** The ST-084 test "An empty note is rejected" now checks the Then: with no marks drawn, none appear or
  go away. Then it draws two marks without a comment, gets "Mark 1 needs a comment." and no file, and checks that
  marks 1 and 2 are still in the modal (tests/board-shot-notes.test.ts:261-271). It tests through the modal and the
  route. The file check is a read-only existence check, not a query that verifies the command.
- **#4 fixed.** `packages/cli/src/board-shot-notes-file.ts` holds the read side (`shotNotesPath`, `loadShotNotes`,
  `shotDraftCounts`, `notesOfShot`). `board-contact-sheet.ts` imports it statically, and the dynamic `import()` is
  gone. The new module imports only `board-review.ts` and `contact-sheet-stills.ts`, and neither of them reaches back
  to `board-contact-sheet.ts` or `board-shot-notes*.ts`, so there is no cycle. `board-shot-notes.ts` still reads the
  storyboard through `sheetSource`. That is a one-way edge now, and I accept it.
- **#8 fixed.** `loadShotNotes` maps a read or parse error through `cardError`, which strips the project's absolute
  path. The shot modal (`notesError`) and the write route (400) both show `review/notes/contact-sheet.json` without the
  absolute directory, and a new test checks both (tests/board-shot-notes.test.ts:355-366).
- #2, #5, #6 and #7 were skipped on purpose. They stay open as minor findings, and each is a judgement call.

Regression pass: there are no new findings. `tests/board-shot-notes.test.ts`, `tests/board-review*` and `tests/models*` pass
(25/25). `npm run typecheck` is clean. `check-language.ts` says "Glossary language OK". `loadShotNotes` now
turns every read error into a `ValidationError` (a 400). For a file the board cannot read, that is the conservative
answer, and it is not a regression.

No merge blocker is open.

Verdict: ready to merge
Most important: #1 is fixed. A provider named like an `Object.prototype` key now gets a 400 from the own-key check in `offeredModels`. The skipped minor #2 (prompts not trimmed and not capped) is the one most worth a later look.
