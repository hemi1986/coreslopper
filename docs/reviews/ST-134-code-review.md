# Code review – ST-134: A Short names the Short opener it starts on
Base: marathon/2026-12-06-2 · Commits: 3 · Date: 2026-12-06

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | minor | Domain rules | packages/cli/src/short.ts:333-338 | `shortOpenerOf` swallows a `resolveAnchor` error and drops that opener without a word. When the effective timing no longer holds an opener's line (an override, a new analysis), the opener vanishes from the list: the warning names fewer openers than the storyboard marks, and when it was the only one there is no warning at all. That quietly weakens the rule "a start that is no opener's start warns". | CMD-CutShort rule 4; ADR 0066 §1 | Don't drop the opener silently. Either let the error surface, as validation would, or keep the opener in the warning's list and name the one that does not resolve. |
| 2 | minor | Test quality | tests/short-hooks.test.ts:301-311,318,334 | The Given says the opener sits "on line l24", but the fixture shots start on `{ type: 'time', seconds }` anchors. The tests never resolve a line or word anchor for an opener, which is the only kind of start that validation (ST-132) lets an opener have. A bug in resolving line anchors for openers would go unnoticed. | tdd: the test must check the scenario's Given/Then | Give the opener shots a `line` start anchor (`{ type: 'line', id: 'l24', edge: 'start', offset: 0 }`) and keep time anchors only for the shots that are not openers. |
| 3 | minor | Test quality | tests/short-hooks.test.ts:333 | Scenario 2 cuts `--to downbeat:52 --name Z2-deploy`, but the test cuts `downbeat:40` with the name `Z1-works`. The Then is still checked. | Traceability | no fix – the fixture has no downbeat 52 and `recordOf` reads `Z1-works`; the deviation does not touch what the scenario checks. |
| 4 | minor | Design | packages/cli/src/short.ts:325 | `shortOpenerOf` is exported but has no caller and no test outside `cutShort`, so the export widens the module's interface for nothing. | Speculative Generality | no fix – cosmetic; the neighbouring helpers (`shortWindow`, `shortNameArg`) are exported the same way. |

Language check: `check-language.ts` OK. `tests/short-hooks.test.ts` passes (17 tests). The schema change and the regenerated `schema/short-record.schema.json` match. The opener is resolved against the effective timing within one frame, as the story asks. A bad start stays a warning and does not refuse the Short (Out of Scope: ST-127). The warning is printed only after the Short is written.

Verdict: ready to merge
Most important finding: #1 – an opener whose anchor does not resolve is dropped silently, so the opener warning can name too few openers or go missing.
