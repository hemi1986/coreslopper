# Code review – ST-153: A storyboard plans the motion components the assets stage still has to build
Base: marathon/2026-12-12 · Commits: 4 · Date: 2026-12-12

| # | Severity | Area | File:line | Finding | Source (ADR, rule, glossary, smell) | Suggested direction |
|---|---|---|---|---|---|---|
| 1 | blocker | merge-blocker: rule-bypass | packages/cli/src/validate.ts:160 | `assetsPending` is set whenever the assets stage is anything but `done`, including `skipped`. `coreslopper stage skip assets` (`packages/cli/src/index.ts:1190`, `setStageSkipped`) ends the stage without it ever becoming `done`. After that, a planned component that was never built passes validation in assembly and qa-export for good. The renderer then silently draws TitleCard in its place (`ShotRenderer.tsx` `MotionLayer`, G-75), and a planned overlay is silently dropped (`shotOverlays`). This breaks the AGG-Storyboard invariant "until the assets stage is done; from then on every component a shot names is in the registry". | AGG-Storyboard invariant (ST-153); CMD-ValidateStoryboard rule "Whether the assets stage is done comes from state.json" | Take the conservative reading: the stage is pending only while its status is `pending`, `running` or `failed` (or the state has no entry). `done` and `skipped` both refuse an unbuilt planned component. Add a test through `validateProject` with `assets: skipped`. |
| 2 | minor | Test quality | tests/planned-components.test.ts | The change to `renderedLocalComponents` protects two callers. The `checkLocalShotFiles` path is exercised by scenario 1 (it would throw a TypeError without the filter). The render path is not: `localRenderValues` in `buildVideoProps` never gets a shot that names a planned component while the assets stage is pending. | tdd: a behaviour change without a test at its seam | Add one case that calls `localRenderValues` (core seam) on a shot that names a planned, unregistered component. Expect the shot back unchanged and no `localProps` for it. |
| 3 | minor | Design / UX | packages/core/src/timing.ts:944 | While the assets stage is pending, a shot with a planned component validates without any notice. A preview or contact-sheet render in that window shows TitleCard (G-75 fallback) or no overlay, and nothing says why. | G-75 (unknown name falls back silently); CMD-ValidateStoryboard | Push one warning per shot that names an unbuilt planned component while pending, e.g. `Shot "shot-004" names planned component "TowerCollapse", which is not built yet; a render draws TitleCard in its place.` If the developer prefers to keep the scope tight: `no fix – G-75 known debt`. |
| 4 | question | Scope / domain model | packages/core/src/timing.ts:838-848 | `plannedComponentNames` adds two rules the story does not list: a name planned twice is refused, and the built-in comparison ignores case (`Titlecard` is refused as the built-in TitleCard). `data-model.md` now says "once", but the AGG-Storyboard invariant in `docs/domain/events.yaml` does not. Duplicates are compared case-sensitively, so `TowerCollapse` and `Towercollapse` can both be planned. | Speculative Generality vs. domain-model traceability | Recommendation: keep both rules, since they are cheap and keep ST-154's one package per component unambiguous. Name them in the AGG-Storyboard invariant ("planned once; a built-in name in any case is refused") so the model and the code agree. Optionally compare duplicates case-insensitively too, as the built-in check does. |

## Second, bug-focused pass (shared core, timing, motion-local, cli validate)

The worker asked whether `renderedLocalComponents` skipping names the registry does not hold can hide a real missing component once the assets stage is done. **No, with the exception in finding 1.**

- With `assetsPending` off, `resolveStoryboard` refuses every unregistered name before any caller of `renderedLocalComponents` sees the shot:
  - `validatePlanned` refuses a planned one.
  - `validateSource` refuses an unplanned motion component or motion layer, and requires a component, so the `TitleCard` and `Grid` defaults never apply.
  - `validateProdkit` refuses an unknown overlay through `overlayComponentNames(registry)`.
- `checkLocalShotFiles` (`validate.ts:175`) and `localRenderValues` (`render.ts:234`) get the same `motion.manifest` that was passed to `resolveStoryboard`, and they only run on validated shots. Once validation has passed, the filter's `Object.hasOwn(registry, …)` is always true there, so it is a no-op.
- `localOverlays` already filtered the same way, so the change makes the two consistent.
- The only path that escapes is the `skipped` status (finding 1). Treating `skipped` as finished closes it.

Other checks with no finding:
- `withPlanned` gives a planned name a props-less entry. `checkLocalProps` returns on an undefined schema, so a planned component's props are not checked, as the story requires.
- `motionComponentNames` excludes the `overlay: true` entries, so `shotRegistry` and `overlayRegistry` stay apart.
- `isThreeD` is false for a planned entry.
- `npm run schema` output matches the Zod change.
- The glossary has "Planned Component".
- `check-language` is OK.
- Scenario tests go through `validateProject` with the exact titles, and their Then assertions check the scenario.

**fix blockers first**
Most important: finding 1. A skipped assets stage lets a never-built planned component through validation, and the final render silently draws TitleCard in its place.
