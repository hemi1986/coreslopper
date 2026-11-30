# Acceptance – ST-099: Every render plays the post-credits scene after the song
Date: 2026-11-30 · Tests run: `npx vitest run tests/post-credits-render.test.ts tests/render-characterization.test.ts` → 15 passed, 0 failed (ffmpeg present, nothing skipped); `npm run typecheck` green · Preview: none

## Scenarios
| Scenario | Test (file) | Given/When/Then really checked? | Result |
|---|---|---|---|
| The render plays the scene after the song | tests/post-credits-render.test.ts | Given: real 180 s song, real 12 s track built by `postCreditsTrack`, storyboard to 192 s. When: `buildVideoProps` then `joinAndMux` (the real join/mux, with a black stand-in for the Remotion segments), not `renderProject`, because Remotion does not run in unit tests. Then: 192 s duration, fromFrame 180*fps, loudness measured per span (song, knocks, silence, slam). Literals from the scenario. | pass (remark 1) |
| A storyboard that ends with the song is refused | same | Given: song-only storyboard with a built track. When: `renderProject` (real entry). Then: `ValidationError` naming 180.000 s and 192.000 s. | pass |
| A changed scene makes the render stale | same | Given: recorded master hash. When: scene line changed, track rebuilt via `postCreditsTrack`. Then: `buildRelease` renders `16x9` again, using the real `renderInputsHash`. | pass |

## Definition of done
| Item | Applies | Evidence | OK? |
|---|---|---|---|
| Traceability | yes | check-scenarios: 3/3 covered | OK |
| Master, derivatives and previews alike | yes | `joinAndMux` and `buildVideoProps` are shared by every format; unit tests of `soundtrack` cover passages | OK |
| Limiter covers the whole | yes | `soundtrack` mixes song, scene and cues into one `alimiter` (unit test) | OK |
| Song-only render unchanged | yes | The inputs hash is unchanged without a track; characterization test green | OK |
| Journal entry / message catalogs / personal data | n/a | no new command or UI text; the error message goes through `ValidationError` | OK |
| Typecheck | yes | green | OK |

## Edge cases not covered by the story
| Case | Expected by a rule? (cite) | Recommendation |
|---|---|---|
| A recorded scene whose track was not built is refused (tested, extra) | ADR 0063 spirit | covered |
| The track file is missing and `requireAudio` is not set: the scene's sound is silently left out while the video still runs 192 s | "tolerated like a missing song" per code comment | question |
| A passage (`--frames`) in the scene only plays the track (unit-tested), but no end-to-end check | none | question |
| The error text for a storyboard that is too short in a music video without a scene is unchanged | n/a | none |

Remark 1 (minor): the sound assertion of scenario 1 goes through `joinAndMux`, not the whole `renderProject`, which needs Remotion. This is acceptable, and the render's props are asserted as well.

## Verdict
accepted with remarks

Findings: blocker 0, major 0, minor 1, question 2. Merge blockers: 0.
