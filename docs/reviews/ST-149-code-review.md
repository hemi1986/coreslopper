# Code review – ST-149: Core reads the kind profile instead of naming kinds
Base: marathon/2026-12-06-6 · Commits: 3 · Date: 2026-12-06

Scope checked: the five swapped queries (`timing.ts` `lipSyncSource`, `release.ts` `releaseShape`, `calendar.ts`
`buildCalendar`, `release-plan.ts` `buildReleasePlan`, `project.ts` `projectPaths`) are behaviour-equivalent for all
three kinds and for a missing kind (`kindProfile(undefined)` is the music video, as the old checks assumed). No test,
fixture or `schema/` file changed; `kind-profile`, `release-calendar`, `release-characterization`, `qa-release-shape`
and `meme-kind` tests pass; `check-language.ts` is green. The remaining grep hits match the story's `## Open Points`
with correct line numbers.

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | question | Architecture | packages/core/src/calendar.ts:217, packages/core/src/release-plan.ts:320, packages/core/src/release.ts:62, :77 | Four checks stay named (`kind === 'meme'`, `kind !== 'episode'`) although they ask exactly the base release shape: `releaseForm === 'meme'` / `=== 'episode'` is true for the same kinds. The story's own mapping lists `release-plan.ts` and `calendar.ts` under release form, and `releaseShape` two lines above already reads `releaseForm`. The open-point reasons ("meme-specific plan layout", "episode-only derivation") describe what the release form decides, not a seventh property; `short-episode` stays derived either way, only the gate in front of the derivation would read the profile. | ADR 0067 (code reads a property; a named check only where no property fits); glossary **Kind Profile** | Recommendation: read `kindProfile(kind).releaseForm` at these four sites (behaviour-neutral) and drop them from `## Open Points`. If the developer keeps them, sharpen the open-point reason to say why release form does not fit. |
| 2 | minor | Code smell | packages/core/src/calendar.ts:130, packages/core/src/release-plan.ts:96 | `CalendarInput.kind` and `ReleasePlanInput.kind` restate the kind union as `'music-video' \| 'episode' \| 'meme'` instead of `ProjectKind`. They match the story's grep but appear neither as migrated nor under `## Open Points`, and a new kind would have to edit them – the Shotgun Surgery ADR 0067 removes. | ADR 0067; smell: Duplicated Code / Shotgun Surgery | Type both as `ProjectKind` (no runtime change), or list them under `## Open Points` as type declarations. |
| 3 | minor | Code smell | packages/core/src/calendar.ts:1, packages/core/src/release.ts:1, packages/core/src/release-plan.ts:1, packages/core/src/timing.ts:1 | The new `kindProfile` import is prepended above the `node:` and sibling imports, while `project.ts:7` sorts it in. Inconsistent with every other import block in `packages/core`. | Consistency with the surrounding code | Move the import into the sibling-import group in sorted order. |

Verdict: ready to merge
Most important: #1 – four checks that the release form already answers stay named checks; reading `releaseForm` there completes the story's own mapping.
