# Acceptance – ST-107: One motion registry for the built-in motion components
Date: 2026-12-05 · Tests run: `npm test` → 1783 passed, 12 skipped (the opt-in render files), 0 failed; `CORESLOPPER_RENDER_TESTS=1 npx vitest run` on the four `*-render.test.ts` files with that switch (motion-fx, motion-2d, prodkit, thumbnail) → 12 passed, 0 failed; `npm run typecheck` green; `verify.ts` green (advisory only: gap register stale); `boundary-check.ts` → 1272 import edges, 0 violations · Preview: none

Base `marathon/2026-12-05`, head `54a4496`. Type is tech-task: no Gherkin, so each checklist item needs evidence. `check-scenarios.ts ST-107` reports 0/0.

## Scenarios
None (tech-task). The checklist items and their evidence:

| Checklist item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| A new built-in component needs one manifest entry and one registry entry, nothing else | `packages/core/src/motion-registry.ts`, `packages/remotion/src/motion/builtins.tsx`, `packages/remotion/README.md` ("Adding a component") | Tried in a scratch copy: one motion component (with `threeD`, `drawsText`, `props`) and one overlay added in those two files only; `tsc --noEmit` green. The test failures that followed come from tests that enumerate today's names (overlay fixture coverage, the order in one message) or from a fixture name I reused. One exception for `preset`, see R2 | OK (remark R2) |
| The four lists are derived from `BUILTIN_MOTION`; no hand-kept copy | `motion-registry.ts` (derived constants); `tests/motion-registry.test.ts`; `tests/motion-2d.test.ts` (prop keys against schema shapes); grep over `packages/*/src` | Yes. The old literals in `timing.ts`, `motion-fx.ts`, `motion-props.ts`, `prodkit.ts` and the `OVERLAYS` map are gone; names, order and keys are unchanged | OK (remark R1) |
| `ShotRenderer.tsx` has no switch over names; layers and overlays come from the registry | `ShotRenderer.tsx`; `tests/shot-renderer-characterization.test.ts` | Yes. No switch and no component import left; `TitleCard` and `Grid` remain only as the fallbacks the story keeps. The characterization test passes on the new code and, run on a copy of commit `341f09e`, on the old code (21 passed) | OK |
| A test fails when a manifest name has no component or the other way round | `tests/motion-registry.test.ts` ("has a Remotion component for every name…", `@ts-expect-error` cases) | Yes, mutated in a scratch copy: a removed component fails the test and `tsc` (TS2345); an extra `Billboard` fails the test and `tsc` (TS2353) | OK |
| Existing validation and render tests pass unchanged, opt-in ones included | runs above | Yes. The only existing test touched is a title in `tests/post-credits-track.test.ts` (not a motion test, no assertion changed) | OK |
| `npm run typecheck`, `npm test`, boundary checks green | runs above | Yes | OK |

### Task points outside the checklist
| Point | Evidence | OK? |
|---|---|---|
| `defineMotionManifest`, `BUILTIN_MOTION`, `mergeMotionRegistry` exported from `@coreslopper/core/browser` | `browser.ts` exports `motion-registry.js`; merge tests (no local, with local, built-in name refused) | OK |
| `KineticLyrics` is `drawsText: true`, read by `ShotRenderer` | manifest; characterization "is left out for KineticLyrics" (motion shot and mixed layer) | OK |
| One `MotionComponentProps` contract, thin adapters, no change to component code | `registry.ts`, `builtins.tsx`; no component file in the diff. Components destructure named props only, so the wider contract changes nothing they draw | OK |
| Unknown name still falls back to `TitleCard`/`Grid` | characterization (`NoSuchThing`, `NeonSign`, `constructor`; missing component) | OK |
| Engineering docs updated | `.claude/rules/storyboard.md`, `.claude/rules/render.md`, `packages/remotion/README.md`; also `conventions.md` and the `remotion-motion` skill | OK |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Design size, list speed | no | `ui: false`, no screen | n/a |
| Journal entry per command | no | no command added or changed | n/a |
| Texts / messages | yes | existing validation messages unchanged (names and order); one new English `ValidationError` in `mergeMotionRegistry` | OK |
| No personal data in logs | yes | no log line added | OK |
| Security advisories | no | no dependency change | n/a |
| Schema regenerated | yes | `AnchorSchema` moved to `anchor-schema.ts`; schemas generated from a copy of the head equal `schema/` | OK |
| New files classified for the runtime | yes | `tests/runtime-files.test.ts` green in `npm test` | OK |
| Merge-blocker probes (`validate` on a copy of the demo) | yes | motion component `constructor`, `__proto__`, `titlecard `, `NeonSign`; layer `toString`; overlay `constructor` and `null`; unknown VfxParticles key: each refused with a message, no crash | OK |

## Remarks (minor)
| # | Remark | Recommendation |
|---|---|---|
| R1 | `VFX_PROP_KEYS` (`packages/core/src/motion-schemas.ts`) is still typed by hand beside `VfxPropsSchema`. It only feeds that schema's "valid keys" message; `MOTION_PROP_KEYS` is derived from the schema shape. A new VfxParticles key would be missing from the message only | Derive it from the shape, as `strictProps` does |
| R2 | `PRESET_FALLBACK` (`packages/core/src/motion-props.ts`) is still a map by component name outside the manifest. A new built-in that owns a `preset` key would need a third entry, or its contested layer gets `preset: undefined` | Move the fallback into the manifest entry, or name it in the README steps |
| R3 | G-75 in `docs/domain/gap-register.md` and its hotspot in `events.yaml` still say the component list is kept twice. Only the silent fallback remains | Note this at the next gap pass |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| `mergeMotionRegistry` accepts a local `titlecard` or `TitleCard ` beside `TitleCard` | ADR 0065 point 4 refuses an equal name and forbids replacing a built-in. Lookup is exact, so neither replaces one; no input reaches the function before ST-108 | question (ST-108: should look-alike names be refused?) |
| `wrapsMedia`, `staticProps`, `assets`, `dataFiles` are declared but nothing reads them yet; a built-in that set one would be ignored without a word | The story asks only for the manifest shape; ST-110 to ST-112 cover local components | question |
| The manifest `props` schema of a motion component (e.g. `ChatWindow`) gives the owned keys only; values are checked by hand-written code in core. Only overlay schemas are applied from the manifest | README step 2 says so; behaviour is unchanged. ADR 0065 says validation reads the registry | question (ST-109: apply a local component's schema from the registry) |

Merge blockers: 0.

Verdict: accepted with remarks
