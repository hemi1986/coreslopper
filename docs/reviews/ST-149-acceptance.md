# Acceptance – ST-149: Core reads the kind profile instead of naming kinds
Date: 2026-12-06 · Tests run: `npm test` → 2142 passed, 1 failed (`tests/queue-vast.test.ts`, a fixture copy that timed out under load; rerun alone: 2/2 passed), `npm run typecheck` green, `npm run schema` → no diff · Preview: none

## Scenarios
Tech task: no Gherkin scenarios (`check-scenarios`: 0/0, traceability OK). The checklist items take their place.

| Checklist item | Evidence | Really checked? | Result |
|---|---|---|---|
| Every kind query in `packages/core/src` reads a property or is listed under Open Points with `file:line` | Diff: five sites read the profile (`timing.ts` lipSyncSource, `release.ts` releaseShape, `calendar.ts` music, `release-plan.ts` music, `project.ts` projectPaths). I re-ran the grep; each remaining site (production.ts:74-75, project.ts:137-138/335, release.ts:62/77/94-95/534, calendar.ts:217, release-plan.ts:66/223/320, state.ts:243, episode.ts:87, schema.ts) appears in Open Points with a reason | yes | OK |
| Characterization tests for release, series, publish pass unedited; no snapshot or fixture changes | Diff against base touches no file in `tests/` or `schema/` | yes | OK |
| `schema/` unchanged; fixtures of the three kinds still load | `npm run schema` left no diff in `schema/` | yes | OK |
| `npm test` and `npm run typecheck` green | typecheck green; one load-induced timeout in queue-vast, passes alone (see Definition of done) | yes | OK |

Behaviour equivalence checked per site: toneSource `song` is true only for music-video and `script` for episode and meme (same as before in `timing.ts`, `calendar.ts`, `release-plan.ts`). canon `series` is true only for episode. releaseForm equals the kind. A missing kind resolves to music-video as before.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Tests green | yes | Full suite green apart from one `queue-vast` timeout caused by copying a fixture under parallel load. It passes alone and the story did not touch it (known: "local green is not CI"). | OK, no fix – unrelated flake |
| No behaviour change, journal, message catalogs, logs, UX, performance | no | Pure internal refactor of pure functions | n/a |
| Open points documented | yes | Story `## Open Points` | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| `calendar.ts` and `release-plan.ts` now have `music` from tone source while `meme` is still named in the same function (`release-plan.ts:320`, `calendar.ts:217`) | Listed as open points | no fix – recorded in Open Points |
| `release-plan.ts:223` song credit differs from `toneSource === 'song'` for a meme with an artist | Recorded with the reason (reading it would change behaviour) | no fix – correctly left as a named check |
| `import { kindProfile }` is placed before the node imports in `calendar.ts`, `release.ts`, `release-plan.ts` and `timing.ts` | none | no fix – cosmetic import order |

No merge blockers found.

## Verdict
accepted with remarks (the only remark is the unrelated `queue-vast` timeout under load and the cosmetic import order).

Findings: blocker 0, major 0, minor 2, question 0. Merge blockers: 0.
