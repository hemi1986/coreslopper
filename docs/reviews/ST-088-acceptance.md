# Acceptance – ST-088: 3D layers get postprocessing effects and a particle component
Date: 2026-11-29 · Tests run: `npx vitest run tests/motion-fx.test.ts` → 9 passed; `CORESLOPPER_RENDER_TESTS=1 npx vitest run tests/motion-fx-render.test.ts` → 3 passed; `npm test` → 1467 passed, 5 skipped; `npm run typecheck` green; `npm run schema` leaves no diff · Preview: none

The story is a `task`, so the checklist items take the place of scenarios (`check-scenarios.ts`: 0/0 scenarios, OK).

## Checklist items
| Item | Evidence (file) | Really checked? | Result |
|---|---|---|---|
| NeonTorus bloom+glitch pixel-identical twice; glitch on a downbeat frame, not between beats | `tests/motion-fx-render.test.ts` (real renderStill, hashes); unit test `glitchAmount` in `tests/motion-fx.test.ts` | Yes. Frame 121 is rendered twice with the same hash. The same frame without glitch differs. Frame 158 with and without glitch is identical. | OK |
| `postfx: []` renders without effects although style lists some | render test 2 | Yes. `[]` equals a style without postfx. The inherited list differs. Unit test covers `shotPostFx`. | OK |
| VfxParticles sparks: still 120 equals frame 120 of the full render | render test 3 | Yes. It renders frames 0..120 at concurrency 1 and compares the last hash with the still. It also checks that frame 60 differs. | OK |
| 31 s VfxParticles shot fails with the limit in the message | unit test "a shot of 31 s fails…" | Yes. 30 s passes and 31 s fails with "the limit is 30 s". | OK |
| Unknown effect, preset or react value fails validation and names the valid values | unit tests (effect, glitch trigger, preset, react, colour) | Yes | OK |
| Docs: remotion-motion, style-bible and storyboard; README; THIRD_PARTY | diff of `workspace/.claude/skills/*`, `packages/remotion/README.md`, `docs/THIRD_PARTY.md` | Yes. All of them document the use. I did not check whether `writing-for-agents` was loaded. | OK |
| `npm test`, typecheck, schema regenerated | commands above | Yes | OK |

Also checked: the example brand kit (`brand/example/brand.yaml`) uses bloom and vignette. `MotionLayer` and `MOTION_COMPONENTS` register `VfxParticles`, and `MotionLayer` passes the shot through. Software GL also covers `VfxParticles`, and stills use the same GL as the full render.

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Determinism (frame-only time and seed) | yes | Seed from the shot id and frame; render tests pass | OK |
| Texts from message catalogs | no (validation errors are developer-facing, like the neighbouring validators) | – | n/a |
| Journal / personal data in logs | no | no command, no personal data | n/a |
| UI, list performance | no (`ui: false`) | – | n/a |
| Render cost documented | yes | The skill says 3D uses software GL at concurrency 1 and to prefer 2D for long shots | OK |

## Merge-blocker probes
I sent `postfx` as null, a string, a number, `[null]`, extra keys, negative and Infinity values, and wrong case. I sent `preset` as null, missing and wrong case, `colors` as a string, empty and padded, and a negative `rate`. All fail with `ValidationError` naming the problem. There was no crash and no 5xx. Case and whitespace are rejected, not normalised, so the rule cannot be bypassed.

## Edge cases not covered by the story
| Case | Expected by a rule? | Recommendation |
|---|---|---|
| `rate` has no upper bound (`rate: 1e9` validates). It could stall a render, but no particle cap is visible in `VfxParticles.tsx`. | No rule in the story. It is resource use, not a crash on input. | Question: should `rate` have a maximum? |
| `motion.props.postfx` on a shot with no 3D component only produces a warning. | The code states this deliberately. | None |
| A mixed layer with `VfxParticles` reads its props from `motion.props` of the shot, not from a per-layer prop. | The story says `motion.props`. | Question: is that wanted when `motion.component` is another component? |
| The 30 s limit applies to the shot's duration. A transition overlap is not considered. | No | Question |
| `glitch` fires for the first quarter of the beat (documented). | – | None |

## Verdict
accepted-with-remarks

Findings: blocker 0, major 0, minor 0, question 3 (rate cap, layer props source, transition and the 30 s limit). Merge blockers: 0.
