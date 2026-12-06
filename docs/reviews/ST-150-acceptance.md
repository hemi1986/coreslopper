# Acceptance – ST-150: The CLI reads the kind profile instead of naming kinds
Date: 2026-12-06 · Tests run: `npm test` → 2143 passed, 23 skipped (187 files passed, 6 skipped); `npm run typecheck` → green · Preview: none

## Scenarios
Tech task: no Gherkin scenarios (`check-scenarios.ts`: 0/0, traceability OK). The checklist items are the acceptance.

| Checklist item | Evidence | Really checked? | Result |
|---|---|---|---|
| Every kind query reads a profile property or is listed in `## Open Points` with `file:line` and reason | Diff of 18 files in `packages/cli/src`; a grep of the remaining `kind ===`/`'episode'|'meme'|'music-video'` sites matches the listed lines (index.ts, new-project.ts, board-wizard.ts, post-credits.ts, render.ts:181/218, takes.ts:33, validate-file.ts:211/216, script-canon.ts:94, validate.ts:34/91/98/102, qa.ts:185/464, media.ts:100, release-texts.ts:745/752, release-board-data.ts:149/386, library-entry.ts:53/658) | Yes. Each replaced site maps to the property with identical values for the three kinds (profile table in `kind-profile.ts`): song = music-video, canon own = music-video and meme, series = episode, `en` = episode, `spoken` = meme, maxSeconds = meme 30 | OK |
| Existing tests pass, no expectation, fixture or snapshot edited | The diff touches no `tests/` file; the full suite is green | Yes | OK |
| Scripted run of the demo projects prints the same as on `main` | `## Scripted run` in the story: diff empty, 57 lines. Music-video and episode demos only; there is no meme demo, covered by `meme-kind` and release tests | Partly, but the gap is stated and the meme kind is covered by unedited tests | OK |
| `gap-register.md` has one row pointing at the open points of ST-148 to ST-150 | G-224 | Yes | OK |
| `npm test` and `npm run typecheck` green | Run above | Yes | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Command output byte-identical | Yes | Demo diff empty; unedited tests green | OK |
| Journal entries, message catalogs, personal data in logs | No new command or text | Refactor only | OK |
| Import direction (`cli` imports `core` only via the package) | Yes | `kindProfile` and `isScriptedKind` come from `@coreslopper/core` | OK |
| Usability, list performance | No | No UI or data volume change | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| A project with a missing `kind` (older `project.yaml`) | `kindProfile(undefined)` is `music-video`; the schema default also makes it music-video | no fix – behaviour unchanged |
| `episode-track.ts` error text still says "meme" and "a meme lasts" while the limit now comes from the profile | None; it is only reached when `maxSeconds` is set, which only the meme has | no fix – wording stays correct until a second kind has a limit; this is a copy item for that story |
| Meme kind has no demo in the scripted run | Story names the gap and the covering tests | no fix – the covering tests pass unedited |
| Equivalence of the swapped checks rests on the profile table; a new kind could silently change e.g. `canon === 'own'` sites (library sounds, scriptCanon) | ADR 0067 intent: that is the point of the profile | no fix |

No merge blockers (no security, privacy, authorization, injection, server-error or rule-bypass finding; the change adds no input path).

## Verdict
accepted

Findings: blocker 0, major 0, minor 2 (both "no fix"), question 0. Merge blockers: 0.
