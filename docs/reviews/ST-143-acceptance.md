# Acceptance – ST-143: QA and the release skill handle Short variants
Date: 2026-12-06 · Tests run: `npx vitest run tests/qa` → 4 files, 30 passed, 0 failed (ST-143 file: 9 passed); `npm run typecheck` green · Preview: none

ST-143 is a `task`: it has no Gherkin scenarios, so `check-scenarios.ts` reports 0/0. The acceptance checklist stands in for the scenarios.

## Scenarios (checklist items)
| Item | Test / evidence (file) | Really checked? | Result |
|---|---|---|---|
| `release.md` describes the variant as the fourth Short with the rules above | `workspace/.claude/skills/video-qa/release.md` (new "A Short variant (optional)" block, `variant_of` line in the `upload.yaml` template, QA bullet) | Name `<Letter>4-<word>-b`, same hook line, another start (a line earlier or a word later), own opening check, listed last with `variant_of`, `SWIPE` drops it without a note, a release without one is complete. Everything in the story is there. | OK |
| `Short hooks` PASS for three Shorts and a variant a line earlier; FAIL with the three texts | `tests/qa-short-variants.test.ts`: "a variant that starts a line before…", "…a word into its original line passes", "…another hook line fails", "…misses its hook line fails", "…starts where its original starts fails, also one frame off" | Real entry point `checkReleaseAssets`. The three FAIL texts and the PASS text are asserted as literals. The one-frame boundary is covered. The ST-130 rule "hook line = start line" is skipped for a variant only. | OK |
| Two Shorts on one hook line fail only when neither is a variant of the other | "two Shorts on one hook line still fail when neither is a variant of the other" | The old FAIL text is asserted. The allowed variant pair is covered by the PASS test. | OK |
| Two Shorts and one variant: `Shorts` is WARN "2 of 3" | "two Shorts and one variant are 2 of 3" | `{WARN, '2 of 3 in renders/shorts/; run short'}` is asserted as a literal. | OK |
| The calendar puts a variant's `short` events on a later day | "a variant listed after its original gets a later slot day, whatever the names sort like" | It goes through `calendarInput` and `buildCalendar`. The file names sort the variant first, so the test shows the reordering and not just the sort order. | OK |
| The learnings section of a variant names the Short it varies | "the learnings name the Short a variant varies" | The unit test calls `renderShortLearnings`. In production `short-learnings.ts:100` fills `variantOf` from `upload.yaml`, which I checked. | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Texts from the message catalogs | Partly | The QA texts are the literals fixed by the story. QA evidence in this module is already inline text. | OK |
| Journal entry per command | No | No command was added. | n/a |
| No personal data in logs | Yes | Only Short names and line ids appear in the evidence. | OK |
| Skill text follows `writing-for-agents` | Yes | The additions are short imperative bullets with literal names and values. The `workspace/` skill ships; `runtime-files` classification needs no change because no path was added. | OK |
| Typecheck and neighbouring QA tests | Yes | `qa-short-rows`, `qa-release-shape` and `qa-manifest` are still green. | OK |
| Performance and design size | No | There are no lists and no UI. `loadProject` is called once per variant. | n/a |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| **The worker's decision (hook line "in the window" means overlaps).** The story says "when that line's start does not lie inside the variant's window". Taken literally, a variant that starts a word later (`word:l2:3`) starts after the line's start, so it would always FAIL. The same story and Task list say a variant starts "a line earlier, or a word later", so the literal reading contradicts the story's own happy case. The worker's overlap rule (`cut.start < line.end && cut.end > line.start`) fits both starts and still rejects a window that misses the line. A test covers each case (`start 3.2` passes, `start 5.5` fails). **Judgement: the decision is right.** The story's wording is imprecise, not the code. | ST-143 Task, `QA, Short hooks`, against `a word later` | no fix – the story is `done`-bound and final. The wording is recorded here. The new `release.md` says "a window that still holds the hook line", which matches the overlap reading. |
| A variant whose window only touches the line's last moments (for example starts at 4.5 s on a line that ends at 4.6 s) passes the overlap check. | None. The story sets no minimum overlap. | no fix – a cut that late would be a poor variant, but the opening check (`STAY`/`SWIPE`) is the guard for that. |
| A variant whose hook line id is not in the project's timing, or whose project or timing cannot be read, skips the window check silently (`lineSpan` returns undefined). | None. The story does not say. | question – recommended answer: leave it, because the upload schema and the other rows already fail an unknown line elsewhere. Failing here would double up. |
| A variant whose `.short.json` is missing skips the window and start checks. | The `Short openings` row already FAILs a Short without a record. | no fix – covered by the opening row. |
| Variant of a variant, variant of an unknown Short, and a variant listed before its original. | Yes, ST-142 refuses these in the upload schema (`schema.ts:1200-1205`). | no fix – refused upstream. |
| Same value with other case or whitespace for `variant_of` or `hook.line`. | `variant_of` is validated against the Short names with `UploadShortNameSchema`. The `hook.line` compare is exact. | no fix – the same exactness holds for the existing same-hook-line check. |
| Malformed `upload.yaml` (null, wrong types). | `loadUploadData(...).catch(() => undefined)` gives `undefined`; `hooksRow` then returns the existing WARN "does not validate". No crash. | no fix – no 5xx or crash path. |

## Verdict
accepted with remarks

All five checklist items have evidence, and the tests check literals from the story. The one remark is the story's strict wording of the window rule, set against the worker's overlap reading, which I judged correct. No security, privacy, authorization, injection, server-error or rule-bypass gaps found.

Findings: blocker 0, major 0, minor 2 (window-rule wording; tail-only overlap), question 1 (unknown hook line skips the window check). Merge blockers: 0.
