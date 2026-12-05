# Acceptance – ST-112: Local components compose with the shot's media, overlays and text
Date: 2026-12-05 · Tests run: `CORESLOPPER_RENDER_TESTS=1 npx vitest run tests/local-motion-render.test.ts` → 6 passed / 0 failed (first run, no retry; includes the ST-108 and ST-111 render tests that share the changed png helper) · Preview: none

Base: `marathon/2026-12-05-2`. `check-scenarios.ts ST-112`: 3/3 covered. Verify was reported green by the caller and was not run again; the non-render tests in the diff were read, not run.

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| A local overlay is drawn above a footage shot | `ST-112: …` (`tests/local-motion-render.test.ts`) | Yes. A real local kit with `overlay: true`, a footage shot with a blue image and `motion.props.overlay: [ScoreBug]`; a still through `renderProject`; red inside the box and blue footage outside it. | passed |
| A local media wrapper gets the media below it | same file | Yes. `wrapsMedia: 'one'`, footage at zIndex 0 and TiltFrame at zIndex 1; a still through `renderProject`; the blue/green border is tilted in the expected direction and the corners are empty, so no upright second copy lies below. The pixel crops only bound the angle from below (about 6 degrees), enough to show that the wrapper's rotation reached the footage. | passed |
| A local component that draws the text hides the text overlay | same file | Yes. `drawsText: true`, a motion shot with the text "hello world"; the component's words are in the top fifth and no bright pixel lies below, where the centred text overlay would stand (its first word is visible at frame 30). | passed |

Further coverage of the Context rules: `tests/shot-renderer-characterization.test.ts` (`one` and `each`, draw order, a medium goes to the lowest wrapper only, no children without media, `layer` true for a wrapper, `drawsText` as motion shot, layer and overlay), `tests/local-motion-video-props.test.ts` (overlay `staticProps` and asset paths), `tests/local-motion-3d.test.ts` (3D overlay uses software GL).

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Usable at the design size, lists with realistic data | no (`ui: false`, no screen) | – | – |
| Journal entry per command | no new command or state change | render records unchanged | yes |
| Texts from message catalogs | no new user-facing text | diff of `packages/` | yes |
| No personal data in logs | no new logging | diff of `packages/` | yes |
| Security advisories | no dependency change | diff stat | yes |
| Package import direction | yes | `packages/remotion` takes runtime values from `@coreslopper/core/browser`; verify green | yes |
| Docs | yes | `packages/remotion/README.md` describes the flags; the storyboard skill does not (minor M-1) | yes, with remark |

## Remarks (minor)
| # | Remark | Recommendation |
|---|---|---|
| M-1 | `workspace/.claude/skills/storyboard/SKILL.md` (local motion kit bullet) explains `motion.local` and local overlays, but not that a `wrapsMedia` component takes the media layers below it (it needs a mixed shot and a higher `zIndex`) or that `drawsText` leaves the text overlay out. The agent writing the storyboard learns neither from the skill. | add one sentence |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation: fix now / question |
|---|---|---|
| A mixed shot with a non-wrapper motion layer between the media and the wrapper (footage z0, particles z1, TiltFrame z2): the wrapper's media is now drawn above the particles, so opaque footage hides them. | No. The Context only says the wrapper gets the media layers below it and they are not drawn twice. `README.md` and the characterization test show this order is intended. | question: should such a layer stay above the media, or should validation warn? |
| A wrapper with no media layer below it, or used as the component of a `source: motion` shot, gets no `children`; validation says nothing. | No. The Context limits wrapping to mixed shots. | question |

Checked without finding: overlay entries that are `null` or not a list do not break the new `drawnComponents` or `shotOverlays`; files named by a local overlay's props are in `localShotAssets`, so the existing project-file check covers them; no built-in overlay sets `drawsText`, so built-in projects keep their text overlay.

## Verdict
**accepted with remarks** – blocker 0, major 0, minor 1, question 2, merge blockers 0.
