# Acceptance – ST-102: A script line's spoken text is text, in the project's language
Date: 2026-11-30 · Tests run: `npx vitest run` → 1704 passed, 9 skipped, 0 failed (story tests: spoken-text-field, migrate-spoken-text, update, meme-render: all green); `npm run typecheck` green; `verify.ts` green · Preview: none

Type is tech-task: no Gherkin; each checklist item needs evidence.

## Checklist items
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| No `text_de` left outside ADRs, reviews, done stories | `git grep text_de` in packages/schema/workspace/demo/docs/CONTEXT.md: only the migration code, its command description, the refusal message and docs naming the migration | Yes, run by hand | OK |
| Hook and `validate` refuse `text_de` / `subtitles: de`, naming the command | tests/spoken-text-field.test.ts (two refusal tests, both entry points `validateChangedFile` and `validateProject`) | Yes, literal message asserted | OK |
| Migration converts, second run is a no-op | tests/migrate-spoken-text.test.ts (workspace, comments/order kept, idempotent, dry run, demo episode), tests/update.test.ts (`update` runs it) | Yes | OK |
| `voice-track --dry-run` after migration: no take to generate | migrate-spoken-text.test.ts, "keeps every take current" asserts `Takes: 6 current, ... 0 to generate.` and an unchanged takes.json (skipped only without ffmpeg; it ran here) | Yes | OK |
| English project accepts a dialogue line without `text_en`; English subtitles show `text` | spoken-text-field.test.ts (cues and SRT asserted with literals) | Yes | OK |
| German project still refuses a line without `text_en` | spoken-text-field.test.ts (also: no language keeps the old rule) | Yes | OK |
| `subtitles: spoken` burns `text` | tests/meme-render.test.ts "burns text into the subtitles with subtitles: spoken" | Yes | OK |
| `npm test`, typecheck, verify gate green | run above | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Messages / texts | yes | refusal messages name the command; skills and docs updated | OK |
| Journal entry per command | no (migration is a file rewrite, reports its rewrites) | | n/a |
| No personal data in logs | yes | migration logs file paths and counts only | OK |
| TTS rule on `text` in every language | yes | tested | OK |
| Schema regenerated | yes | schema/script.schema.json, project.schema.json in diff | OK |
| Merge-blocker probes (null/wrong type line, both `text` and `text_de`) | yes | preprocess tolerates non-objects (falls to zod error); migration refuses a line with both keys instead of guessing | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| A migration-refused script (both keys) leaves the project failing validation until hand-fixed | The message says to rename by hand | question (acceptable) |
| `release.language` set to a non-English, non-German language with `subtitles: en` and no `text_en` | ADR 0064: needs `text_en` | none, matches ADR |
| JSON Schema in `schema/` does not show the legacy-refusal check | Documented in code comment | question |

Merge blockers: 0.

Verdict: accepted

---

## Round 3 – 2026-11-30
Tests run: `npx vitest run tests/spoken-text-field.test.ts tests/migrate-spoken-text.test.ts tests/update.test.ts tests/meme-render.test.ts` → 50 passed, 0 failed; `npm run typecheck` green · Preview: none

New since round 2: the record check runs for every `script.yaml` with a `state.json`; a refusal names the next run; minors #13–#16 (`migrate-spoken-text.ts`, `core/src/state.ts`).

| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| Recorded scene stays recorded and its track current after the migration, no stage reset | migrate-spoken-text.test.ts, "stays recorded and its track current ..." (carried files asserted with literals) | Yes | OK |
| Script renamed by hand after a refusal is carried over on the next run | same file, "stays recorded when the migration refused its script and the user renamed it by hand" (count 0, carried files, literal line "already text; the post-credits scene stays recorded (...)") | Yes | OK |
| Refusal names the next run | docs/onboarding.md line 214 and the remedy text; asserted in the update and migrate tests | Yes | OK |
| Record is a link, project does not load | tests "refuses the script while a record ... is a link" and "... project does not load", nothing written | Yes | OK |
| Only the old hash moves; other scenes' records untouched | tests "moves the scene record only from the old hash" and "leaves the records of another scene alone" | Yes | OK |
| `git grep text_de` outside ADRs, reviews, stories | only the migration, its description, the refusal and docs naming the migration | Yes | OK |

Merge-blocker probes: null/wrong-type lines fall to a zod error; both keys refused; linked files and folders refused without writing outside `projects/`; non-UTF-8 refused. None found.

Edge cases (questions, acceptable): a project with `state.json` but no recorded scene is a no-op (covered by the "leaves ... alone" tests); the legacy-refusal check is not visible in the JSON Schema (unchanged from round 2).

Merge blockers: 0.

Verdict (round 3): accepted
